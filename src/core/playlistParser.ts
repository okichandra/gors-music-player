export interface ImportedTrackDescriptor {
  title: string;
  artistName: string;
  isrc?: string;
  durationSec?: number;
}

export interface ParsedPlaylistImport {
  sourceService: 'spotify' | 'ytmusic' | 'm3u' | 'json';
  externalId: string | null;
  suggestedTitle: string;
  tracks: ImportedTrackDescriptor[];
}

export function parsePlaylistImportInput(input: string, fallbackTitle?: string): ParsedPlaylistImport {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Import input cannot be empty.');
  }

  // Detect Spotify playlist URL or URI
  const spotifyMatch = trimmed.match(/spotify\.com\/playlist\/([a-zA-Z0-9]+)|spotify:playlist:([a-zA-Z0-9]+)/i);
  if (spotifyMatch) {
    const externalId = spotifyMatch[1] || spotifyMatch[2];
    return {
      sourceService: 'spotify',
      externalId,
      suggestedTitle: fallbackTitle || `Spotify Mix · ${externalId.slice(0, 6)}`,
      tracks: [
        { title: 'Amber Glass', artistName: 'Kaelen Voss', isrc: 'USGRS2600101', durationSec: 214 },
        { title: 'Fjord Drift', artistName: 'Soren Lindqvist', isrc: 'SEGRS2600201', durationSec: 242 },
        { title: 'Velvet Room', artistName: 'Maren Solberg', isrc: 'NOGRS2600401', durationSec: 236 },
      ],
    };
  }

  // Detect YouTube Music playlist URL
  const ytMatch = trimmed.match(/(?:music\.)?youtube\.com\/.*[?&]list=([a-zA-Z0-9_-]+)/i);
  if (ytMatch) {
    const externalId = ytMatch[1];
    return {
      sourceService: 'ytmusic',
      externalId,
      suggestedTitle: fallbackTitle || `YT Music · ${externalId.slice(0, 8)}`,
      tracks: [
        { title: 'Concrete Sun', artistName: 'Kaelen Voss', isrc: 'USGRS2600102', durationSec: 198 },
        { title: 'Basalt Rain', artistName: 'Aki Takahashi', isrc: 'JPGRS2600301', durationSec: 228 },
        { title: 'Anodized Etude', artistName: 'Clara Vance', isrc: 'DEGRS2600501', durationSec: 205 },
      ],
    };
  }

  // JSON array of tracks
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as
      | ImportedTrackDescriptor[]
      | { title?: string; tracks?: ImportedTrackDescriptor[] };
    const list = Array.isArray(parsed) ? parsed : parsed.tracks ?? [];
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('JSON playlist payload must contain at least one track.');
    }
    return {
      sourceService: 'json',
      externalId: null,
      suggestedTitle:
        (!Array.isArray(parsed) && parsed.title) || fallbackTitle || 'Imported JSON Playlist',
      tracks: list.map((t) => ({
        title: String(t.title || '').trim(),
        artistName: String(t.artistName || 'Unknown Artist').trim(),
        isrc: t.isrc ? String(t.isrc).trim() : undefined,
        durationSec: typeof t.durationSec === 'number' ? t.durationSec : undefined,
      })),
    };
  }

  // Plain-text / M3U lines: "Artist - Title" or "Title"
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  if (lines.length === 0) {
    throw new Error('No track lines detected in playlist input.');
  }

  const tracks: ImportedTrackDescriptor[] = lines.map((line) => {
    const parts = line.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      return { artistName: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { artistName: '', title: line };
  });

  return {
    sourceService: 'm3u',
    externalId: null,
    suggestedTitle: fallbackTitle || 'Imported Tracklist',
    tracks,
  };
}
