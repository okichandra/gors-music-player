import {
  normalizeTrackForLrclib,
  parseLrcContent,
  type ParsedLyricLine,
} from '../core/lrclib.ts';
import { MemorySearchCache } from '../core/searchCache.ts';
import {
  parseWordSyncedTtml,
  parseYouLyPlusResponse,
} from '../core/wordLyrics.ts';
import { fetchLyricsFromLrclib } from './lrclibClient.ts';

export type LyricsProviderId =
  | 'betterlyrics'
  | 'youlyplus'
  | 'unison'
  | 'lrclib'
  | 'none';

export interface PriorityLyricsResult {
  found: boolean;
  synced: boolean;
  wordSynced: boolean;
  source: LyricsProviderId;
  sourceLabel: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  lines: ParsedLyricLine[];
}

const wordLyricsCache = new MemorySearchCache<PriorityLyricsResult>(
  250,
  30 * 60 * 1000
);

const DEFAULT_HEADERS = {
  'User-Agent': 'GORS Standalone Music Player/1.0',
  Accept: 'application/json, text/plain, */*',
};

const YOULY_PLUS_MIRRORS = [
  'https://lyricsplus.binimum.org',
  'https://lyricsplus.atomix.one',
  'https://lyricsplus.prjktla.my.id',
  'https://lyricsplus-seven.vercel.app',
];

