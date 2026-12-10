import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SourceProviderRef, AudioSynthesisParams } from '../db/schema';

export type GorsView =
  | 'discover'
  | 'search'
  | 'player'
  | 'artist'
  | 'album'
  | 'lyrics'
  | 'stats'
  | 'settings';

export type RepeatMode = 'off' | 'all' | 'one';

export interface TrackDTO {
  id: number;
  isrc: string;
  trackNumber: number;
  title: string;
  durationSec: number;
  lufsIntegrated: number;
  truePeakDb: number;
  bpm: number;
  musicalKey: string;
  sampleRateHz: number;
  bitDepth: number;
  explicit: boolean;
  sourceProviders: SourceProviderRef[];
  audioParams: AudioSynthesisParams;
  album: {
    id: number;
    slug: string;
    title: string;
    releaseYear: number;
    coverUrl: string;
    dominantColor: string;
    secondaryColor: string;
    genre: string;
    label: string;
    upc: string;
  };
  artist: {
    id: number;
    slug: string;
    name: string;
    bio: string;
    country: string;
    imageUrl: string;
    genres: string[];
    monthlyListeners: number;
  };
  youtubeVideoId?: string;
  youtubeChannelTitle?: string;
}

export interface SelectedYouTubeArtist {
  id: string;
  channelId: string;
  name: string;
  imageUrl: string;
}

export interface SelectedYouTubeAlbum {
  id: string;
  playlistId: string;
  title: string;
  artistName: string;
  coverUrl: string;
}

export interface PlayerState {
  catalog: TrackDTO[];
  catalogLoading: boolean;
  catalogError: string | null;
  queue: number[];
  currentTrackId: number | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  muted: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  activeProvider: string;
  resolutionNotice: string;
  streamMode: 'hls' | 'direct';
  offlineTrackIds: number[];
  eqBandsDb: number[];
  eqPreset: string;
  r128Enabled: boolean;
  targetLufs: number;
  speed: number;
  pitchSemitones: number;
  preservePitch: boolean;
  crossfadeSec: number;
  spatialWidth: number;
  activeView: GorsView;
  selectedArtistSlug: string | null;
  selectedAlbumSlug: string | null;
  selectedYouTubeArtist: SelectedYouTubeArtist | null;
  selectedYouTubeAlbum: SelectedYouTubeAlbum | null;
  likedTrackIds: number[];
  likedTracks: TrackDTO[];
}

const initialState: PlayerState = {
  catalog: [],
  catalogLoading: false,
  catalogError: null,
  queue: [],
  currentTrackId: null,
  isPlaying: false,
  isBuffering: false,
  currentTimeSec: 0,
  durationSec: 0,
  volume: 0.85,
  muted: false,
  repeatMode: 'all',
  shuffle: false,
  activeProvider: 'youtube_data_api',
  resolutionNotice: 'YouTube Data API streaming ready',
  streamMode: 'hls',
  offlineTrackIds: [],
  eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqPreset: 'Flat',
  r128Enabled: true,
  targetLufs: -14.0,
  speed: 1.0,
  pitchSemitones: 0,
  preservePitch: true,
  crossfadeSec: 2,
  spatialWidth: 0.25,
  activeView: 'discover',
  selectedArtistSlug: null,
  selectedAlbumSlug: null,
  selectedYouTubeArtist: null,
  selectedYouTubeAlbum: null,
  likedTrackIds: [],
  likedTracks: [],
};

