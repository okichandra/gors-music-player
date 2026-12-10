import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { LyricSyncMode } from '../core/audioMath';
import { DEFAULT_PROVIDER_PRIORITY, type ProviderId } from '../core/isrcResolver';

export type PlayerStyleId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type BackgroundStyleId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const PLAYER_STYLE_NAMES: Record<PlayerStyleId, string> = {
  1: 'Studio Deck',
  2: 'Vinyl Turntable',
  3: 'Minimal Typography',
  4: 'Waveform Scope',
  5: 'Split Art & Queue',
  6: 'Compact Console',
  7: 'Editorial Liner',
  8: 'Spectrum Bars',
  9: 'Focus Mono',
};

export const BACKGROUND_STYLE_NAMES: Record<BackgroundStyleId, string> = {
  1: 'Obsidian Matte',
  2: 'Charcoal Grain',
  3: 'Album Tint Wash',
  4: 'Ambient Canvas',
  5: 'Hairline Grid',
  6: 'Deep Slate',
  7: 'Warm Tungsten',
  8: 'Pure OLED Black',
};

export interface CustomizationState {
  playerStyle: PlayerStyleId;
  backgroundStyle: BackgroundStyleId;
  dynamicColorEnabled: boolean;
  dynamicColorIntensity: number;
  lenisSmoothScroll: boolean;
  lenisLerp: number;
  animationSpeed: 'snappy' | 'balanced' | 'reduced';
  compactDensity: boolean;
  swipeSeekGesture: boolean;
  doubleTapSeekSec: number;
  providerPriority: ProviderId[];
  simulatedBlockedProviders: ProviderId[];
  youtubeStreamingEnabled: boolean;
  hideVideoPlayer: boolean;
  youtubeAudioQuality: 'bestaudio' | 'balanced' | 'datasaver';
  lyricsMovingBlur: boolean;
  lyricsSyncMode: LyricSyncMode;
}

const initialState: CustomizationState = {
  playerStyle: 1,
  backgroundStyle: 1,
  dynamicColorEnabled: true,
  dynamicColorIntensity: 0.85,
  lenisSmoothScroll: false,
  lenisLerp: 0.1,
  animationSpeed: 'balanced',
  compactDensity: false,
  swipeSeekGesture: true,
  doubleTapSeekSec: 10,
  providerPriority: ['ytmusic', ...DEFAULT_PROVIDER_PRIORITY.filter((p) => p !== 'ytmusic')],
  simulatedBlockedProviders: [],
  youtubeStreamingEnabled: true,
  hideVideoPlayer: true,
  youtubeAudioQuality: 'bestaudio',
  lyricsMovingBlur: true,
  lyricsSyncMode: 'auto',
};

const customizationSlice = createSlice({
  name: 'customization',
  initialState,
  reducers: {
    setPlayerStyle(state, action: PayloadAction<PlayerStyleId>) {
      state.playerStyle = action.payload;
    },
    setBackgroundStyle(state, action: PayloadAction<BackgroundStyleId>) {
      state.backgroundStyle = action.payload;
    },
    setDynamicColorEnabled(state, action: PayloadAction<boolean>) {
      state.dynamicColorEnabled = action.payload;
    },
    setDynamicColorIntensity(state, action: PayloadAction<number>) {
      state.dynamicColorIntensity = Math.max(0.2, Math.min(1, action.payload));
    },
    setLenisSmoothScroll(state, action: PayloadAction<boolean>) {
      state.lenisSmoothScroll = action.payload;
    },
    setLenisLerp(state, action: PayloadAction<number>) {
      state.lenisLerp = Math.max(0.05, Math.min(0.25, action.payload));
    },
    setAnimationSpeed(state, action: PayloadAction<'snappy' | 'balanced' | 'reduced'>) {
      state.animationSpeed = action.payload;
    },
    setCompactDensity(state, action: PayloadAction<boolean>) {
      state.compactDensity = action.payload;
    },
    setSwipeSeekGesture(state, action: PayloadAction<boolean>) {
      state.swipeSeekGesture = action.payload;
    },
    setDoubleTapSeekSec(state, action: PayloadAction<number>) {
      state.doubleTapSeekSec = action.payload;
    },
    setYoutubeStreamingEnabled(state, action: PayloadAction<boolean>) {
      state.youtubeStreamingEnabled = action.payload;
    },
    setHideVideoPlayer(state, action: PayloadAction<boolean>) {
      state.hideVideoPlayer = action.payload;
    },
    setYoutubeAudioQuality(
      state,
      action: PayloadAction<'bestaudio' | 'balanced' | 'datasaver'>
    ) {
      state.youtubeAudioQuality = action.payload;
    },
    setLyricsMovingBlur(state, action: PayloadAction<boolean>) {
      state.lyricsMovingBlur = action.payload;
    },
    setLyricsSyncMode(state, action: PayloadAction<LyricSyncMode>) {
      state.lyricsSyncMode = action.payload;
    },
    moveProviderUp(state, action: PayloadAction<ProviderId>) {
      const idx = state.providerPriority.indexOf(action.payload);
      if (idx > 0) {
        const copy = [...state.providerPriority];
        [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
        state.providerPriority = copy;
      }
    },
    toggleSimulatedBlockedProvider(state, action: PayloadAction<ProviderId>) {
      if (state.simulatedBlockedProviders.includes(action.payload)) {
        state.simulatedBlockedProviders = state.simulatedBlockedProviders.filter(
          (p) => p !== action.payload
        );
      } else {
        state.simulatedBlockedProviders.push(action.payload);
      }
    },
    hydrateCustomization(state, action: PayloadAction<Partial<CustomizationState>>) {
      return { ...state, ...action.payload };
    },
  },
});

export const {
  setPlayerStyle,
  setBackgroundStyle,
  setDynamicColorEnabled,
  setDynamicColorIntensity,
  setLenisSmoothScroll,
  setLenisLerp,
  setAnimationSpeed,
  setCompactDensity,
  setSwipeSeekGesture,
  setDoubleTapSeekSec,
  setYoutubeStreamingEnabled,
  setHideVideoPlayer,
  setYoutubeAudioQuality,
  setLyricsMovingBlur,
  setLyricsSyncMode,
  moveProviderUp,
  toggleSimulatedBlockedProvider,
  hydrateCustomization,
} = customizationSlice.actions;

export default customizationSlice.reducer;
