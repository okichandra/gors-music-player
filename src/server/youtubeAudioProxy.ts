import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import {
  isValidYouTubeVideoId,
  parseHttpRangeHeader,
  selectBestYouTubeAudioFormat,
  type InnertubeAudioFormat,
  type YouTubeAudioQuality,
} from '../core/youtubeAudioStream.ts';

interface CachedAudioStream {
  url: string;
  mimeType: string;
  contentLength: number | null;
  userAgent: string;
  expiresAtMs: number;
}

interface InnertubeClientProfile {
  name: string;
  userAgent: string;
  context: {
    client: Record<string, unknown>;
  };
}

const CLIENT_PROFILES: InnertubeClientProfile[] = [
  {
    name: 'ANDROID_VR',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.57.29 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    context: {
      client: {
        clientName: 'ANDROID_VR',
        clientVersion: '1.57.29',
        androidSdkVersion: 32,
        hl: 'en',
        gl: 'US',
      },
    },
  },
  {
    name: 'ANDROID',
    userAgent: 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip',
    context: {
      client: {
        clientName: 'ANDROID',
        clientVersion: '19.29.37',
        androidSdkVersion: 34,
        hl: 'en',
        gl: 'US',
      },
    },
  },
  {
    name: 'IOS',
    userAgent:
      'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)',
    context: {
      client: {
        clientName: 'IOS',
        clientVersion: '19.29.1',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        hl: 'en',
        gl: 'US',
      },
    },
  },
];

const streamUrlCache = new Map<string, CachedAudioStream>();
const MAX_CACHE_ENTRIES = 120;

function getCacheKey(videoId: string, quality: YouTubeAudioQuality): string {
  return `${videoId}:${quality}`;
}

function setCachedStream(key: string, entry: CachedAudioStream) {
  if (streamUrlCache.has(key)) {
    streamUrlCache.delete(key);
  } else if (streamUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = streamUrlCache.keys().next().value;
    if (oldest) streamUrlCache.delete(oldest);
  }
  streamUrlCache.set(key, entry);
}

export async function resolveYouTubeAudioStream(
  videoId: string,
  quality: YouTubeAudioQuality = 'bestaudio',
  forceRefresh: boolean = false
): Promise<CachedAudioStream | null> {
  if (!isValidYouTubeVideoId(videoId)) return null;

  const cacheKey = getCacheKey(videoId, quality);
  if (!forceRefresh) {
    const cached = streamUrlCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now() + 30_000) {
      return cached;
    }
  }

  for (const profile of CLIENT_PROFILES) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': profile.userAgent,
        },
        body: JSON.stringify({
          videoId,
          context: profile.context,
        }),
      });
      clearTimeout(timeout);

      if (!res.ok) continue;

      const data = (await res.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          expiresInSeconds?: string | number;
          adaptiveFormats?: InnertubeAudioFormat[];
        };
      };

      const adaptiveFormats = data.streamingData?.adaptiveFormats ?? [];
      const selected = selectBestYouTubeAudioFormat(adaptiveFormats, quality);
      if (!selected) continue;

      const ttlSec = Math.min(
        3600,
        Math.max(300, Number(data.streamingData?.expiresInSeconds || 1800) - 120)
      );

      const entry: CachedAudioStream = {
        url: selected.url,
        mimeType: selected.mimeType,
        contentLength: selected.contentLength,
        userAgent: profile.userAgent,
        expiresAtMs: Date.now() + ttlSec * 1000,
      };
      setCachedStream(cacheKey, entry);
      return entry;
    } catch {
      // Try next Innertube client profile
    }
  }

  return null;
}

export interface StreamProxyResult {
  status: number;
  headers: Record<string, string>;
  bodyStream: Readable | null;
  error?: string;
}

export async function fetchYouTubeAudioRange(params: {
  videoId: string;
  quality: YouTubeAudioQuality;
  rangeHeader?: string;
  method?: 'GET' | 'HEAD';
}): Promise<StreamProxyResult> {
  const { videoId, quality, rangeHeader, method = 'GET' } = params;

  for (let attempt = 0; attempt < 2; attempt++) {
    const resolved = await resolveYouTubeAudioStream(videoId, quality, attempt > 0);
    if (!resolved) {
      return {
        status: 404,
        headers: {},
        bodyStream: null,
        error: 'Unable to extract audio stream for this video.',
      };
    }

    const parsedRange = parseHttpRangeHeader(rangeHeader, resolved.contentLength);
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': resolved.userAgent,
    };
    if (parsedRange) {
      upstreamHeaders.Range = parsedRange.headerValue;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      const upstreamRes = await fetch(resolved.url, {
        method,
        headers: upstreamHeaders,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if ((upstreamRes.status === 403 || upstreamRes.status === 410) && attempt === 0) {
        // Cached signature/URL expired; invalidate & retry once
        streamUrlCache.delete(getCacheKey(videoId, quality));
        continue;
      }

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        return {
          status: upstreamRes.status,
          headers: {},
          bodyStream: null,
          error: `Upstream audio returned HTTP ${upstreamRes.status}`,
        };
      }

      const headers: Record<string, string> = {
        'Content-Type': upstreamRes.headers.get('content-type') || resolved.mimeType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=900',
      };
      const len = upstreamRes.headers.get('content-length');
      if (len) headers['Content-Length'] = len;
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) headers['Content-Range'] = contentRange;

      const bodyStream =
        method === 'HEAD' || !upstreamRes.body
          ? null
          : Readable.fromWeb(upstreamRes.body as unknown as NodeWebReadableStream);

      return {
        status: upstreamRes.status,
        headers,
        bodyStream,
      };
    } catch (err) {
      if (attempt === 1) {
        return {
          status: 502,
          headers: {},
          bodyStream: null,
          error: err instanceof Error ? err.message : 'Audio upstream stream failed',
        };
      }
    }
  }

  return {
    status: 502,
    headers: {},
    bodyStream: null,
    error: 'Audio upstream stream failed',
  };
}
