import React, { useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';
import gsap from 'gsap';
import {
  ArrowLeft,
  Check,
  Download,
  Heart,
  LayoutGrid,
  ListMusic,
  MessageSquareQuote,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { gorsAudio } from '../audio/gorsAudioEngine';
import {
  calculateR128GainDb,
  EQ_BANDS_HZ,
  EQ_PRESETS,
  formatTimecode,
} from '../core/audioMath';
import { gorsFetch } from '../lib/apiClient';
import { SongActionsMenu, type SongPlaylistSummary } from './SongActionsMenu';
import { WaveformTimeline } from './WaveformTimeline';
import {
  PLAYER_STYLE_NAMES,
  setPlayerStyle,
  type PlayerStyleId,
} from '../store/customizationSlice';
import {
  applyEqPreset,
  cycleRepeatMode,
  navigateView,
  openAlbumView,
  openArtistView,
  openYouTubeArtist,
  setCrossfadeSec,
  setEqBand,
  setLikedSongs,
  setPitchSemitones,
  setPreservePitch,
  setR128Enabled,
  setSpatialWidth,
  setSpeed,
  setStreamMode,
  setTargetLufs,
  setVolume,
  toggleMute,
  toggleShuffle,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector, type RootState } from '../store/store';

interface StandalonePlayerViewProps {
  currentTrack: TrackDTO | null;
  playlists: SongPlaylistSummary[];
  onRefreshPlaylists: () => void;
  onPlayTrack: (trackId: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleOffline: (trackId: number) => void;
}

const DeckProgressScrubber: React.FC<{
  seedKey: string;
  fallbackDurationSec: number;
  onSeek: (sec: number) => void;
}> = ({ seedKey, fallbackDurationSec, onSeek }) => (
  <WaveformTimeline
    seedKey={seedKey}
    fallbackDurationSec={fallbackDurationSec}
    onSeek={onSeek}
    variant="full"
  />
);

export const StandalonePlayerView: React.FC<StandalonePlayerViewProps> = ({
  currentTrack,
  playlists,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();

  const catalog = useAppSelector((s) => s.player.catalog);
  const queue = useAppSelector((s) => s.player.queue);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const shuffle = useAppSelector((s) => s.player.shuffle);
  const repeatMode = useAppSelector((s) => s.player.repeatMode);
  const volume = useAppSelector((s) => s.player.volume);
  const muted = useAppSelector((s) => s.player.muted);
  const likedTrackIds = useAppSelector((s) => s.player.likedTrackIds);
  const likedTracks = useAppSelector((s) => s.player.likedTracks);
  const offlineTrackIds = useAppSelector((s) => s.player.offlineTrackIds);
  const eqBandsDb = useAppSelector((s) => s.player.eqBandsDb);
  const eqPreset = useAppSelector((s) => s.player.eqPreset);
  const r128Enabled = useAppSelector((s) => s.player.r128Enabled);
  const targetLufs = useAppSelector((s) => s.player.targetLufs);
  const speed = useAppSelector((s) => s.player.speed);
  const preservePitch = useAppSelector((s) => s.player.preservePitch);
  const pitchSemitones = useAppSelector((s) => s.player.pitchSemitones);
  const streamMode = useAppSelector((s) => s.player.streamMode);
  const crossfadeSec = useAppSelector((s) => s.player.crossfadeSec);
  const spatialWidth = useAppSelector((s) => s.player.spatialWidth);
  const durationSec = useAppSelector((s) => s.player.durationSec);

  const playerStyle = useAppSelector((s) => s.customization.playerStyle);
  const animationSpeed = useAppSelector((s) => s.customization.animationSpeed);
  const swipeSeekGesture = useAppSelector((s) => s.customization.swipeSeekGesture);
  const doubleTapSeekSec = useAppSelector((s) => s.customization.doubleTapSeekSec);

  const [showDspPanel, setShowDspPanel] = useState(false);
  const [showQueuePanel, setShowQueuePanel] = useState(false);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [spectrum, setSpectrum] = useState<number[]>(() => new Array(32).fill(0.12));
  const [gestureHint, setGestureHint] = useState<string | null>(null);

  const deckRef = useRef<HTMLDivElement | null>(null);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  useEffect(() => {
    if (!deckRef.current || animationSpeed === 'reduced') return;
    const duration = animationSpeed === 'snappy' ? 0.18 : 0.32;
    gsap.fromTo(
      deckRef.current,
      { opacity: 0.72, y: 8 },
      { opacity: 1, y: 0, duration, ease: 'power3.out' }
    );
  }, [playerStyle, showQueuePanel, animationSpeed]);

  useEffect(() => {
    if (!isPlaying) return;
    if (playerStyle !== 4 && playerStyle !== 8) return;
    const id = window.setInterval(() => {
      setSpectrum(gorsAudio.getSpectrumLevels(32));
    }, 90);
    return () => window.clearInterval(id);
  }, [isPlaying, playerStyle]);

  useEffect(() => {
    if (!showLayoutMenu) return;
    const close = (e: MouseEvent) => {
      if (layoutMenuRef.current && !layoutMenuRef.current.contains(e.target as Node)) {
        setShowLayoutMenu(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [showLayoutMenu]);

  if (!currentTrack) {
    return (
      <div className="mx-auto max-w-3xl py-20 text-center space-y-4">
        <Music2 className="mx-auto h-8 w-8 text-white/45" aria-hidden="true" />
        <p className="text-sm text-white/65">Pick any song to open the full player.</p>
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="rounded-full bg-white/95 px-6 py-2.5 text-xs font-semibold text-[#080A0F] hover:bg-white transition-colors"
        >
          Browse Music
        </button>
      </div>
    );
  }

  const effectiveDur = durationSec || currentTrack.durationSec;
  const r128Info = calculateR128GainDb(
    currentTrack.lufsIntegrated,
    targetLufs,
    currentTrack.truePeakDb
  );
  const isOffline = offlineTrackIds.includes(currentTrack.id);
  const isLiked =
    likedTrackIds.includes(currentTrack.id) ||
    (Boolean(currentTrack.youtubeVideoId) &&
      likedTracks.some((t) => t.youtubeVideoId === currentTrack.youtubeVideoId));

  const primaryFormat =
    currentTrack.sourceProviders?.[0]?.format || 'OPUS';
  const codecBadgeLabel =
    primaryFormat === 'OPUS' ? 'OPUS' : primaryFormat === 'HLS_AAC' ? 'AAC' : primaryFormat;

  const handleToggleFavorite = async () => {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      const existingLiked = likedTracks.find(
        (t) =>
          t.id === currentTrack.id ||
          (currentTrack.youtubeVideoId && t.youtubeVideoId === currentTrack.youtubeVideoId)
      );
      if (isLiked && existingLiked) {
        const res = await gorsFetch<{ trackIds: number[]; tracks: TrackDTO[] }>(
          `/api/liked-songs/${existingLiked.id}`,
          { method: 'DELETE' }
        );
        dispatch(setLikedSongs(res));
      } else {
        let persistedId = currentTrack.id;
        if (currentTrack.youtubeVideoId) {
          const saved = await gorsFetch<{ trackId: number }>('/api/youtube/track', {
            method: 'POST',
            body: JSON.stringify({
              videoId: currentTrack.youtubeVideoId,
              title: currentTrack.title,
              artistName: currentTrack.artist.name,
              channelTitle: currentTrack.youtubeChannelTitle || currentTrack.album.title,
              thumbnailUrl: currentTrack.album.coverUrl,
              durationSec: currentTrack.durationSec,
            }),
          });
          persistedId = saved.trackId;
        }
        const res = await gorsFetch<{ trackIds: number[]; tracks: TrackDTO[] }>(
          '/api/liked-songs',
          {
            method: 'POST',
            body: JSON.stringify({ trackId: persistedId }),
          }
        );
        dispatch(setLikedSongs(res));
      }
    } catch {
      // Ignore transient network failure
    } finally {
      setLikeBusy(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    touchStartX.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const curTime = store.getState().player.currentTimeSec;
    if (swipeSeekGesture && touchStartX.current !== null) {
      const deltaX = e.clientX - touchStartX.current;
      if (Math.abs(deltaX) > 48) {
        const deltaSec = deltaX > 0 ? doubleTapSeekSec : -doubleTapSeekSec;
        const nextPos = Math.max(0, Math.min(effectiveDur, curTime + deltaSec));
        onSeek(nextPos);
        setGestureHint(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
        window.setTimeout(() => setGestureHint(null), 900);
        touchStartX.current = null;
        return;
      }
    }
    touchStartX.current = null;

    const rect = e.currentTarget.getBoundingClientRect();
    const side: 'left' | 'right' = e.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();
    if (
      lastTapRef.current &&
      lastTapRef.current.side === side &&
      now - lastTapRef.current.time < 300
    ) {
      const deltaSec = side === 'right' ? doubleTapSeekSec : -doubleTapSeekSec;
      const nextPos = Math.max(0, Math.min(effectiveDur, curTime + deltaSec));
      onSeek(nextPos);
      setGestureHint(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
      window.setTimeout(() => setGestureHint(null), 900);
      lastTapRef.current = null;
    } else {
      lastTapRef.current = { time: now, side };
    }
  };

  const handleOpenArtist = () => {
    if (currentTrack.youtubeVideoId) {
      dispatch(
        openYouTubeArtist({
          id: currentTrack.artist.slug || currentTrack.artist.name,
          channelId: '',
          name: currentTrack.artist.name,
          imageUrl: currentTrack.album.coverUrl,
        })
      );
    } else {
      dispatch(openArtistView(currentTrack.artist.slug));
    }
  };

  const renderTrackMetaRow = (centered = false) => (
    <div
      className={`flex items-center justify-between gap-4 ${
        centered ? 'flex-col text-center' : 'text-left'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <h1 className="truncate font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          {currentTrack.title}
        </h1>
        <p className="truncate text-sm text-white/75">
          <button
            type="button"
            onClick={handleOpenArtist}
            className="hover:text-white transition-colors"
          >
            {currentTrack.artist.name}
          </button>
          {currentTrack.album.title &&
            !currentTrack.album.title.toLowerCase().includes('youtube') &&
            !currentTrack.album.title.toLowerCase().includes('- topic') &&
            currentTrack.album.title.toLowerCase() !== currentTrack.artist.name.toLowerCase() && (
              <>
                <span aria-hidden="true"> · </span>
                <button
                  type="button"
                  onClick={() => dispatch(openAlbumView(currentTrack.album.slug))}
                  className="hover:text-white transition-colors"
                >
                  {currentTrack.album.title}
                </button>
              </>
            )}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={likeBusy}
          onClick={() => void handleToggleFavorite()}
          aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
          aria-pressed={isLiked}
          className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition-transform hover:scale-105 disabled:opacity-50"
        >
          <Heart
            className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`}
            style={isLiked ? { color: 'var(--gors-accent, #7C9CF5)' } : undefined}
            aria-hidden="true"
          />
        </button>

        <div className="glass-pill rounded-full h-10 w-10 inline-flex items-center justify-center">
          <SongActionsMenu
            track={currentTrack}
            playlists={playlists}
            onRefreshPlaylists={onRefreshPlaylists}
          />
        </div>
      </div>
    </div>
  );

  const renderTransport = (compact = false) => (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      <div className="space-y-1.5">
        <DeckProgressScrubber
          seedKey={currentTrack.youtubeVideoId || currentTrack.isrc || currentTrack.title}
          fallbackDurationSec={currentTrack.durationSec}
          onSeek={onSeek}
        />
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-mono-tabular uppercase tracking-wider text-white/75">
            {codecBadgeLabel}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-center gap-5 sm:gap-7">
        <button
          type="button"
          onClick={() => dispatch(toggleShuffle())}
          aria-label="Shuffle"
          aria-pressed={shuffle}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10"
          style={{
            color: shuffle ? 'var(--gors-accent, #7C9CF5)' : 'rgba(255,255,255,0.65)',
          }}
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
        >
          <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="inline-flex h-16 w-16 items-center justify-center rounded-full shadow-xl transition-transform hover:scale-105 active:scale-95"
          style={{
            backgroundColor: 'var(--gors-accent, #F5F7FA)',
            color: 'var(--gors-accent-fg, #080A0F)',
          }}
        >
          {isPlaying ? (
            <Pause className="h-7 w-7 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-7 w-7 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Next"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
        >
          <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(cycleRepeatMode())}
          aria-label={`Repeat ${repeatMode}`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10"
          style={{
            color:
              repeatMode !== 'off'
                ? 'var(--gors-accent, #7C9CF5)'
                : 'rgba(255,255,255,0.65)',
          }}
        >
          {repeatMode === 'one' ? (
            <Repeat1 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Repeat className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Sleek Volume Slider */}
      <div className="mx-auto flex max-w-md items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => dispatch(toggleMute())}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/65 hover:text-white transition-colors"
        >
          {muted || volume === 0 ? (
            <VolumeX className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.02}
          value={muted ? 0 : volume}
          onChange={(e) => dispatch(setVolume(Number(e.target.value)))}
          className="gors-slider flex-1"
        />
      </div>

      {/* Bottom Dock Actions (Lyrics, Offline/DSP, Queue) */}
      <div className="flex items-center justify-center gap-6 pt-1">
        <button
          type="button"
          onClick={() => dispatch(navigateView('lyrics'))}
          aria-label="Open Lyrics"
          title="Lyrics"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white transition-colors"
        >
          <MessageSquareQuote className="h-5 w-5" aria-hidden="true" />
        </button>

        {!currentTrack.youtubeVideoId && (
          <button
            type="button"
            onClick={() => onToggleOffline(currentTrack.id)}
            aria-label={isOffline ? 'Saved offline' : 'Save offline'}
            title={isOffline ? 'Saved offline' : 'Save offline'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
              isOffline
                ? 'bg-white/20 text-white'
                : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isOffline ? (
              <Check className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Download className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowQueuePanel((v) => !v)}
          aria-label={showQueuePanel ? 'Hide Queue' : 'Show Queue'}
          aria-pressed={showQueuePanel}
          title="Queue"
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
            showQueuePanel
              ? 'bg-white/25 text-white'
              : 'text-white/75 hover:bg-white/10 hover:text-white'
          }`}
        >
          <ListMusic className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const queueTracks = queue
    .map((id) => catalog.find((t) => t.id === id))
    .filter((t): t is TrackDTO => Boolean(t));

  return (
    <div className="mx-auto max-w-5xl rounded-3xl p-2 sm:p-4 space-y-5">
      {/* Minimal Glass Top Bar (Zero Style Dropdown Clutter) */}
      <div className="flex items-center justify-between gap-3 px-1">
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          aria-label="Back to Discover"
          className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-white/85 hover:bg-white/20 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          {/* Sleek Popover Menu for Deck Layout variants (replaces <select> dropdown) */}
          <div ref={layoutMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowLayoutMenu((v) => !v)}
              aria-label="Deck layout"
              aria-expanded={showLayoutMenu}
              title="Deck layout"
              className={`glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                showLayoutMenu ? 'bg-white/25 text-white' : 'text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            </button>

            {showLayoutMenu && (
              <div
                role="menu"
                aria-label="Player deck layout options"
                className="absolute right-0 top-12 z-40 w-52 rounded-2xl border border-white/15 bg-[#121620]/90 backdrop-blur-xl p-1.5 shadow-2xl space-y-0.5"
              >
                {(Object.keys(PLAYER_STYLE_NAMES) as unknown as PlayerStyleId[]).map((id) => {
                  const active = Number(id) === playerStyle;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        dispatch(setPlayerStyle(Number(id) as PlayerStyleId));
                        setShowQueuePanel(false);
                        setShowLayoutMenu(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-white/15 font-semibold text-white'
                          : 'text-white/75 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span>{PLAYER_STYLE_NAMES[id]}</span>
                      {active && (
                        <Check
                          className="h-3.5 w-3.5"
                          style={{ color: 'var(--gors-accent, #7C9CF5)' }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDspPanel((v) => !v)}
            aria-label="Equalizer"
            aria-expanded={showDspPanel}
            title="Equalizer"
            className={`glass-pill inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-medium transition-colors ${
              showDspPanel ? 'bg-white/25 text-white' : 'text-white/85 hover:bg-white/15'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Equalizer</span>
          </button>
        </div>
      </div>

      {gestureHint && (
        <p className="px-2 text-xs font-mono-tabular text-white/80">
          Seek {gestureHint}
        </p>
      )}

      {/* Main Player Deck or Translucent Queue Drawer Mode */}
      <div
        ref={deckRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        data-testid="standalone-player-deck"
        data-player-style={playerStyle}
        className="px-1 py-2 sm:px-6 sm:py-4"
      >
        {showQueuePanel ? (
          <div data-testid="player-queue-drawer" className="mx-auto max-w-2xl space-y-5">
            {/* Compact Now Playing Header + Quick Pills */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl shadow-lg bg-white/10">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className={`h-full w-full object-cover ${
                      currentTrack.album.coverUrl.includes('ytimg.com') ? 'scale-[1.38]' : ''
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-semibold text-white">
                    {currentTrack.title}
                  </p>
                  <p className="truncate text-xs text-white/70">
                    {currentTrack.artist.name}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleToggleFavorite()}
                  aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                  className="glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-white"
                >
                  <Heart
                    className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`}
                    style={isLiked ? { color: 'var(--gors-accent, #7C9CF5)' } : undefined}
                    aria-hidden="true"
                  />
                </button>
                <div className="glass-pill rounded-full h-9 w-9 inline-flex items-center justify-center">
                  <SongActionsMenu
                    track={currentTrack}
                    playlists={playlists}
                    onRefreshPlaylists={onRefreshPlaylists}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => dispatch(toggleShuffle())}
                aria-pressed={shuffle}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-2xl border text-xs font-medium transition-colors ${
                  shuffle
                    ? 'border-white/30 bg-white/20 text-white'
                    : 'border-white/12 bg-white/[0.08] text-white/75 hover:bg-white/15'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => dispatch(cycleRepeatMode())}
                aria-pressed={repeatMode !== 'off'}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-2xl border text-xs font-medium transition-colors ${
                  repeatMode !== 'off'
                    ? 'border-white/30 bg-white/20 text-white'
                    : 'border-white/12 bg-white/[0.08] text-white/75 hover:bg-white/15'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="capitalize">
                  {repeatMode === 'off' ? 'Repeat' : repeatMode}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowDspPanel((v) => !v)}
                aria-pressed={showDspPanel}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-2xl border text-xs font-medium transition-colors ${
                  showDspPanel
                    ? 'border-white/30 bg-white/20 text-white'
                    : 'border-white/12 bg-white/[0.08] text-white/75 hover:bg-white/15'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sound</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-base font-semibold text-white">
                  Queue
                </h2>
                <span className="text-xs text-white/60">
                  {queueTracks.length} tracks
                </span>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {queueTracks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-white/60">
                    Queue is empty. Add songs from Discover or Search.
                  </p>
                ) : (
                  queueTracks.map((t) => {
                    const active = t.id === currentTrack.id;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 backdrop-blur-md transition-colors ${
                          active
                            ? 'border-white/30 bg-white/18'
                            : 'border-white/10 bg-white/[0.08] hover:bg-white/[0.14]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPlayTrack(t.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/10">
                            {t.album.coverUrl ? (
                              <img
                                src={t.album.coverUrl}
                                alt={t.title}
                                referrerPolicy="no-referrer"
                                className={`h-full w-full object-cover ${
                                  t.album.coverUrl.includes('ytimg.com') ? 'scale-[1.38]' : ''
                                }`}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-white/50">
                                <Music2 className="h-4 w-4" aria-hidden="true" />
                              </div>
                            )}
                            {active && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                                <Play className="h-4 w-4 fill-current text-white ml-0.5" aria-hidden="true" />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-sm font-semibold"
                              style={{
                                color: active ? 'var(--gors-accent, #7C9CF5)' : '#FFFFFF',
                              }}
                            >
                              {t.title}
                            </p>
                            <p className="truncate text-xs text-white/70">
                              {t.artist.name} · {formatTimecode(t.durationSec)}
                            </p>
                          </div>
                        </button>
                        <SongActionsMenu
                          track={t}
                          playlists={playlists}
                          onRefreshPlaylists={onRefreshPlaylists}
                        />
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {renderTransport(true)}
          </div>
        ) : (
          <>
            {playerStyle === 1 && (
              <div className="grid grid-cols-1 gap-8 md:grid-cols-12 items-center">
                <div className="md:col-span-5">
                  <div className="aspect-square w-full max-w-[340px] mx-auto overflow-hidden rounded-3xl shadow-[0_24px_60px_rgba(0,0,0,0.55)] bg-white/[0.06]">
                    <img
                      src={currentTrack.album.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover ${
                        currentTrack.album.coverUrl.includes('ytimg.com') ? 'scale-[1.42]' : ''
                      }`}
                    />
                  </div>
                </div>
                <div className="md:col-span-7 space-y-6">
                  {renderTrackMetaRow(false)}
                  {renderTransport(false)}
                </div>
              </div>
            )}

            {playerStyle === 2 && (
              <div className="flex flex-col items-center gap-8 py-2">
                <div
                  className={`relative h-64 w-64 sm:h-72 sm:w-72 rounded-full border border-white/25 p-3 shadow-2xl ${
                    isPlaying ? 'animate-[spin_14s_linear_infinite]' : ''
                  }`}
                >
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full rounded-full object-cover"
                  />
                  <div className="absolute inset-0 m-auto h-7 w-7 rounded-full border-2 border-white/50 bg-[#080A0F]/90" />
                </div>
                <div className="w-full max-w-lg space-y-6">
                  {renderTrackMetaRow(true)}
                  {renderTransport(false)}
                </div>
              </div>
            )}

            {playerStyle === 3 && (
              <div className="mx-auto max-w-2xl space-y-8 py-6 text-center">
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white">
                  {currentTrack.title}
                </h1>
                <p className="text-base text-white/75">{currentTrack.artist.name}</p>
                {renderTransport(false)}
              </div>
            )}

            {playerStyle === 4 && (
              <div className="space-y-6">
                <div className="flex items-center gap-4">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-2xl object-cover shadow-lg"
                  />
                  <div className="flex-1 min-w-0">{renderTrackMetaRow(false)}</div>
                </div>
                <div className="flex h-36 items-center justify-between gap-1.5 rounded-2xl border border-white/15 bg-black/20 backdrop-blur-md px-4 py-3">
                  {spectrum.map((lvl, idx) => (
                    <div
                      key={idx}
                      className="flex-1 rounded-full transition-all duration-75"
                      style={{
                        height: `${Math.max(10, Math.round(lvl * 100))}%`,
                        backgroundColor:
                          idx % 2 === 0 ? 'var(--gors-accent)' : 'rgba(255,255,255,0.45)',
                      }}
                    />
                  ))}
                </div>
                {renderTransport(false)}
              </div>
            )}

            {playerStyle === 5 && (
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <div className="lg:col-span-6 space-y-5">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="aspect-square w-full max-w-sm rounded-3xl object-cover shadow-2xl"
                  />
                  {renderTrackMetaRow(false)}
                  {renderTransport(true)}
                </div>
                <div className="lg:col-span-6 border-t lg:border-t-0 lg:border-l border-white/15 pt-5 lg:pt-0 lg:pl-7">
                  <h2 className="font-display text-sm font-semibold text-white">Up Next</h2>
                  <div className="mt-3 max-h-80 overflow-y-auto space-y-1.5">
                    {queueTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onPlayTrack(t.id)}
                        className="flex w-full items-center justify-between py-2.5 px-3 text-left hover:bg-white/[0.1] rounded-xl transition-colors"
                      >
                        <div className="min-w-0">
                          <p
                            className="truncate text-sm font-medium"
                            style={
                              t.id === currentTrack.id
                                ? { color: 'var(--gors-accent)' }
                                : { color: '#FFFFFF' }
                            }
                          >
                            {t.title}
                          </p>
                          <p className="truncate text-xs text-white/65">{t.artist.name}</p>
                        </div>
                        <span className="text-xs font-mono-tabular text-white/60 ml-3">
                          {formatTimecode(t.durationSec)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {playerStyle === 6 && (
              <div className="mx-auto max-w-2xl space-y-6">
                <div className="flex items-center gap-4">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-2xl object-cover shadow-lg"
                  />
                  <div className="flex-1 min-w-0">{renderTrackMetaRow(false)}</div>
                </div>
                {renderTransport(true)}
              </div>
            )}

            {playerStyle === 7 && (
              <div className="grid grid-cols-1 gap-8 md:grid-cols-12 items-center">
                <div className="md:col-span-5">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="aspect-square w-full rounded-3xl object-cover shadow-2xl"
                  />
                </div>
                <div className="md:col-span-7 space-y-5">
                  {renderTrackMetaRow(false)}
                  {currentTrack.artist.bio && (
                    <p className="text-sm leading-relaxed text-white/75">
                      {currentTrack.artist.bio}
                    </p>
                  )}
                  {renderTransport(false)}
                </div>
              </div>
            )}

            {playerStyle === 8 && (
              <div className="space-y-6">
                <div className="flex flex-col items-center text-center gap-4">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="h-28 w-28 rounded-3xl object-cover shadow-2xl"
                  />
                  <div className="w-full max-w-md">{renderTrackMetaRow(true)}</div>
                </div>
                <div className="flex h-32 items-end justify-between gap-1.5 rounded-2xl border border-white/15 bg-black/20 backdrop-blur-md p-4">
                  {spectrum.map((lvl, idx) => (
                    <div
                      key={idx}
                      className="flex-1 rounded-t-full transition-all duration-75"
                      style={{
                        height: `${Math.max(10, Math.round(lvl * 100))}%`,
                        backgroundColor: 'var(--gors-accent)',
                        opacity: 0.45 + lvl * 0.55,
                      }}
                    />
                  ))}
                </div>
                {renderTransport(false)}
              </div>
            )}

            {playerStyle === 9 && (
              <div className="mx-auto max-w-xl space-y-7 py-6">
                {renderTrackMetaRow(false)}
                {renderTransport(false)}
              </div>
            )}
          </>
        )}
      </div>

      {/* Audio DSP & 10-Band Equalizer Panel */}
      {showDspPanel && (
        <section
          aria-label="Audio Equalizer"
          className="rounded-3xl border border-white/15 bg-black/35 backdrop-blur-xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <h2 className="font-display text-base font-semibold text-white">
              Equalizer & Sound
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {Object.keys(EQ_PRESETS).map((presetName) => (
                <button
                  key={presetName}
                  type="button"
                  onClick={() =>
                    dispatch(
                      applyEqPreset({ name: presetName, bands: EQ_PRESETS[presetName] })
                    )
                  }
                  className={`rounded-full border px-3.5 py-1 text-xs font-medium transition-colors ${
                    eqPreset === presetName
                      ? 'border-white/35 bg-white/20 text-white'
                      : 'border-white/15 bg-white/[0.04] text-white/65 hover:text-white'
                  }`}
                >
                  {presetName}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-3">
            {EQ_BANDS_HZ.map((freq, idx) => (
              <div key={freq} className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-mono-tabular text-white/65">
                  {eqBandsDb[idx] >= 0 ? '+' : ''}
                  {eqBandsDb[idx].toFixed(1)}
                </span>
                <input
                  type="range"
                  aria-label={`${freq} Hz gain`}
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eqBandsDb[idx]}
                  onChange={(e) =>
                    dispatch(setEqBand({ index: idx, db: Number(e.target.value) }))
                  }
                  className="gors-slider w-full"
                />
                <span className="text-[11px] font-mono-tabular text-white/55">
                  {freq >= 1000 ? `${freq / 1000}k` : freq}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/10 pt-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="r128-toggle" className="font-medium text-white">
                  Loudness Normalization
                </label>
                <input
                  id="r128-toggle"
                  type="checkbox"
                  checked={r128Enabled}
                  onChange={(e) => dispatch(setR128Enabled(e.target.checked))}
                />
              </div>
              <input
                type="range"
                aria-label="Target loudness"
                min={-23}
                max={-9}
                step={0.5}
                value={targetLufs}
                onChange={(e) => dispatch(setTargetLufs(Number(e.target.value)))}
                className="gors-slider w-full"
              />
              <p className="text-xs font-mono-tabular text-white/55">
                {targetLufs.toFixed(1)} LUFS ({r128Info.gainDb >= 0 ? '+' : ''}
                {r128Info.gainDb} dB)
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Speed</span>
                <span className="font-mono-tabular text-white/65">
                  {speed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                aria-label="Playback speed"
                min={0.5}
                max={2.0}
                step={0.05}
                value={speed}
                onChange={(e) => dispatch(setSpeed(Number(e.target.value)))}
                className="gors-slider w-full"
              />
              <label className="flex items-center gap-2 text-xs text-white/65">
                <input
                  type="checkbox"
                  checked={preservePitch}
                  onChange={(e) => dispatch(setPreservePitch(e.target.checked))}
                />
                Preserve pitch
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Pitch</span>
                <span className="font-mono-tabular text-white/65">
                  {pitchSemitones > 0 ? '+' : ''}
                  {pitchSemitones} st
                </span>
              </div>
              <input
                type="range"
                aria-label="Pitch shift"
                min={-12}
                max={12}
                step={1}
                value={pitchSemitones}
                onChange={(e) => dispatch(setPitchSemitones(Number(e.target.value)))}
                className="gors-slider w-full"
              />
              <div className="flex items-center justify-between text-xs text-white/65">
                <span>Stream</span>
                <select
                  aria-label="Stream protocol"
                  value={streamMode}
                  onChange={(e) =>
                    dispatch(setStreamMode(e.target.value as 'hls' | 'direct'))
                  }
                  className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs text-white"
                >
                  <option value="hls" className="bg-[#121620]">
                    HLS
                  </option>
                  <option value="direct" className="bg-[#121620]">
                    Direct
                  </option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Crossfade</span>
                <span className="font-mono-tabular text-white/65">{crossfadeSec}s</span>
              </div>
              <input
                type="range"
                aria-label="Crossfade"
                min={0}
                max={12}
                step={1}
                value={crossfadeSec}
                onChange={(e) => dispatch(setCrossfadeSec(Number(e.target.value)))}
                className="gors-slider w-full"
              />
              <div className="flex items-center justify-between gap-2 text-xs text-white/65">
                <span>Spatial</span>
                <input
                  type="range"
                  aria-label="Spatial balance"
                  min={0}
                  max={1}
                  step={0.05}
                  value={spatialWidth}
                  onChange={(e) => dispatch(setSpatialWidth(Number(e.target.value)))}
                  className="gors-slider w-24"
                />
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
