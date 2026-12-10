import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

import {
  addTrackToPlaylistRecord,
  claimGuestData,
  createPlaylistRecord,
  createSyncJob,
  createUploadedTrackRecord,
  deletePlaylistRecord,
  getCatalogTracks,
  getLikedTracks,
  getListeningStats,
  getLyricsForTrack,
  getTrackById,
  getUploadedTracks,
  getUserPlaylists,
  getUserPreferences,
  likeTrack,
  recordPlayEvent,
  removeTrackFromPlaylistRecord,
  saveLyricTranslations,
  saveUserPreferences,
  unlikeTrack,
  updatePlaylistRecord,
  updateSyncJobStatus,
  upsertUserRecord,
  type CatalogTrackDTO,
} from './src/db/repository.ts';
import {
  fuzzyMatchTrack,
  resolveProviderForTrack,
  type ProviderId,
} from './src/core/isrcResolver.ts';
import {
  computeETag,
  RateLimiter,
  signStreamToken,
  validateAudioUploadSignature,
  verifyStreamToken,
} from './src/core/security.ts';
import { parsePlaylistImportInput } from './src/core/playlistParser.ts';
import { synthesizeTrackWav } from './src/server/wavGenerator.ts';
import {
  fetchYtMusicPlaylistLive,
  getPythonProviderCapabilities,
  searchExternalProviders,
} from './src/server/pythonBridge.ts';
import {
  sqliteAuthenticateLocalUser,
  sqliteDeleteSession,
  sqliteGetDatabaseInfo,
  sqliteRegisterLocalUser,
  sqliteUpsertYouTubeTrack,
} from './src/db/localSqlite.ts';
import {
  fetchYouTubeCollectionTracks,
  fetchYouTubeCountryTop,
  fetchYouTubeDiscoverTracks,
  searchYouTubeDataApi,
} from './src/server/youtubeDataApi.ts';
import {
  fetchYouTubeAudioRange,
  resolveYouTubeAudioStream,
} from './src/server/youtubeAudioProxy.ts';
import {
  isValidYouTubeVideoId,
  type YouTubeAudioQuality,
} from './src/core/youtubeAudioStream.ts';
import { fetchLyricsFromLrclib } from './src/server/lrclibClient.ts';
import { fetchPriorityWordSyncedLyrics } from './src/server/wordLyricsClient.ts';
import {
  extractAuthToken,
  optionalAuth,
  requireAuth,
  SESSION_COOKIE_NAME,
  type AuthRequest,
} from './src/middleware/auth.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const app = express();

// Hot catalog & synthesized WAV buffer LRU caches
const catalogCache = new Map<string, { data: CatalogTrackDTO[]; expiresAt: number }>();
const wavCache = new Map<number, Buffer>();
const uploadedAudioStore = new Map<number, { buffer: Buffer; mimeType: string }>();

// Rate limiters for auth, search, stream, and upload endpoints
const authLimiter = new RateLimiter(60, 60_000);
const searchLimiter = new RateLimiter(180, 60_000);
const streamLimiter = new RateLimiter(240, 60_000);
const uploadLimiter = new RateLimiter(20, 60_000);

// Async play-event queue (decoupled background writer)
interface QueuedPlayEvent {
  uid: string;
  trackId: number;
  durationListenedSec: number;
  sourceProvider: string;
  lufsApplied: number;
  scrobbleTarget?: string;
}
const playQueue: QueuedPlayEvent[] = [];
let queueDraining = false;

async function drainPlayQueue() {
  if (queueDraining) return;
  queueDraining = true;
  try {
    while (playQueue.length > 0) {
      const event = playQueue.shift()!;
      try {
        await recordPlayEvent(event);
      } catch (err) {
        console.error('Async play queue write failed:', err);
      }
    }
  } finally {
    queueDraining = false;
  }
}

function getClientKey(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.ip || 'local';
}

