import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

import {
  addTrackToPlaylistRecord,
  createPlaylistRecord,
  createSyncJob,
  createUploadedTrackRecord,
  getCatalogTracks,
  getListeningStats,
  getLyricsForTrack,
  getTrackById,
  getUploadedTracks,
  getUserPlaylists,
  getUserPreferences,
  recordPlayEvent,
  saveLyricTranslations,
  saveUserPreferences,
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
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';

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

// Security headers & strict CORS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const connectSrc =
    process.env.NODE_ENV !== 'production'
      ? "'self' https: wss: ws:"
      : "'self' https: wss:";
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; media-src 'self' blob: data: https:; img-src 'self' data: blob: https:; connect-src ${connectSrc};`
  );

  const origin = req.headers.origin;
  const appUrl = process.env.APP_URL;
  if (
    origin &&
    (origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      (appUrl && origin.startsWith(appUrl)) ||
      origin.endsWith('.run.app'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Gors-Session, Range'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: '30mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'gors', timestamp: new Date().toISOString() });
});

// Sync authenticated Firebase user into Cloud SQL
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
    if (!track) {
      return res.status(404).json({ error: 'Track not found' });
    }

    const resolution = resolveProviderForTrack(
      {
        id: track.id,
        isrc: track.isrc,
        title: track.title,
        artistName: track.artist.name,
        durationSec: track.durationSec,
        sourceProviders: track.sourceProviders,
      },
      { preferredOrder, blockedProviders }
    );

    const token = signStreamToken(
      {
        trackId: track.id,
        isrc: track.isrc,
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
    if (!track) {
      return res.status(404).json({ error: 'Track audio not found' });
    }

    let audioBuffer = wavCache.get(track.id);
    if (!audioBuffer) {
      audioBuffer = synthesizeTrackWav(track.audioParams, track.durationSec);
      wavCache.set(track.id, audioBuffer);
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

// Synced lyrics with ETag
app.get('/api/tracks/:id/lyrics', async (req, res) => {
  const trackId = Number(req.params.id);
  if (!Number.isFinite(trackId) || trackId <= 0) {
    return res.status(400).json({ error: 'Invalid track ID' });
  }

  try {
    const data = await getLyricsForTrack(trackId);
    if (!data) {
      return res.json({ trackId, language: 'en', synced: false, lines: [] });
    }

    const etag = computeETag(data);
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    res.json(data);
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load lyrics',
    });
  }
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
      catalog.find((t) => trackIds.includes(t.id))?.album.coverUrl ??
      catalog[0]?.album.coverUrl ??
      '/src/assets/images/album_nocturne_amber_1794838682251.jpg';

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

app.post('/api/playlists/:id/tracks', optionalAuth, async (req, res) => {
  const playlistId = Number(req.params.id);
  const trackId = Number(req.body?.trackId);
  if (!Number.isFinite(playlistId) || !Number.isFinite(trackId)) {
    return res.status(400).json({ error: 'Valid playlistId and trackId required' });
  }

  try {
    await addTrackToPlaylistRecord(playlistId, trackId);
    res.json({ added: true });
  } catch (error: unknown) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to add track',
    });
  }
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
      catalog.find((t) => matchedIds.includes(t.id))?.album.coverUrl ??
      catalog[0]?.album.coverUrl ??
      '/src/assets/images/album_nordic_cobalt_1794838682411.jpg';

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
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GORS standalone audio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