const playerSlice = createSlice({
  name: 'player',
  initialState,
  reducers: {
    setCatalog(state, action: PayloadAction<TrackDTO[]>) {
      const merged = [...action.payload];
      for (const existing of state.catalog) {
        if (!merged.some((t) => t.id === existing.id)) {
          merged.push(existing);
        }
      }
      state.catalog = merged;
      state.catalogLoading = false;
      state.catalogError = null;
      if (state.queue.length === 0 && merged.length > 0) {
        state.queue = merged.map((t) => t.id);
      }
    },
    setCatalogLoading(state, action: PayloadAction<boolean>) {
      state.catalogLoading = action.payload;
    },
    setCatalogError(state, action: PayloadAction<string | null>) {
      state.catalogError = action.payload;
      state.catalogLoading = false;
    },
    hydratePlaybackSnapshot(
      state,
      action: PayloadAction<{
        currentTrack: TrackDTO;
        queueTracks: TrackDTO[];
        currentTimeSec: number;
        durationSec: number;
        shuffle: boolean;
        repeatMode: RepeatMode;
        activeView: GorsView;
      }>
    ) {
      // Do not overwrite if user has already started playing a track in this session
      if (state.currentTrackId !== null) return;
      const incomingTracks = [action.payload.currentTrack, ...action.payload.queueTracks];
      for (const tr of incomingTracks) {
        if (!state.catalog.some((c) => c.id === tr.id)) {
          state.catalog.push(tr);
        }
      }
      const nextQueue = action.payload.queueTracks.map((t) => t.id);
      if (!nextQueue.includes(action.payload.currentTrack.id)) {
        nextQueue.unshift(action.payload.currentTrack.id);
      }
      state.queue = nextQueue;
      state.currentTrackId = action.payload.currentTrack.id;
      state.currentTimeSec = action.payload.currentTimeSec;
      state.durationSec =
        action.payload.durationSec || action.payload.currentTrack.durationSec;
      state.shuffle = action.payload.shuffle;
      state.repeatMode = action.payload.repeatMode;
      state.isPlaying = false;
      state.isBuffering = false;
      if (
        action.payload.activeView !== 'artist' &&
        action.payload.activeView !== 'album' &&
        action.payload.activeView !== 'search'
      ) {
        state.activeView = action.payload.activeView;
      } else if (action.payload.activeView === 'search') {
        state.activeView = 'discover';
      }
    },
    upsertExternalTrack(state, action: PayloadAction<TrackDTO>) {
      const idx = state.catalog.findIndex((t) => t.id === action.payload.id);
      if (idx >= 0) {
        state.catalog[idx] = action.payload;
      } else {
        state.catalog.push(action.payload);
      }
      if (!state.queue.includes(action.payload.id)) {
        state.queue.unshift(action.payload.id);
      }
    },
    setCurrentTrack(state, action: PayloadAction<{ trackId: number; autoPlay?: boolean }>) {
      state.currentTrackId = action.payload.trackId;
      const found = state.catalog.find((t) => t.id === action.payload.trackId);
      if (found) {
        state.durationSec = found.durationSec;
      }
      state.currentTimeSec = 0;
      if (!state.queue.includes(action.payload.trackId)) {
        state.queue.unshift(action.payload.trackId);
      }
      if (action.payload.autoPlay !== undefined) {
        state.isPlaying = action.payload.autoPlay;
      }
    },
    setQueue(state, action: PayloadAction<number[]>) {
      state.queue = action.payload;
    },
    setIsPlaying(state, action: PayloadAction<boolean>) {
      state.isPlaying = action.payload;
    },
    setIsBuffering(state, action: PayloadAction<boolean>) {
      state.isBuffering = action.payload;
    },
    setPlaybackProgress(state, action: PayloadAction<{ currentTimeSec: number; durationSec?: number }>) {
      state.currentTimeSec = action.payload.currentTimeSec;
      if (action.payload.durationSec && Number.isFinite(action.payload.durationSec)) {
        state.durationSec = action.payload.durationSec;
      }
    },
    setVolume(state, action: PayloadAction<number>) {
      state.volume = Math.max(0, Math.min(1, action.payload));
      if (state.volume > 0 && state.muted) state.muted = false;
    },
    toggleMute(state) {
      state.muted = !state.muted;
    },
    cycleRepeatMode(state) {
      state.repeatMode =
        state.repeatMode === 'off' ? 'all' : state.repeatMode === 'all' ? 'one' : 'off';
    },
    toggleShuffle(state) {
      state.shuffle = !state.shuffle;
    },
    setResolutionMeta(
      state,
      action: PayloadAction<{ provider: string; notice: string }>
    ) {
      state.activeProvider = action.payload.provider;
      state.resolutionNotice = action.payload.notice;
    },
    setStreamMode(state, action: PayloadAction<'hls' | 'direct'>) {
      state.streamMode = action.payload;
    },
    setOfflineTrackIds(state, action: PayloadAction<number[]>) {
      state.offlineTrackIds = action.payload;
    },
    addOfflineTrackId(state, action: PayloadAction<number>) {
      if (!state.offlineTrackIds.includes(action.payload)) {
        state.offlineTrackIds.push(action.payload);
      }
    },
    removeOfflineTrackId(state, action: PayloadAction<number>) {
      state.offlineTrackIds = state.offlineTrackIds.filter((id) => id !== action.payload);
    },
    setEqBand(state, action: PayloadAction<{ index: number; db: number }>) {
      const next = [...state.eqBandsDb];
      next[action.payload.index] = Math.max(-12, Math.min(12, action.payload.db));
      state.eqBandsDb = next;
      state.eqPreset = 'Custom';
    },
    applyEqPreset(state, action: PayloadAction<{ name: string; bands: number[] }>) {
      state.eqPreset = action.payload.name;
      state.eqBandsDb = [...action.payload.bands];
    },
    setR128Enabled(state, action: PayloadAction<boolean>) {
      state.r128Enabled = action.payload;
    },
    setTargetLufs(state, action: PayloadAction<number>) {
      state.targetLufs = Math.max(-23, Math.min(-9, action.payload));
    },
    setSpeed(state, action: PayloadAction<number>) {
      state.speed = Math.max(0.5, Math.min(2.0, action.payload));
    },
    setPitchSemitones(state, action: PayloadAction<number>) {
      state.pitchSemitones = Math.max(-12, Math.min(12, action.payload));
    },
    setPreservePitch(state, action: PayloadAction<boolean>) {
      state.preservePitch = action.payload;
    },
    setCrossfadeSec(state, action: PayloadAction<number>) {
      state.crossfadeSec = Math.max(0, Math.min(12, action.payload));
    },
    setSpatialWidth(state, action: PayloadAction<number>) {
      state.spatialWidth = Math.max(0, Math.min(1, action.payload));
    },
    navigateView(state, action: PayloadAction<GorsView>) {
      state.activeView = action.payload;
    },
    openArtistView(state, action: PayloadAction<string>) {
      state.selectedArtistSlug = action.payload;
      state.selectedYouTubeArtist = null;
      state.activeView = 'artist';
    },
    openAlbumView(state, action: PayloadAction<string>) {
      state.selectedAlbumSlug = action.payload;
      state.selectedYouTubeAlbum = null;
      state.activeView = 'album';
    },
    openYouTubeArtist(state, action: PayloadAction<SelectedYouTubeArtist>) {
      state.selectedYouTubeArtist = action.payload;
      state.selectedArtistSlug = null;
      state.activeView = 'artist';
    },
    openYouTubeAlbum(state, action: PayloadAction<SelectedYouTubeAlbum>) {
      state.selectedYouTubeAlbum = action.payload;
      state.selectedAlbumSlug = null;
      state.activeView = 'album';
    },
    enqueueTrack(state, action: PayloadAction<TrackDTO>) {
      const tr = action.payload;
      const idx = state.catalog.findIndex((t) => t.id === tr.id);
      if (idx >= 0) {
        state.catalog[idx] = tr;
      } else {
        state.catalog.push(tr);
      }
      if (!state.queue.includes(tr.id)) {
        const curIdx = state.currentTrackId ? state.queue.indexOf(state.currentTrackId) : -1;
        if (curIdx >= 0) {
          state.queue.splice(curIdx + 1, 0, tr.id);
        } else {
          state.queue.push(tr.id);
        }
      }
    },
    setLikedSongs(
      state,
      action: PayloadAction<{ trackIds: number[]; tracks: TrackDTO[] }>
    ) {
      state.likedTrackIds = action.payload.trackIds;
      state.likedTracks = action.payload.tracks;
      for (const tr of action.payload.tracks) {
        if (!state.catalog.some((c) => c.id === tr.id)) {
          state.catalog.push(tr);
        }
      }
    },
    hydrateAudioSettings(
      state,
      action: PayloadAction<
        Partial<
          Pick<
            PlayerState,
            | 'volume'
            | 'eqBandsDb'
            | 'eqPreset'
            | 'r128Enabled'
            | 'targetLufs'
            | 'speed'
            | 'pitchSemitones'
            | 'preservePitch'
            | 'crossfadeSec'
            | 'spatialWidth'
            | 'streamMode'
          >
        >
      >
    ) {
      return { ...state, ...action.payload };
    },
  },
});

export const {
  setCatalog,
  setCatalogLoading,
  setCatalogError,
  hydratePlaybackSnapshot,
  upsertExternalTrack,
  setCurrentTrack,
  setQueue,
  setIsPlaying,
  setIsBuffering,
  setPlaybackProgress,
  setVolume,
  toggleMute,
  cycleRepeatMode,
  toggleShuffle,
  setResolutionMeta,
  setStreamMode,
  setOfflineTrackIds,
  addOfflineTrackId,
  removeOfflineTrackId,
  setEqBand,
  applyEqPreset,
  setR128Enabled,
  setTargetLufs,
  setSpeed,
  setPitchSemitones,
  setPreservePitch,
  setCrossfadeSec,
  setSpatialWidth,
  navigateView,
  openArtistView,
  openAlbumView,
  openYouTubeArtist,
  openYouTubeAlbum,
  enqueueTrack,
  setLikedSongs,
  hydrateAudioSettings,
} = playerSlice.actions;

export default playerSlice.reducer;