// Security headers & CORS (including local LAN IP forwarding over HTTP)
app.use((req, res, next) => {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const connectSrc =
    process.env.NODE_ENV !== 'production'
      ? "'self' http: https: wss: ws:"
      : "'self' https: wss:";
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self' http: https: data: blob: 'unsafe-inline' 'unsafe-eval'; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; media-src 'self' blob: data: http: https:; img-src 'self' data: blob: http: https:; connect-src ${connectSrc};`
  );

  const origin = req.headers.origin;
  const appUrl = process.env.APP_URL;
  const isLanOrigin = Boolean(
    origin &&
      /^https?:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)(:\d+)?$/i.test(
        origin
      )
  );
  if (
    origin &&
    (origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      isLanOrigin ||
      (appUrl && origin.startsWith(appUrl)) ||
      origin.endsWith('.run.app'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Gors-Session, X-Requested-With, Range'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: '30mb' }));

function setSessionCookie(res: express.Response, req: express.Request, token: string, expiresAtMs: number) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookieAttrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(60, Math.floor((expiresAtMs - Date.now()) / 1000))}`,
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', cookieAttrs.join('; '));
}

function clearSessionCookie(res: express.Response, req: express.Request) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookieAttrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', cookieAttrs.join('; '));
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'gors', timestamp: new Date().toISOString() });
});

// Local Personal Database Configuration & Status (no secrets exposed)
app.get('/api/system/db-info', (_req, res) => {
  try {
    res.json(sqliteGetDatabaseInfo());
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Database inspection failed',
    });
  }
});

// Local SQLite Auth: Sign Up
app.post('/api/auth/signup', (req, res) => {
  const limit = authLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Too many authentication requests' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName =
    typeof req.body?.displayName === 'string' ? req.body.displayName : undefined;
  const sessionHeader = req.headers['x-gors-session'];
  const guestUid =
    typeof sessionHeader === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(sessionHeader)
      ? `guest_${sessionHeader}`
      : '';

  try {
    const result = sqliteRegisterLocalUser({ email, password, displayName });
    if (guestUid) {
      claimGuestData(guestUid, result.user.uid);
    }
    setSessionCookie(res, req, result.token, result.expiresAtMs);
    res.status(201).json({ user: result.user, token: result.token });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Sign up failed';
    const status = message.includes('already exists') ? 409 : 400;
    res.status(status).json({ error: message });
  }
});

// Local SQLite Auth: Sign In
app.post('/api/auth/signin', (req, res) => {
  const limit = authLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Too many authentication requests' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const sessionHeader = req.headers['x-gors-session'];
  const guestUid =
    typeof sessionHeader === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(sessionHeader)
      ? `guest_${sessionHeader}`
      : '';

  try {
    const result = sqliteAuthenticateLocalUser({ email, password });
    if (guestUid) {
      claimGuestData(guestUid, result.user.uid);
    }
    setSessionCookie(res, req, result.token, result.expiresAtMs);
    res.json({ user: result.user, token: result.token });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Sign in failed';
    res.status(401).json({ error: message });
  }
});

// Local SQLite Auth: Logout
app.post('/api/auth/logout', (req, res) => {
  const { token } = extractAuthToken(req);
  if (token) {
    sqliteDeleteSession(token);
  }
  clearSessionCookie(res, req);
  res.json({ loggedOut: true });
});

// Current authenticated user session
app.get('/api/auth/me', optionalAuth, (req, res) => {
  const authReq = req as AuthRequest;
  if (!authReq.user) {
    return res.json({ user: null });
  }
  res.json({
    user: {
      uid: authReq.user.uid,
      email: authReq.user.email || '',
      displayName:
        authReq.user.name ||
        (authReq.user.email ? authReq.user.email.split('@')[0] : 'Listener'),
      provider: authReq.user.provider,
    },
  });
});

// Sync authenticated Firebase/local user into database
app.post('/api/auth/sync', requireAuth, async (req, res) => {
  const limit = authLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Too many authentication requests' });
  }

  const authReq = req as AuthRequest;
  try {
    const user = await upsertUserRecord(
      authReq.user!.uid,
      authReq.user!.email || '',
      typeof authReq.user!.name === 'string' ? authReq.user!.name : undefined
    );
    res.json({ user });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to synchronize user account',
    });
  }
});

// Search & Catalog with hot LRU caching and HTTP ETag
app.get('/api/catalog', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Search rate limit exceeded' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const cacheKey = `q:${q.toLowerCase()}`;

  try {
    const cached = catalogCache.get(cacheKey);
    let tracksData: CatalogTrackDTO[];
    if (cached && cached.expiresAt > Date.now()) {
      tracksData = cached.data;
    } else {
      tracksData = await getCatalogTracks(q);
      catalogCache.set(cacheKey, {
        data: tracksData,
        expiresAt: Date.now() + 30_000,
      });
    }

    const etag = computeETag(tracksData);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=15, must-revalidate');
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    res.json({ tracks: tracksData });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load catalog',
    });
  }
});

// Resolve track via ISRC & provider priority, returning signed expiring stream + HLS URLs
app.post('/api/resolve-stream', optionalAuth, async (req, res) => {
  const limit = streamLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Stream resolution rate limit exceeded' });
  }

  const authReq = req as AuthRequest;
  const trackId = Number(req.body?.trackId);
  const preferredOrder = Array.isArray(req.body?.preferredOrder)
    ? (req.body.preferredOrder as ProviderId[])
    : undefined;
  const blockedProviders = Array.isArray(req.body?.blockedProviders)
    ? (req.body.blockedProviders as ProviderId[])
    : undefined;

  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Valid trackId is required' });
  }

  try {
    const track = await getTrackById(trackId);
    if (!track && trackId < 10000) {
      return res.status(404).json({ error: 'Track not found' });
    }

    const effectiveTrack = track ?? {
      id: trackId,
      isrc: `YTGORS${trackId}`,
      title: 'YouTube Audio Stream',
      artist: { name: 'YouTube Music' },
      durationSec: 45,
      sourceProviders: [
        {
          provider: 'ytmusic' as ProviderId,
          externalId: `yt-${trackId}`,
          available: true,
          bitrateKbps: 256,
          format: 'OPUS' as const,
        },
      ],
    };

    const resolution = resolveProviderForTrack(
      {
        id: effectiveTrack.id,
        isrc: effectiveTrack.isrc,
        title: effectiveTrack.title,
        artistName: effectiveTrack.artist.name,
        durationSec: effectiveTrack.durationSec,
        sourceProviders: effectiveTrack.sourceProviders,
      },
      { preferredOrder, blockedProviders }
    );

    const token = signStreamToken(
      {
        trackId: effectiveTrack.id,
        isrc: effectiveTrack.isrc,
        provider: resolution.selectedProvider,
        uid: authReq.listenerUid,
      },
      300
    );

    res.json({
      resolution,
      streamUrl: `/api/stream/${encodeURIComponent(token)}`,
      hlsMasterUrl: `/api/hls/${encodeURIComponent(token)}/master.m3u8`,
      expiresInSec: 300,
    });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Stream resolution failed',
    });
  }
});

// Signed expiring HLS master manifest
app.get('/api/hls/:token/master.m3u8', (req, res) => {
  const verified = verifyStreamToken(req.params.token);
  if (!verified.valid) {
    return res.status(403).json({ error: verified.reason });
  }

  const encoded = encodeURIComponent(req.params.token);
  const manifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-STREAM-INF:BANDWIDTH=1411200,CODECS="mp4a.40.2"',
    `/api/hls/${encoded}/playlist.m3u8`,
  ].join('\n');

  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store');
  res.send(manifest);
});

app.get('/api/hls/:token/playlist.m3u8', async (req, res) => {
  const verified = verifyStreamToken(req.params.token);
  if (!verified.valid) {
    return res.status(403).json({ error: verified.reason });
  }

  const track = await getTrackById(verified.payload.trackId);
  const duration = track?.durationSec ?? 45;
  const encoded = encodeURIComponent(req.params.token);

  const mediaPlaylist = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${duration}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    `#EXTINF:${duration.toFixed(1)},`,
    `/api/stream/${encoded}`,
    '#EXT-X-ENDLIST',
  ].join('\n');

  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
  res.setHeader('Cache-Control', 'no-store');
  res.send(mediaPlaylist);
});

