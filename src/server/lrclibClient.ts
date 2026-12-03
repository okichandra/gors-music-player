import {
  buildTimedLinesFromPlain,
  normalizeTrackForLrclib,
  parseLrcContent,
  type ParsedLyricLine,
} from '../core/lrclib.ts';
import { MemorySearchCache } from '../core/searchCache.ts';

export interface LrclibResult {
  found: boolean;
  synced: boolean;
  source: 'lrclib';
  trackName: string;
  artistName: string;
  albumName?: string;
  lines: ParsedLyricLine[];
}

interface LrclibApiTrack {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const lrclibCache = new MemorySearchCache<LrclibResult>(200, 30 * 60 * 1000);

const LRCLIB_HEADERS = {
  'User-Agent': 'GORS Standalone Music Player v1.0 (https://gors.app)',
  Accept: 'application/json',
};

function convertRecordToResult(
  record: LrclibApiTrack,
  fallbackDurationSec: number
): LrclibResult | null {
  if (record.syncedLyrics && record.syncedLyrics.trim()) {
    const lines = parseLrcContent(record.syncedLyrics);
    if (lines.length > 0) {
      return {
        found: true,
        synced: true,
        source: 'lrclib',
        trackName: record.trackName || '',
        artistName: record.artistName || '',
        albumName: record.albumName,
        lines,
      };
    }
  }

  if (record.plainLyrics && record.plainLyrics.trim()) {
    const lines = buildTimedLinesFromPlain(
      record.plainLyrics,
      record.duration || fallbackDurationSec
    );
    if (lines.length > 0) {
      return {
        found: true,
        synced: false,
        source: 'lrclib',
        trackName: record.trackName || '',
        artistName: record.artistName || '',
        albumName: record.albumName,
        lines,
      };
    }
  }

  return null;
}

function pickBestCandidate(
  candidates: LrclibApiTrack[],
  durationSec: number
): LrclibApiTrack | null {
  if (!candidates.length) return null;

  const syncedCandidates = candidates.filter(
    (c) => typeof c.syncedLyrics === 'string' && c.syncedLyrics.trim().length > 0
  );
  const pool =
    syncedCandidates.length > 0
      ? syncedCandidates
      : candidates.filter(
          (c) => typeof c.plainLyrics === 'string' && c.plainLyrics.trim().length > 0
        );

  if (pool.length === 0) return null;
  if (!durationSec || durationSec <= 0) return pool[0];

  return pool.slice().sort((a, b) => {
    const diffA = a.duration ? Math.abs(a.duration - durationSec) : 999;
    const diffB = b.duration ? Math.abs(b.duration - durationSec) : 999;
    return diffA - diffB;
  })[0];
}

export async function fetchLyricsFromLrclib(params: {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}): Promise<LrclibResult> {
  const cleaned = normalizeTrackForLrclib(params.title, params.artist);
  const durationSec = Math.round(params.durationSec || 0);
  const cacheKey = `v2:${cleaned.artist}::${cleaned.title}::${durationSec}`;
  const cached = lrclibCache.get(cacheKey);
  if (cached) return cached;

  // 1. Try exact match via /api/get when artist & title look clean
  try {
    const getUrl = new URL('https://lrclib.net/api/get');
    getUrl.searchParams.set('track_name', cleaned.title);
    getUrl.searchParams.set('artist_name', cleaned.artist);
    if (params.album && !params.album.toLowerCase().includes('youtube')) {
      getUrl.searchParams.set('album_name', params.album);
    }
    if (durationSec > 0) {
      getUrl.searchParams.set('duration', String(durationSec));
    }

    const res = await fetch(getUrl.toString(), {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as LrclibApiTrack;
      const converted = convertRecordToResult(data, durationSec || 180);
      if (converted) {
        lrclibCache.set(cacheKey, converted);
        return converted;
      }
    }
  } catch {
    // Fall through to LRCLIB search endpoint
  }

  // 2. Fallback to /api/search with track_name + artist_name
  try {
    const searchUrl = new URL('https://lrclib.net/api/search');
    searchUrl.searchParams.set('track_name', cleaned.title);
    if (cleaned.artist) {
      searchUrl.searchParams.set('artist_name', cleaned.artist);
    }

    const res = await fetch(searchUrl.toString(), {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const list = (await res.json()) as LrclibApiTrack[];
      if (Array.isArray(list) && list.length > 0) {
        const best = pickBestCandidate(list, durationSec);
        if (best) {
          const converted = convertRecordToResult(best, durationSec || 180);
          if (converted) {
            lrclibCache.set(cacheKey, converted);
            return converted;
          }
        }
      }
    }
  } catch {
    // Fall through to broad query search
  }

  // 3. Broad query search (?q=artist title) for YouTube titles with unusual formatting
  try {
    const broadUrl = new URL('https://lrclib.net/api/search');
    broadUrl.searchParams.set('q', `${cleaned.artist} ${cleaned.title}`.trim());

    const res = await fetch(broadUrl.toString(), {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const list = (await res.json()) as LrclibApiTrack[];
      if (Array.isArray(list) && list.length > 0) {
        const best = pickBestCandidate(list, durationSec);
        if (best) {
          const converted = convertRecordToResult(best, durationSec || 180);
          if (converted) {
            lrclibCache.set(cacheKey, converted);
            return converted;
          }
        }
      }
    }
  } catch {
    // Return clean empty result
  }

  const empty: LrclibResult = {
    found: false,
    synced: false,
    source: 'lrclib',
    trackName: cleaned.title,
    artistName: cleaned.artist,
    lines: [],
  };
  return empty;
}
