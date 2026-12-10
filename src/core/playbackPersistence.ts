import type { GorsView, RepeatMode, TrackDTO } from '../store/playerSlice';

export const PLAYBACK_SNAPSHOT_STORAGE_KEY = 'gors_playback_snapshot_v1';
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PERSISTED_QUEUE_TRACKS = 50;

const RESTORABLE_VIEWS: ReadonlySet<GorsView> = new Set([
  'discover',
  'search',
  'player',
  'lyrics',
  'artist',
  'album',
  'stats',
  'settings',
]);

export interface PlaybackSnapshot {
  version: 1;
  currentTrack: TrackDTO;
  queueTracks: TrackDTO[];
  currentTimeSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  activeView: GorsView;
  savedAt: number;
}

function isValidTrackDTO(value: unknown): value is TrackDTO {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<TrackDTO>;
  return (
    typeof v.id === 'number' &&
    Number.isFinite(v.id) &&
    typeof v.title === 'string' &&
    v.title.trim().length > 0 &&
    Boolean(v.artist && typeof v.artist.name === 'string') &&
    Boolean(v.album && typeof v.album.title === 'string')
  );
}

export function buildPlaybackSnapshot(params: {
  currentTrack: TrackDTO | null;
  catalog: TrackDTO[];
  queue: number[];
  currentTimeSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  activeView: GorsView;
  nowMs?: number;
}): PlaybackSnapshot | null {
  if (!params.currentTrack || !isValidTrackDTO(params.currentTrack)) {
    return null;
  }

  const byId = new Map<number, TrackDTO>();
  for (const t of params.catalog) {
    if (isValidTrackDTO(t)) byId.set(t.id, t);
  }
  byId.set(params.currentTrack.id, params.currentTrack);

  const queueTracks: TrackDTO[] = [];
  const seen = new Set<number>();
  for (const id of params.queue) {
    if (seen.has(id)) continue;
    const item = byId.get(id);
    if (item) {
      queueTracks.push(item);
      seen.add(id);
    }
    if (queueTracks.length >= MAX_PERSISTED_QUEUE_TRACKS) break;
  }

  if (!seen.has(params.currentTrack.id)) {
    queueTracks.unshift(params.currentTrack);
  }

  const safeDuration =
    Number.isFinite(params.durationSec) && params.durationSec > 0
      ? params.durationSec
      : params.currentTrack.durationSec || 0;

  const safeTime =
    Number.isFinite(params.currentTimeSec) && params.currentTimeSec > 0
      ? safeDuration > 0
        ? Math.min(params.currentTimeSec, safeDuration)
        : params.currentTimeSec
      : 0;

  return {
    version: 1,
    currentTrack: params.currentTrack,
    queueTracks,
    currentTimeSec: Number(safeTime.toFixed(2)),
    durationSec: safeDuration,
    shuffle: Boolean(params.shuffle),
    repeatMode:
      params.repeatMode === 'off' || params.repeatMode === 'one' ? params.repeatMode : 'all',
    activeView: RESTORABLE_VIEWS.has(params.activeView) ? params.activeView : 'discover',
    savedAt: params.nowMs ?? Date.now(),
  };
}

export function serializePlaybackSnapshot(snapshot: PlaybackSnapshot): string {
  return JSON.stringify(snapshot);
}

export function deserializePlaybackSnapshot(
  raw: string | null | undefined,
  nowMs: number = Date.now()
): PlaybackSnapshot | null {
  if (!raw || typeof raw !== 'string') return null;

  try {
    const parsed = JSON.parse(raw) as Partial<PlaybackSnapshot>;
    if (!parsed || parsed.version !== 1) return null;
    if (!isValidTrackDTO(parsed.currentTrack)) return null;

    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
    if (savedAt > 0 && nowMs - savedAt > SNAPSHOT_MAX_AGE_MS) {
      return null;
    }

    const queueTracks = Array.isArray(parsed.queueTracks)
      ? parsed.queueTracks.filter(isValidTrackDTO).slice(0, MAX_PERSISTED_QUEUE_TRACKS)
      : [parsed.currentTrack];

    if (!queueTracks.some((t) => t.id === parsed.currentTrack!.id)) {
      queueTracks.unshift(parsed.currentTrack);
    }

    const durationSec =
      typeof parsed.durationSec === 'number' &&
      Number.isFinite(parsed.durationSec) &&
      parsed.durationSec > 0
        ? parsed.durationSec
        : parsed.currentTrack.durationSec || 0;

    const rawTime =
      typeof parsed.currentTimeSec === 'number' && Number.isFinite(parsed.currentTimeSec)
        ? Math.max(0, parsed.currentTimeSec)
        : 0;

    const currentTimeSec = durationSec > 0 ? Math.min(rawTime, durationSec) : rawTime;

    return {
      version: 1,
      currentTrack: parsed.currentTrack,
      queueTracks,
      currentTimeSec,
      durationSec,
      shuffle: Boolean(parsed.shuffle),
      repeatMode:
        parsed.repeatMode === 'off' || parsed.repeatMode === 'one' ? parsed.repeatMode : 'all',
      activeView:
        parsed.activeView && RESTORABLE_VIEWS.has(parsed.activeView)
          ? parsed.activeView
          : 'discover',
      savedAt: savedAt || nowMs,
    };
  } catch {
    return null;
  }
}

export function savePlaybackSnapshot(snapshot: PlaybackSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      PLAYBACK_SNAPSHOT_STORAGE_KEY,
      serializePlaybackSnapshot(snapshot)
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function loadPlaybackSnapshot(): PlaybackSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PLAYBACK_SNAPSHOT_STORAGE_KEY);
    return deserializePlaybackSnapshot(raw);
  } catch {
    return null;
  }
}

export function clearPlaybackSnapshot(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(PLAYBACK_SNAPSHOT_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
}
