export interface ParsedLyricLine {
  timeSec: number;
  text: string;
  translations?: Record<string, string>;
}

export interface CleanedTrackQuery {
  title: string;
  artist: string;
}

const NOISE_PATTERNS: RegExp[] = [
  /\((?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|lyrics?|audio(?:\s*only)?|mv|(?:4k|hd|hq)(?:\s*remaster(?:ed)?)?|remaster(?:ed)?(?:\s*\d{4})?|live|explicit|feat\.?[^)]*|ft\.?[^)]*)\)/gi,
  /\[(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|lyrics?|audio(?:\s*only)?|mv|(?:4k|hd|hq)(?:\s*remaster(?:ed)?)?|remaster(?:ed)?(?:\s*\d{4})?|live|explicit|feat\.?[^\]]*|ft\.?[^\]]*)\]/gi,
  /\s*[-–—|]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video)|lyrics?)$/gi,
];

/**
 * Strips common YouTube video noise ("(Official Video)", "[Lyrics]", "- Topic")
 * and separates "Artist - Title" video titles into clean LRCLIB query fields.
 */
export function normalizeTrackForLrclib(
  rawTitle: string,
  rawArtist: string
): CleanedTrackQuery {
  let artist = rawArtist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();

  let title = rawTitle.trim();
  for (const pattern of NOISE_PATTERNS) {
    title = title.replace(pattern, ' ');
  }
  title = title.replace(/\s{2,}/g, ' ').trim();

  // Many YouTube music videos format title as "Artist - Song Name"
  const dashSplit = title.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const candidateArtist = dashSplit[0].trim();
    const candidateTitle = dashSplit.slice(1).join(' - ').trim();
    if (candidateArtist && candidateTitle) {
      if (
        !artist ||
        artist.toLowerCase() === 'youtube artist' ||
        artist.toLowerCase() === 'youtube music' ||
        title.toLowerCase().includes(artist.toLowerCase()) ||
        candidateArtist.toLowerCase().includes(artist.toLowerCase()) ||
        artist.toLowerCase().includes(candidateArtist.toLowerCase()) ||
        artist.toLowerCase().endsWith('official')
      ) {
        artist = candidateArtist;
        title = candidateTitle;
      }
    }
  }

  return {
    title: title || rawTitle.trim(),
    artist: artist || rawArtist.trim(),
  };
}

/**
 * Parses standard LRC format ("[mm:ss.xx] lyric line") into sorted time-synced lines.
 * Supports multiple timestamps on a single line (e.g. "[00:12.00][01:02.50] Chorus").
 */
export function parseLrcContent(lrcText: string): ParsedLyricLine[] {
  if (!lrcText || !lrcText.trim()) return [];

  const parsed: ParsedLyricLine[] = [];
  const lines = lrcText.split(/\r?\n/);
  const timestampRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lines) {
    const matches = Array.from(rawLine.matchAll(timestampRegex));
    if (matches.length === 0) continue;

    const cleanText = rawLine.replace(timestampRegex, '').trim();
    if (!cleanText) continue;

    for (const match of matches) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fracRaw = match[3] || '0';
      const millis =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
          ? Number(fracRaw) * 10
          : Number(fracRaw);

      const timeSec = Math.round((minutes * 60 + seconds + millis / 1000) * 100) / 100;
      if (Number.isFinite(timeSec)) {
        parsed.push({ timeSec, text: cleanText });
      }
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

/**
 * Converts plain un-synced lyrics into evenly distributed lines when synced LRC is absent.
 */
export function buildTimedLinesFromPlain(
  plainLyrics: string,
  durationSec: number = 180
): ParsedLyricLine[] {
  const cleanLines = plainLyrics
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (cleanLines.length === 0) return [];
  const safeDuration = Math.max(30, durationSec || 180);
  const step = safeDuration / (cleanLines.length + 1);

  return cleanLines.map((text, index) => ({
    timeSec: Math.round(step * (index + 0.5) * 10) / 10,
    text,
  }));
}