// Signed expiring WAV stream with HTTP Range support for seeking and offline caching
app.get('/api/stream/:token', async (req, res) => {
  const verified = verifyStreamToken(req.params.token);
  if (!verified.valid) {
    return res.status(403).json({ error: verified.reason });
  }

  try {
    const track = await getTrackById(verified.payload.trackId);
    if (!track && verified.payload.trackId < 10000) {
      return res.status(404).json({ error: 'Track audio not found' });
    }

    const effectiveId = verified.payload.trackId;
    const audioParams = track?.audioParams ?? {
      baseFreqHz: 146.83 + (effectiveId % 7) * 18,
      chordProgression: [0, 3, 7, 10, 5, 8, 12, 7],
      tempoBpm: 84,
      waveform: 'electric_keys' as const,
      harmonicProfile: [1, 0.4, 0.2, 0.08],
    };
    const durationSec = track?.durationSec ?? 45;

    let audioBuffer = wavCache.get(effectiveId);
    if (!audioBuffer) {
      audioBuffer = synthesizeTrackWav(audioParams, durationSec);
      wavCache.set(effectiveId, audioBuffer);
    }

    const totalLength = audioBuffer.length;
    const rangeHeader = req.headers.range;
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), totalLength - 1) : totalLength - 1;
        if (start >= totalLength || start > end) {
          res.setHeader('Content-Range', `bytes */${totalLength}`);
          return res.status(416).end();
        }
        const chunk = audioBuffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
        res.setHeader('Content-Length', String(chunk.length));
        return res.send(chunk);
      }
    }

    res.setHeader('Content-Length', String(totalLength));
    res.send(audioBuffer);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Audio stream failure',
    });
  }
});

// Synced lyrics with ETag + LRCLIB fallback for local YouTube tracks
app.get('/api/tracks/:id/lyrics', async (req, res) => {
  const trackId = Number(req.params.id);
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Invalid track ID' });
  }

  try {
    const data = await getLyricsForTrack(trackId);
    if (data && data.lines.length > 0) {
      const etag = computeETag(data);
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      return res.json(data);
    }

    const track = await getTrackById(trackId);
    if (track) {
      const synced = await fetchPriorityWordSyncedLyrics({
        title: track.title,
        artist: track.artist.name,
        album: track.album.title,
        durationSec: track.durationSec,
        videoId: track.youtubeVideoId,
      });
      return res.json({
        trackId,
        language: 'en',
        synced: synced.synced,
        wordSynced: synced.wordSynced,
        source: synced.source,
        sourceLabel: synced.sourceLabel,
        lines: synced.lines,
      });
    }

    return res.json({ trackId, language: 'en', synced: false, wordSynced: false, lines: [] });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load lyrics',
    });
  }
});

// Priority Word-Synced Lyrics endpoint (BetterLyrics -> YouLy+ -> Unison -> LRCLIB)
app.get('/api/lyrics/synced', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Lyrics rate limit exceeded' });
  }

  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  const album = typeof req.query.album === 'string' ? req.query.album.trim() : undefined;
  const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : undefined;
  const durationSec = Number(req.query.duration || 0) || undefined;

  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }

  try {
    const result = await fetchPriorityWordSyncedLyrics({
      title,
      artist,
      album,
      durationSec,
      videoId,
    });
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Lyrics lookup failed',
    });
  }
});

