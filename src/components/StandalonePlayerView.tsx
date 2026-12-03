import React, { useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';
import gsap from 'gsap';
import {
  ArrowLeft,
  Check,
  Download,
  FileText,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { gorsAudio } from '../audio/gorsAudioEngine';
import {
  calculateR128GainDb,
  EQ_BANDS_HZ,
  EQ_PRESETS,
  formatTimecode,
} from '../core/audioMath';
import {
  BACKGROUND_STYLE_NAMES,
  PLAYER_STYLE_NAMES,
  setBackgroundStyle,
  setPlayerStyle,
  type BackgroundStyleId,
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
  setPitchSemitones,
  setPreservePitch,
  setR128Enabled,
  setSpatialWidth,
  setSpeed,
  setStreamMode,
  setTargetLufs,
  toggleShuffle,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector, type RootState } from '../store/store';

interface StandalonePlayerViewProps {
  currentTrack: TrackDTO | null;
  onPlayTrack: (trackId: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleOffline: (trackId: number) => void;
}

// Isolated time-tick subscriber so 300ms playback ticks never re-render the full player deck
const DeckProgressScrubber: React.FC<{
  fallbackDurationSec: number;
  onSeek: (sec: number) => void;
}> = ({ fallbackDurationSec, onSeek }) => {
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const durationSec = useAppSelector((s) => s.player.durationSec);
  const effectiveDur = durationSec || fallbackDurationSec;

  return (
    <div className="flex items-center gap-3">
      <span className="w-10 text-right text-xs font-mono-tabular text-white/55">
        {formatTimecode(currentTimeSec)}
      </span>
      <input
        type="range"
        aria-label="Seek position"
        min={0}
        max={effectiveDur}
        step={0.25}
        value={Math.min(currentTimeSec, effectiveDur)}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="gors-slider w-full"
      />
      <span className="w-10 text-xs font-mono-tabular text-white/55">
        {formatTimecode(effectiveDur)}
      </span>
    </div>
  );
};

export const StandalonePlayerView: React.FC<StandalonePlayerViewProps> = ({
  currentTrack,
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
  const backgroundStyle = useAppSelector((s) => s.customization.backgroundStyle);
  const animationSpeed = useAppSelector((s) => s.customization.animationSpeed);
  const swipeSeekGesture = useAppSelector((s) => s.customization.swipeSeekGesture);
  const doubleTapSeekSec = useAppSelector((s) => s.customization.doubleTapSeekSec);

  const [showDspPanel, setShowDspPanel] = useState(false);
  const [spectrum, setSpectrum] = useState<number[]>(() => new Array(32).fill(0.12));
  const [gestureHint, setGestureHint] = useState<string | null>(null);

  const deckRef = useRef<HTMLDivElement | null>(null);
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
  }, [playerStyle, animationSpeed]);

  useEffect(() => {
    if (!isPlaying) return;
    if (playerStyle !== 4 && playerStyle !== 8) return;
    const id = window.setInterval(() => {
      setSpectrum(gorsAudio.getSpectrumLevels(32));
    }, 90);
    return () => window.clearInterval(id);
  }, [isPlaying, playerStyle]);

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

  // 8 Atmospheric Backgrounds
  const getBackgroundStyleObject = (): React.CSSProperties => {
    const accent = currentTrack.album.dominantColor || '#4C6EF5';
    const secondary = currentTrack.album.secondaryColor || '#1C2E4A';
    switch (backgroundStyle) {
      case 1:
        return {};
      case 2:
        return {
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        };
      case 3:
        return {
          backgroundColor: `${secondary}26`,
        };
      case 4:
        return {
          backgroundImage: `radial-gradient(circle at 25% 20%, ${accent}2e 0%, transparent 60%)`,
        };
      case 5:
        return {
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '42px 42px',
        };
      case 6:
        return {
          backgroundImage: 'radial-gradient(circle at 80% 15%, rgba(96, 165, 250, 0.16), transparent 55%)',
        };
      case 7:
        return {
          backgroundImage: 'radial-gradient(circle at 20% 80%, rgba(245, 158, 11, 0.14), transparent 55%)',
        };
      case 8:
        return { backgroundColor: 'rgba(0, 0, 0, 0.45)' };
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

  const renderTransport = (compact = false) => (
    <div className={compact ? 'space-y-3' : 'space-y-5'}>
      <DeckProgressScrubber
        fallbackDurationSec={currentTrack.durationSec}
        onSeek={onSeek}
      />

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => dispatch(toggleShuffle())}
          aria-label="Shuffle"
          className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
            shuffle ? 'bg-white/20 text-white' : 'text-white/60 hover:text-white'
          }`}
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
        >
          <SkipBack className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-white/95 text-[#080A0F] transition-colors hover:bg-white"
        >
          {isPlaying ? (
            <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Next"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
        >
          <SkipForward className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(cycleRepeatMode())}
          aria-label={`Repeat ${repeatMode}`}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
            repeatMode !== 'off'
              ? 'bg-white/20 text-white'
              : 'text-white/60 hover:text-white'
          }`}
        >
          {repeatMode === 'one' ? (
            <Repeat1 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Repeat className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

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

  const renderTrackMeta = (centered = false) => (
    <div className={centered ? 'text-center space-y-1.5' : 'text-left space-y-1.5'}>
      <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
        {currentTrack.title}
      </h1>
      <p className="text-sm text-white/65">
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
  );

  const queueTracks = queue
    .map((id) => catalog.find((t) => t.id === id))
    .filter((t): t is TrackDTO => Boolean(t));

  return (
    <div
      className="mx-auto max-w-6xl rounded-3xl transition-colors duration-500 p-2 sm:p-4 space-y-6"
      style={getBackgroundStyleObject()}
    >
      {/* Clean Pill Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => dispatch(navigateView('discover'))}
            aria-label="Back to Discover"
            className="glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <select
            aria-label="Player Style"
            value={playerStyle}
            onChange={(e) => dispatch(setPlayerStyle(Number(e.target.value) as PlayerStyleId))}
            className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white focus:outline-none cursor-pointer"
          >
            {(Object.keys(PLAYER_STYLE_NAMES) as unknown as PlayerStyleId[]).map((id) => (
              <option key={id} value={id} className="bg-[#121620] text-white">
                {PLAYER_STYLE_NAMES[id]}
              </option>
            ))}
          </select>

          <select
            aria-label="Background Style"
            value={backgroundStyle}
            onChange={(e) =>
              dispatch(setBackgroundStyle(Number(e.target.value) as BackgroundStyleId))
            }
            className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white focus:outline-none cursor-pointer"
          >
            {(Object.keys(BACKGROUND_STYLE_NAMES) as unknown as BackgroundStyleId[]).map(
              (id) => (
                <option key={id} value={id} className="bg-[#121620] text-white">
                  {BACKGROUND_STYLE_NAMES[id]}
                </option>
              )
            )}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => dispatch(navigateView('lyrics'))}
            aria-label="Open Lyrics"
            title="Lyrics"
            className="glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white transition-colors"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
          </button>

          {!currentTrack.youtubeVideoId && (
            <button
              type="button"
              onClick={() => onToggleOffline(currentTrack.id)}
              aria-label={isOffline ? 'Saved offline' : 'Save offline'}
              title={isOffline ? 'Saved offline' : 'Save offline'}
              className={`glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                isOffline ? 'bg-white/25 text-white' : 'text-white/80 hover:text-white'
              }`}
            >
              {isOffline ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDspPanel((v) => !v)}
            aria-expanded={showDspPanel}
            className={`glass-pill inline-flex h-9 items-center gap-2 rounded-full px-4 text-xs font-medium transition-colors ${
              showDspPanel ? 'bg-white/25 text-white' : 'text-white/85 hover:bg-white/15'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Equalizer</span>
          </button>
        </div>
      </div>

      {gestureHint && (
        <p className="px-2 text-xs font-mono-tabular text-white/80">
          Seek {gestureHint}
        </p>
      )}

      {/* Main Borderless Player Deck (9 Styles) */}
      <div
        ref={deckRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        data-testid="standalone-player-deck"
        data-player-style={playerStyle}
        data-background-style={backgroundStyle}
        className="p-4 sm:p-8"
      >
        {playerStyle === 1 && (
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12 items-center">
            <div className="md:col-span-5">
              <img
                src={currentTrack.album.coverUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="aspect-square w-full max-w-sm mx-auto rounded-3xl object-cover shadow-2xl"
              />
            </div>
            <div className="md:col-span-7 space-y-6">
              {renderTrackMeta(false)}
              {renderTransport(false)}
            </div>
          </div>
        )}

        {playerStyle === 2 && (
          <div className="flex flex-col items-center gap-8 py-4">
            <div
              className={`relative h-64 w-64 sm:h-72 sm:w-72 rounded-full border border-white/20 p-3 ${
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
              {renderTrackMeta(true)}
              {renderTransport(false)}
            </div>
          </div>
        )}

        {playerStyle === 3 && (
          <div className="mx-auto max-w-2xl space-y-8 py-8 text-center">
            <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-white">
              {currentTrack.title}
            </h1>
            <p className="text-base text-white/70">{currentTrack.artist.name}</p>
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
                className="h-16 w-16 rounded-2xl object-cover"
              />
              {renderTrackMeta(false)}
            </div>
            <div className="flex h-36 items-center justify-between gap-1.5 rounded-2xl border border-white/10 px-4 py-3">
              {spectrum.map((lvl, idx) => (
                <div
                  key={idx}
                  className="flex-1 rounded-full transition-all duration-75"
                  style={{
                    height: `${Math.max(10, Math.round(lvl * 100))}%`,
                    backgroundColor:
                      idx % 2 === 0 ? 'var(--gors-accent)' : 'rgba(255,255,255,0.4)',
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
              {renderTrackMeta(false)}
              {renderTransport(true)}
            </div>
            <div className="lg:col-span-6 border-t lg:border-t-0 lg:border-l border-white/10 pt-5 lg:pt-0 lg:pl-7">
              <h2 className="font-display text-sm font-semibold text-white">Up Next</h2>
              <div className="mt-3 max-h-80 overflow-y-auto space-y-1">
                {queueTracks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onPlayTrack(t.id)}
                    className="flex w-full items-center justify-between py-2.5 px-2.5 text-left hover:bg-white/[0.06] rounded-xl transition-colors"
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
                      <p className="truncate text-xs text-white/55">{t.artist.name}</p>
                    </div>
                    <span className="text-xs font-mono-tabular text-white/50 ml-3">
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
                className="h-16 w-16 rounded-2xl object-cover"
              />
              {renderTrackMeta(false)}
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
              {renderTrackMeta(false)}
              {currentTrack.artist.bio && (
                <p className="text-sm leading-relaxed text-white/65">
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
                className="h-28 w-28 rounded-3xl object-cover shadow-xl"
              />
              {renderTrackMeta(true)}
            </div>
            <div className="flex h-32 items-end justify-between gap-1.5 rounded-2xl border border-white/10 p-4">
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
            {renderTrackMeta(false)}
            {renderTransport(false)}
          </div>
        )}
      </div>

      {/* Audio DSP & 10-Band Equalizer Panel */}
      {showDspPanel && (
        <section
          aria-label="Audio Equalizer"
          className="rounded-3xl border border-white/12 bg-white/[0.04] p-6 sm:p-8 space-y-6"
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
