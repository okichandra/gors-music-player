export type YouTubeAudioQuality = 'bestaudio' | 'balanced' | 'datasaver';

export interface InnertubeAudioFormat {
  itag?: number;
  url?: string;
  mimeType?: string;
  bitrate?: number;
  contentLength?: string | number;
  audioQuality?: string;
}

export interface SelectedAudioFormat {
  itag: number;
  url: string;
  mimeType: string;
  bitrate: number;
  contentLength: number | null;
}

export interface ParsedHttpRange {
  start: number;
  end?: number;
  headerValue: string;
}

/**
 * Validates a YouTube 11-character (or compatible) video ID safely.
 */
export function isValidYouTubeVideoId(videoId: string): boolean {
  return /^[a-zA-Z0-9_-]{6,20}$/.test(videoId.trim());
}

/**
 * Normalizes MIME type string by stripping codecs parameter for clean HTTP Content-Type headers.
 */
export function normalizeAudioMimeType(rawMime?: string): string {
  const base = (rawMime || 'audio/mp4').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/webm' || base === 'audio/mpeg' || base === 'audio/ogg') {
    return base;
  }
  return 'audio/mp4';
}

/**
 * Selects the highest-compatibility adaptive audio format for HTML5 `<audio>` playback
 * across Android Chrome, iOS Safari, and Desktop browsers.
 *
 * Prioritizes `audio/mp4` (AAC-LC / HE-AAC) because iOS Safari + Android Chrome + Desktop
 * support MP4/AAC natively in `<audio>` with HTTP 206 seeking, whereas WebM/Opus fails on iOS Safari.
 */
export function selectBestYouTubeAudioFormat(
  formats: InnertubeAudioFormat[],
  quality: YouTubeAudioQuality = 'bestaudio'
): SelectedAudioFormat | null {
  const usable = formats.filter(
    (f): f is InnertubeAudioFormat & { url: string; mimeType: string } =>
      Boolean(
        f &&
          typeof f.url === 'string' &&
          f.url.startsWith('http') &&
          typeof f.mimeType === 'string' &&
          f.mimeType.toLowerCase().startsWith('audio/')
      )
  );

  if (usable.length === 0) return null;

  const mp4Formats = usable
    .filter((f) => f.mimeType.toLowerCase().includes('audio/mp4'))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

  const webmFormats = usable
    .filter((f) => f.mimeType.toLowerCase().includes('audio/webm'))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

  const pool = mp4Formats.length > 0 ? mp4Formats : webmFormats.length > 0 ? webmFormats : usable;

  let chosen = pool[0];
  if (quality === 'datasaver') {
    chosen = pool[pool.length - 1];
  } else if (quality === 'balanced' && pool.length >= 2) {
    // Prefer ~128kbps AAC (itag 140) over ultra-low or oversized bitrates when available
    chosen =
      pool.find((f) => (f.bitrate || 0) >= 96_000 && (f.bitrate || 0) <= 160_000) ?? pool[0];
  }

  const parsedLen = Number(chosen.contentLength);
  return {
    itag: Number(chosen.itag) || 140,
    url: chosen.url,
    mimeType: normalizeAudioMimeType(chosen.mimeType),
    bitrate: Number(chosen.bitrate) || 128000,
    contentLength: Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null,
  };
}

/**
 * Parses an incoming HTTP `Range: bytes=start-end` header safely.
 */
export function parseHttpRangeHeader(
  rangeHeader: string | undefined,
  totalBytes?: number | null
): ParsedHttpRange | null {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = rangeHeader.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!match) return null;

  const start = Number(match[1]);
  if (!Number.isFinite(start) || start < 0) return null;

  let end = match[2] ? Number(match[2]) : undefined;
  if (end !== undefined && (!Number.isFinite(end) || end < start)) {
    return null;
  }

  if (typeof totalBytes === 'number' && totalBytes > 0) {
    if (start >= totalBytes) return null;
    if (end !== undefined) {
      end = Math.min(end, totalBytes - 1);
    }
  }

  return {
    start,
    end,
    headerValue: end !== undefined ? `bytes=${start}-${end}` : `bytes=${start}-`,
  };
}