async function queryBetterLyrics(params: {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}): Promise<PriorityLyricsResult | null> {
  try {
    const url = new URL('https://api.betterlyrics.org/getLyrics');
    url.searchParams.set('s', params.title);
    url.searchParams.set('a', params.artist);
    if (params.album && !params.album.toLowerCase().includes('youtube')) {
      url.searchParams.set('album', params.album);
    }
    if (params.durationSec && params.durationSec > 0) {
      url.searchParams.set('d', String(Math.round(params.durationSec)));
    }

    const res = await fetch(url.toString(), {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as { ttml?: string };
    if (!data?.ttml || typeof data.ttml !== 'string') return null;

    const parsed = parseWordSyncedTtml(data.ttml);
    if (parsed.lines.length === 0) return null;

    return {
      found: true,
      synced: parsed.synced,
      wordSynced: parsed.wordSynced,
      source: 'betterlyrics',
      sourceLabel: 'BetterLyrics',
      trackName: params.title,
      artistName: params.artist,
      albumName: params.album,
      lines: parsed.lines,
    };
  } catch {
    return null;
  }
}

async function queryYouLyPlus(params: {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}): Promise<PriorityLyricsResult | null> {
  for (const base of YOULY_PLUS_MIRRORS) {
    try {
      const url = new URL(`${base}/v2/lyrics/get`);
      url.searchParams.set('title', params.title);
      url.searchParams.set('artist', params.artist);
      if (params.album && !params.album.toLowerCase().includes('youtube')) {
        url.searchParams.set('album', params.album);
      }
      if (params.durationSec && params.durationSec > 0) {
        url.searchParams.set('duration', String(Math.round(params.durationSec)));
      }
      url.searchParams.set('source', 'apple,musixmatch,spotify');

      const res = await fetch(url.toString(), {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as Record<string, unknown>;
      const parsed = parseYouLyPlusResponse(data);
      if (parsed.lines.length === 0) continue;

      return {
        found: true,
        synced: parsed.synced,
        wordSynced: parsed.wordSynced,
        source: 'youlyplus',
        sourceLabel: 'YouLy+',
        trackName: params.title,
        artistName: params.artist,
        albumName: params.album,
        lines: parsed.lines,
      };
    } catch {
      // Try next YouLy+ mirror
    }
  }
  return null;
}

async function queryUnison(params: {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  videoId?: string;
}): Promise<PriorityLyricsResult | null> {
  const urls: string[] = [];
  if (params.videoId && /^[a-zA-Z0-9_-]{11}$/.test(params.videoId)) {
    urls.push(
      `https://unison.betterlyrics.org/lyrics?v=${encodeURIComponent(params.videoId)}`
    );
  }
  const metaUrl = new URL('https://unison.betterlyrics.org/lyrics');
  metaUrl.searchParams.set('song', params.title);
  metaUrl.searchParams.set('artist', params.artist);
  if (params.album && !params.album.toLowerCase().includes('youtube')) {
    metaUrl.searchParams.set('album', params.album);
  }
  if (params.durationSec && params.durationSec > 0) {
    metaUrl.searchParams.set('duration', String(Math.round(params.durationSec)));
  }
  urls.push(metaUrl.toString());

  for (const endpoint of urls) {
    try {
      const res = await fetch(endpoint, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;

      const json = (await res.json()) as {
        success?: boolean;
        data?: {
          lyrics?: string;
          format?: string;
          syncType?: string;
          song?: string;
          artist?: string;
        };
      };

      const rawLyrics = json?.data?.lyrics;
      if (!json?.success || typeof rawLyrics !== 'string' || !rawLyrics.trim()) {
        continue;
      }

      if (rawLyrics.includes('<p') || json.data?.format === 'ttml') {
        const parsed = parseWordSyncedTtml(rawLyrics);
        if (parsed.lines.length > 0) {
          return {
            found: true,
            synced: parsed.synced,
            wordSynced: parsed.wordSynced,
            source: 'unison',
            sourceLabel: 'Unison',
            trackName: json.data?.song || params.title,
            artistName: json.data?.artist || params.artist,
            albumName: params.album,
            lines: parsed.lines,
          };
        }
      } else {
        const lrcLines = parseLrcContent(rawLyrics);
        if (lrcLines.length > 0) {
          return {
            found: true,
            synced: true,
            wordSynced: false,
            source: 'unison',
            sourceLabel: 'Unison',
            trackName: json.data?.song || params.title,
            artistName: json.data?.artist || params.artist,
            albumName: params.album,
            lines: lrcLines,
          };
        }
      }
    } catch {
      // Try metadata fallback
    }
  }
  return null;
}

/**
 * Fetches lyrics prioritizing word-synced sources in order:
 * 1. BetterLyrics (api.betterlyrics.org)
 * 2. YouLy+ (LyricsPlus v2)
 * 3. Unison (unison.betterlyrics.org)
 * 4. LRCLIB (line-synced fallback)
 */
export async function fetchPriorityWordSyncedLyrics(params: {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  videoId?: string;
}): Promise<PriorityLyricsResult> {
  const cleaned = normalizeTrackForLrclib(params.title, params.artist);
  const durationSec = Math.round(params.durationSec || 0);
  const cacheKey = `ws:${cleaned.artist}::${cleaned.title}::${params.videoId || ''}::${durationSec}`;
  const cached = wordLyricsCache.get(cacheKey);
  if (cached) return cached;

  const query = {
    title: cleaned.title,
    artist: cleaned.artist,
    album: params.album,
    durationSec: durationSec || undefined,
    videoId: params.videoId,
  };

  // Query all three word-synced providers in parallel, then select strictly by priority
  const [betterRes, youlyRes, unisonRes] = await Promise.all([
    queryBetterLyrics(query),
    queryYouLyPlus(query),
    queryUnison(query),
  ]);

  const orderedCandidates = [betterRes, youlyRes, unisonRes].filter(
    (item): item is PriorityLyricsResult => Boolean(item && item.lines.length > 0)
  );

  const wordSyncedMatch = orderedCandidates.find((c) => c.wordSynced);
  if (wordSyncedMatch) {
    wordLyricsCache.set(cacheKey, wordSyncedMatch);
    return wordSyncedMatch;
  }

  // Fallback to LRCLIB (line-synced) or any line-synced candidate above
  const lrclib = await fetchLyricsFromLrclib({
    title: params.title,
    artist: params.artist,
    album: params.album,
    durationSec,
  });

  if (lrclib.synced && lrclib.lines.length > 0) {
    const res: PriorityLyricsResult = {
      found: true,
      synced: true,
      wordSynced: false,
      source: 'lrclib',
      sourceLabel: 'LRCLIB',
      trackName: lrclib.trackName || cleaned.title,
      artistName: lrclib.artistName || cleaned.artist,
      albumName: lrclib.albumName,
      lines: lrclib.lines,
    };
    wordLyricsCache.set(cacheKey, res);
    return res;
  }

  if (orderedCandidates.length > 0) {
    wordLyricsCache.set(cacheKey, orderedCandidates[0]);
    return orderedCandidates[0];
  }

  if (lrclib.found && lrclib.lines.length > 0) {
    const res: PriorityLyricsResult = {
      found: true,
      synced: lrclib.synced,
      wordSynced: false,
      source: 'lrclib',
      sourceLabel: 'LRCLIB',
      trackName: lrclib.trackName || cleaned.title,
      artistName: lrclib.artistName || cleaned.artist,
      albumName: lrclib.albumName,
      lines: lrclib.lines,
    };
    wordLyricsCache.set(cacheKey, res);
    return res;
  }

  return {
    found: false,
    synced: false,
    wordSynced: false,
    source: 'none',
    sourceLabel: 'None',
    trackName: cleaned.title,
    artistName: cleaned.artist,
    lines: [],
  };
}