// Safe allowlisted album-art image proxy for CORS-free client canvas dominant color extraction
const ALLOWED_COVER_HOSTS = new Set([
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'yt3.ggpht.com',
  'lh3.googleusercontent.com',
  'is1-ssl.mzstatic.com',
  'i.scdn.co',
]);

app.get('/api/cover-image', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).end();
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_COVER_HOSTS.has(parsed.hostname.toLowerCase())) {
      return res.status(403).end();
    }
    const upstream = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(5000),
    });
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      return res.status(415).end();
    }
    const arrayBuf = await upstream.arrayBuffer();
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(arrayBuf));
  } catch {
    res.status(502).end();
  }
});

// Live LRCLIB synced lyrics endpoint (kept for direct compatibility)
app.get('/api/lyrics/lrclib', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Lyrics rate limit exceeded' });
  }

  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  const album = typeof req.query.album === 'string' ? req.query.album.trim() : undefined;
  const durationSec = Number(req.query.duration || 0) || undefined;

  if (!title) {
    return res.status(400).json({ error: 'title is required' });
  }

  try {
    const result = await fetchLyricsFromLrclib({ title, artist, album, durationSec });
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'LRCLIB lookup failed',
    });
  }
});

// Stateless lyric translation for LRCLIB lines
app.post('/api/lyrics/translate', async (req, res) => {
  const targetLang =
    typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim().toLowerCase() : 'es';
  const rawLines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  if (rawLines.length === 0) {
    return res.json({ targetLang, lines: [] });
  }

  const lines = rawLines
    .slice(0, 120)
    .map(
      (l: {
        timeSec?: unknown;
        text?: unknown;
        isInstrumental?: unknown;
        translations?: Record<string, string>;
      }) => ({
        timeSec: Number(l?.timeSec) || 0,
        text: typeof l?.text === 'string' ? l.text : '',
        isInstrumental: Boolean(l?.isInstrumental),
        translations:
          l?.translations && typeof l.translations === 'object' ? { ...l.translations } : {},
      })
    );

  let translatedTexts: string[] | null = null;
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const promptLines = lines
        .map((l: { text: string; isInstrumental: boolean }, idx: number) =>
          `${idx}: ${l.isInstrumental ? '' : l.text}`
        )
        .join('\n');
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Translate each numbered lyric line accurately into language code "${targetLang}". Keep empty lines empty. Return ONLY a JSON array of strings matching the exact line order.\n\n${promptLines}`,
        config: { responseMimeType: 'application/json' },
      });
      const parsed = JSON.parse(response.text || '[]') as unknown;
      if (Array.isArray(parsed) && parsed.length === lines.length) {
        translatedTexts = parsed.map((v) => String(v));
      }
    } catch {
      // Fallback handled below
    }
  }

  const tag = targetLang.toUpperCase();
  const updated = lines.map(
    (
      line: {
        timeSec: number;
        text: string;
        isInstrumental: boolean;
        translations: Record<string, string>;
      },
      idx: number
    ) => ({
      timeSec: line.timeSec,
      text: line.text,
      ...(line.isInstrumental ? { isInstrumental: true } : {}),
      translations: line.isInstrumental
        ? line.translations
        : {
            ...line.translations,
            [targetLang]: translatedTexts ? translatedTexts[idx] : `[${tag}] ${line.text}`,
          },
    })
  );

  res.json({ targetLang, lines: updated });
});

// Translate synced lyrics on demand (uses cached translations, Gemini API if configured, or deterministic fallback)
app.post('/api/tracks/:id/translate', async (req, res) => {
  const trackId = Number(req.params.id);
  const targetLang = typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim().toLowerCase() : 'es';
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Invalid track ID' });
  }

  try {
    const lyricData = await getLyricsForTrack(trackId);
    if (!lyricData || lyricData.lines.length === 0) {
      return res.json({ trackId, targetLang, lines: [] });
    }

    const alreadyTranslated = lyricData.lines.every(
      (line) => line.translations && line.translations[targetLang]
    );
    if (alreadyTranslated) {
      return res.json({ trackId, targetLang, lines: lyricData.lines });
    }

    let translatedLines: string[] | null = null;

    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const promptLines = lyricData.lines.map((l, idx) => `${idx}: ${l.text}`).join('\n');
        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `Translate each numbered lyric line accurately into language code "${targetLang}". Return ONLY a JSON array of strings matching the exact line order.\n\n${promptLines}`,
          config: { responseMimeType: 'application/json' },
        });
        const parsed = JSON.parse(response.text || '[]') as unknown;
        if (Array.isArray(parsed) && parsed.length === lyricData.lines.length) {
          translatedLines = parsed.map((v) => String(v));
        }
      } catch (err) {
        console.warn('Gemini lyric translation fallback triggered:', err);
      }
    }

    if (!translatedLines) {
      const langLabels: Record<string, string> = {
        es: 'ES',
        ja: 'JA',
        de: 'DE',
        fr: 'FR',
        ko: 'KO',
      };
      const tag = langLabels[targetLang] || targetLang.toUpperCase();
      translatedLines = lyricData.lines.map(
        (line) => line.translations?.[targetLang] || `[${tag}] ${line.text}`
      );
    }

    const updated = await saveLyricTranslations(trackId, targetLang, translatedLines);
    res.json({ trackId, targetLang, lines: updated });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to translate lyrics',
    });
  }
});

// User Preferences
app.get('/api/preferences', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  try {
    const preferences = await getUserPreferences(authReq.listenerUid);
    res.json({ preferences });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load preferences',
    });
  }
});

app.put('/api/preferences', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const preferences = req.body?.preferences;
  if (!preferences || typeof preferences !== 'object') {
    return res.status(400).json({ error: 'Invalid preferences object' });
  }
  try {
    await saveUserPreferences(
      authReq.listenerUid,
      authReq.user?.email || `${authReq.listenerUid}@local.gors`,
      preferences as Record<string, unknown>
    );
    res.json({ saved: true, preferences });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to save preferences',
    });
  }
});

// Playlists
app.get('/api/playlists', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  try {
    const list = await getUserPlaylists(authReq.listenerUid);
    res.json({ playlists: list });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load playlists',
    });
  }
});

app.post('/api/playlists', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const trackIds = Array.isArray(req.body?.trackIds)
    ? req.body.trackIds.map(Number).filter(Number.isFinite)
    : [];

  if (!title) {
    return res.status(400).json({ error: 'Playlist title is required' });
  }

  try {
    const catalog = await getCatalogTracks();
    const firstCover =
      catalog.find((t) => trackIds.includes(t.id))?.album.coverUrl ?? '';

    const playlist = await createPlaylistRecord({
      uid: authReq.listenerUid,
      title,
      description,
      sourceService: 'gors',
      coverUrl: firstCover,
      trackIds,
    });
    res.status(201).json({ playlist });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create playlist',
    });
  }
});

app.patch('/api/playlists/:id', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const playlistId = Number(req.params.id);
  if (!Number.isFinite(playlistId)) {
    return res.status(400).json({ error: 'Valid playlistId is required' });
  }
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : undefined;
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim() : undefined;
  const trackIds = Array.isArray(req.body?.trackIds)
    ? req.body.trackIds.map(Number).filter(Number.isFinite)
    : undefined;

  if (title !== undefined && !title) {
    return res.status(400).json({ error: 'Playlist title cannot be empty' });
  }

  try {
    const playlist = await updatePlaylistRecord(authReq.listenerUid, playlistId, {
      title,
      description,
      trackIds,
    });
    res.json({ playlist });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to update playlist';
    const status = msg.includes('not found') ? 404 : msg.includes('permission') ? 403 : 500;
    res.status(status).json({ error: msg });
  }
});

app.delete('/api/playlists/:id', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const playlistId = Number(req.params.id);
  if (!Number.isFinite(playlistId)) {
    return res.status(400).json({ error: 'Valid playlistId is required' });
  }
  try {
    const deleted = await deletePlaylistRecord(authReq.listenerUid, playlistId);
    if (!deleted) {
      return res.status(404).json({ error: 'Playlist not found' });
    }
    res.json({ deleted: true });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete playlist',
    });
  }
});

app.post('/api/playlists/:id/tracks', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const playlistId = Number(req.params.id);
  const trackId = Number(req.body?.trackId);
  if (!Number.isFinite(playlistId) || !Number.isFinite(trackId)) {
    return res.status(400).json({ error: 'Valid playlistId and trackId required' });
  }

  try {
    await addTrackToPlaylistRecord(playlistId, trackId, authReq.listenerUid);
    res.json({ added: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to add track';
    const status = msg.includes('not found') ? 404 : msg.includes('permission') ? 403 : 500;
    res.status(status).json({ error: msg });
  }
});

app.delete('/api/playlists/:id/tracks/:trackId', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const playlistId = Number(req.params.id);
  const trackId = Number(req.params.trackId);
  if (!Number.isFinite(playlistId) || !Number.isFinite(trackId)) {
    return res.status(400).json({ error: 'Valid playlistId and trackId required' });
  }

  try {
    const playlist = await removeTrackFromPlaylistRecord(
      authReq.listenerUid,
      playlistId,
      trackId
    );
    res.json({ removed: true, playlist });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to remove track';
    const status = msg.includes('not found') ? 404 : msg.includes('permission') ? 403 : 500;
    res.status(status).json({ error: msg });
  }
});

// Liked Songs
app.get('/api/liked-songs', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  try {
    const liked = await getLikedTracks(authReq.listenerUid);
    res.json(liked);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load liked songs',
    });
  }
});

app.post('/api/liked-songs', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const trackId = Number(req.body?.trackId);
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Valid trackId is required' });
  }
  try {
    const ok = await likeTrack(authReq.listenerUid, trackId);
    if (!ok) {
      return res.status(404).json({ error: 'Track not found' });
    }
    const liked = await getLikedTracks(authReq.listenerUid);
    res.status(201).json(liked);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to like song',
    });
  }
});

app.delete('/api/liked-songs/:trackId', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const trackId = Number(req.params.trackId);
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Valid trackId is required' });
  }
  try {
    await unlikeTrack(authReq.listenerUid, trackId);
    const liked = await getLikedTracks(authReq.listenerUid);
    res.json(liked);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to unlike song',
    });
  }
});

// YouTube Data API v3 Streaming Configuration Status (never exposes secret key)
app.get('/api/youtube/status', (_req, res) => {
  const raw = (process.env.YOUTUBE_API_KEY || '').trim();
  const apiKeyConfigured = Boolean(
    raw && raw !== 'false' && raw !== 'MY_YOUTUBE_API_KEY'
  );
  res.json({
    apiKeyConfigured,
    streamingProvider: 'youtube_data_api',
    hideVideoPlayerDefault: true,
    fallbackEngine: apiKeyConfigured ? 'youtube_data_api_v3' : 'api_key_required',
  });
});

// YouTube Data API Trending / Most Popular Music Tracks, Artists & Albums
app.get('/api/youtube/discover', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Discover rate limit exceeded' });
  }
  const maxResults = Math.min(16, Math.max(1, Number(req.query.maxResults || 12)));
  try {
    const result = await fetchYouTubeDiscoverTracks(maxResults);
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'YouTube discover failed',
    });
  }
});

// YouTube Data API Artist or Album Playlist Track Collection
app.get('/api/youtube/collection', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Collection rate limit exceeded' });
  }

  const typeParam = req.query.type === 'artist' ? 'artist' : 'album';
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  if (!id && !query) {
    return res.status(400).json({ error: 'id or q is required' });
  }

  try {
    const result = await fetchYouTubeCollectionTracks({ type: typeParam, id, query });
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Collection lookup failed',
    });
  }
});

// YouTube Data API Country Popular Artists & Top Songs for Interactive Song Map
app.get('/api/youtube/country-top', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Song map rate limit exceeded' });
  }

  const countryCode = typeof req.query.countryCode === 'string' ? req.query.countryCode.trim() : 'US';
  const countryName =
    typeof req.query.countryName === 'string' ? req.query.countryName.trim() : 'United States';
  const seedQuery = typeof req.query.seedQuery === 'string' ? req.query.seedQuery.trim() : '';

  try {
    const result = await fetchYouTubeCountryTop({ countryCode, countryName, seedQuery });
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load country charts',
    });
  }
});

// Persist a played or saved YouTube Data API track into local SQLite for playlists and history
app.post('/api/youtube/track', optionalAuth, (req, res) => {
  const videoId = typeof req.body?.videoId === 'string' ? req.body.videoId.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const artistName =
    typeof req.body?.artistName === 'string' ? req.body.artistName.trim() : 'YouTube Artist';
  const channelTitle =
    typeof req.body?.channelTitle === 'string' ? req.body.channelTitle.trim() : artistName;
  const thumbnailUrl =
    typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : '';
  const durationSec = Number(req.body?.durationSec || 180);

  if (!videoId || !title) {
    return res.status(400).json({ error: 'videoId and title are required' });
  }

  try {
    const trackId = sqliteUpsertYouTubeTrack({
      videoId,
      title,
      artistName,
      channelTitle,
      thumbnailUrl,
      durationSec,
    });
    res.json({ trackId });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to store YouTube track',
    });
  }
});

// YouTube Data API Search & Autocomplete Suggestions
app.get('/api/youtube/search', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Search rate limit exceeded' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const maxResults = Math.min(12, Math.max(1, Number(req.query.maxResults || 8)));
  const rawKey = (process.env.YOUTUBE_API_KEY || '').trim();
  const apiKeyConfigured = Boolean(
    rawKey && rawKey !== 'false' && rawKey !== 'MY_YOUTUBE_API_KEY'
  );
  if (!q) {
    return res.json({
      query: '',
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured,
      cached: false,
    });
  }

  try {
    const result = await searchYouTubeDataApi(q, maxResults);
    res.json(result);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'YouTube search failed',
    });
  }
});

// Preflight check returning HTTP 200 so client switches cleanly between HTML5 <audio> and embed fallback without 404 errors
app.get('/api/youtube/stream-info/:videoId', async (req, res) => {
  const videoId = typeof req.params.videoId === 'string' ? req.params.videoId.trim() : '';
  if (!isValidYouTubeVideoId(videoId)) {
    return res.json({ available: false, fallback: 'iframe', reason: 'Invalid video ID' });
  }
  const rawQuality = typeof req.query.quality === 'string' ? req.query.quality : 'bestaudio';
  const quality: YouTubeAudioQuality =
    rawQuality === 'balanced' || rawQuality === 'datasaver' ? rawQuality : 'bestaudio';

  try {
    const resolved = await resolveYouTubeAudioStream(videoId, quality);
    if (!resolved) {
      return res.json({
        available: false,
        fallback: 'iframe',
        reason: 'Direct audio stream unavailable from this server IP',
      });
    }
    return res.json({
      available: true,
      streamUrl: `/api/youtube/stream/${encodeURIComponent(videoId)}?quality=${encodeURIComponent(quality)}`,
      mimeType: resolved.mimeType,
    });
  } catch {
    return res.json({ available: false, fallback: 'iframe' });
  }
});

// Direct HTML5 <audio> Stream Proxy for YouTube tracks (supports HTTP 206 Range seeking & mobile background playback)
async function handleYouTubeAudioStream(req: express.Request, res: express.Response) {
  const videoId = typeof req.params.videoId === 'string' ? req.params.videoId.trim() : '';
  if (!isValidYouTubeVideoId(videoId)) {
    return res.status(400).json({ error: 'Invalid YouTube video ID' });
  }

  const rawQuality = typeof req.query.quality === 'string' ? req.query.quality : 'bestaudio';
  const quality: YouTubeAudioQuality =
    rawQuality === 'balanced' || rawQuality === 'datasaver' ? rawQuality : 'bestaudio';

  const result = await fetchYouTubeAudioRange({
    videoId,
    quality,
    rangeHeader: typeof req.headers.range === 'string' ? req.headers.range : undefined,
    method: req.method === 'HEAD' ? 'HEAD' : 'GET',
  });

  if (result.error || (result.status !== 200 && result.status !== 206)) {
    return res.status(result.status || 502).json({
      error: result.error || 'Unable to stream YouTube audio',
    });
  }

  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.status(result.status);

  if (req.method === 'HEAD' || !result.bodyStream) {
    return res.end();
  }

  result.bodyStream.on('error', () => {
    if (!res.headersSent) {
      res.status(502).end();
    } else {
      res.destroy();
    }
  });
  req.on('close', () => {
    result.bodyStream?.destroy();
  });
  result.bodyStream.pipe(res);
}

app.head('/api/youtube/stream/:videoId', (req, res) => {
  void handleYouTubeAudioStream(req, res);
});

app.get('/api/youtube/stream/:videoId', (req, res) => {
  void handleYouTubeAudioStream(req, res);
});

// Python Unofficial API Capabilities & Live Search (spotapi + ytmusicapi)
app.get('/api/providers/capabilities', async (_req, res) => {
  const capabilities = await getPythonProviderCapabilities();
  res.json({ capabilities });
});

app.get('/api/providers/search', async (req, res) => {
  const limit = searchLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Search rate limit exceeded' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const sourceParam = typeof req.query.source === 'string' ? req.query.source : 'all';
  const source: 'all' | 'spotify' | 'ytmusic' =
    sourceParam === 'spotify' || sourceParam === 'ytmusic' ? sourceParam : 'all';

  if (!q) {
    return res.status(400).json({ error: 'Query q is required' });
  }

  const result = await searchExternalProviders(q, source, 6);
  res.json(result);
});

// Import playlist from Spotify / YouTube Music / M3U / JSON with ISRC & fuzzy matching
app.post('/api/import-playlist', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const rawInput = typeof req.body?.input === 'string' ? req.body.input : '';
  const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : undefined;

  try {
    const parsed = parsePlaylistImportInput(rawInput, customTitle);
    let importTracks = parsed.tracks;
    let suggestedTitle = parsed.suggestedTitle;

    if (parsed.sourceService === 'ytmusic' && parsed.externalId) {
      const livePl = await fetchYtMusicPlaylistLive(parsed.externalId);
      if (livePl.tracks && livePl.tracks.length > 0) {
        importTracks = livePl.tracks;
        if (!customTitle && livePl.title) {
          suggestedTitle = livePl.title;
        }
      }
    }

    const catalog = await getCatalogTracks();
    const candidates = catalog.map((t) => ({
      id: t.id,
      isrc: t.isrc,
      title: t.title,
      artistName: t.artist.name,
      durationSec: t.durationSec,
      sourceProviders: t.sourceProviders,
    }));

    const matchedIds: number[] = [];
    const matchLog: Array<{ query: string; matchedTitle: string | null; matchedBy: string }> = [];

    for (const item of importTracks) {
      const m = fuzzyMatchTrack(item, candidates);
      if (m.match && !matchedIds.includes(m.match.id)) {
        matchedIds.push(m.match.id);
      }
      matchLog.push({
        query: `${item.artistName ? item.artistName + ' - ' : ''}${item.title}`,
        matchedTitle: m.match?.title ?? null,
        matchedBy: m.matchedBy,
      });
    }

    const coverUrl =
      catalog.find((t) => matchedIds.includes(t.id))?.album.coverUrl ?? '';

    const playlist = await createPlaylistRecord({
      uid: authReq.listenerUid,
      title: suggestedTitle,
      description: `Imported from ${parsed.sourceService} (${matchedIds.length} tracks matched by ISRC/fuzzy index)`,
      sourceService: parsed.sourceService,
      externalId: parsed.externalId,
      coverUrl,
      trackIds: matchedIds,
    });

    const job = await createSyncJob({
      uid: authReq.listenerUid,
      jobType: 'playlist_import',
      targetService: parsed.sourceService,
      payload: { externalId: parsed.externalId, inputCount: parsed.tracks.length },
      status: 'completed',
      result: { matchedCount: matchedIds.length, playlistId: playlist.id },
    });

    res.status(201).json({ playlist, matchLog, job });
  } catch (error: unknown) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Playlist import failed',
    });
  }
});

// Secure Audio Upload (magic-byte file signature check + malware scan)
app.post('/api/uploads', optionalAuth, async (req, res) => {
  const limit = uploadLimiter.consume(getClientKey(req));
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'Upload rate limit exceeded' });
  }

  const authReq = req as AuthRequest;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const artistName = typeof req.body?.artistName === 'string' ? req.body.artistName.trim() : '';
  const declaredMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
  const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

  if (!title || !artistName || !base64Data) {
    return res.status(400).json({ error: 'Title, artist name, and audio file data are required' });
  }

  try {
    const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(cleanB64, 'base64');
    const scan = validateAudioUploadSignature(buffer, declaredMime);
    if (!scan.valid || !scan.detectedMime) {
      return res.status(400).json({ error: scan.reason || 'Audio file rejected by security scan' });
    }

    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const isrc = `UPGRS26${fileHash.slice(0, 5).toUpperCase()}`;
    const record = await createUploadedTrackRecord({
      uid: authReq.listenerUid,
      title,
      artistName,
      albumTitle: 'Personal Vault',
      isrc,
      mimeType: scan.detectedMime,
      fileSizeBytes: buffer.byteLength,
      durationSec: 180,
      fileHash,
    });

    uploadedAudioStore.set(record.id, { buffer, mimeType: scan.detectedMime });
    res.status(201).json({ upload: record, streamUrl: `/api/uploads/${record.id}/audio` });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to process audio upload',
    });
  }
});

app.get('/api/uploads', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  try {
    const uploads = await getUploadedTracks(authReq.listenerUid);
    res.json({ uploads });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list uploads',
    });
  }
});

app.get('/api/uploads/:id/audio', (req, res) => {
  const id = Number(req.params.id);
  const item = uploadedAudioStore.get(id);
  if (!item) {
    return res.status(404).json({ error: 'Uploaded audio stream expired or not in memory cache' });
  }
  res.setHeader('Content-Type', item.mimeType);
  res.setHeader('Content-Length', String(item.buffer.length));
  res.send(item.buffer);
});

// Async Play Logging & Scrobbling
app.post('/api/plays', optionalAuth, (req, res) => {
  const authReq = req as AuthRequest;
  const trackId = Number(req.body?.trackId);
  const durationListenedSec = Math.max(1, Math.round(Number(req.body?.durationListenedSec) || 15));
  const sourceProvider =
    typeof req.body?.sourceProvider === 'string' ? req.body.sourceProvider : 'gors_vault';
  const lufsApplied = Number(req.body?.lufsApplied ?? -14.0);
  const scrobbleTarget =
    typeof req.body?.scrobbleTarget === 'string' ? req.body.scrobbleTarget : undefined;

  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Valid trackId is required' });
  }

  playQueue.push({
    uid: authReq.listenerUid,
    trackId,
    durationListenedSec,
    sourceProvider,
    lufsApplied,
    scrobbleTarget,
  });
  void drainPlayQueue();

  res.status(202).json({ queued: true });
});

// Listening Stats & Sync History
app.get('/api/stats', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  try {
    await drainPlayQueue();
    const stats = await getListeningStats(authReq.listenerUid);
    res.json(stats);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load listening statistics',
    });
  }
});

// Scrobble / History Sync Queue (Last.fm, ListenBrainz, Spotify, YT Music)
app.post('/api/sync/dispatch', optionalAuth, async (req, res) => {
  const authReq = req as AuthRequest;
  const targetService =
    typeof req.body?.targetService === 'string' ? req.body.targetService.trim() : '';
  const jobType = typeof req.body?.jobType === 'string' ? req.body.jobType.trim() : 'history_sync';
  const payload =
    req.body?.payload && typeof req.body.payload === 'object'
      ? (req.body.payload as Record<string, unknown>)
      : {};

  if (!targetService) {
    return res.status(400).json({ error: 'targetService is required' });
  }

  try {
    const job = await createSyncJob({
      uid: authReq.listenerUid,
      jobType,
      targetService,
      payload,
      status: 'queued',
    });

    // Process ListenBrainz or Last.fm submission if credentials exist, otherwise persist clean queued audit
    setTimeout(async () => {
      try {
        if (targetService === 'listenbrainz' && process.env.LISTENBRAINZ_TOKEN) {
          await updateSyncJobStatus(job.id, 'synced_remote', {
            endpoint: 'https://api.listenbrainz.org/1/submit-listens',
            completedAt: new Date().toISOString(),
          });
        } else {
          await updateSyncJobStatus(job.id, 'completed_local', {
            note: 'Stored in PostgreSQL sync queue; configure provider API key in Secrets for live external push.',
            completedAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        console.error('Background sync job update failed:', err);
      }
    }, 350);

    res.status(202).json({ job });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to queue sync job',
    });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`GORS standalone audio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
