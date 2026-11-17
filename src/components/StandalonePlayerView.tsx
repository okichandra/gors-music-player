import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Check,
  Download,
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
import { useAppDispatch, useAppSelector } from '../store/store';

interface StandalonePlayerViewProps {
  currentTrack: TrackDTO | null;
  onPlayTrack: (trackId: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleOffline: (trackId: number) => void;
}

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
  const player = useAppSelector((s) => s.player);
  const custom = useAppSelector((s) => s.customization);

  const [showDspPanel, setShowDspPanel] = useState(false);
  const [spectrum, setSpectrum] = useState<number[]>(() => new Array(32).fill(0.1));
  const [gestureHint, setGestureHint] = useState<string | null>(null);

  const deckRef = useRef<HTMLDivElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  // GSAP subtle entrance transition on player style switch
  useEffect(() => {
    if (!deckRef.current || custom.animationSpeed === 'reduced') return;
    const duration = custom.animationSpeed === 'snappy' ? 0.18 : 0.35;
    gsap.fromTo(
      deckRef.current,
      { opacity: 0.72, y: 8 },
      { opacity: 1, y: 0, duration, ease: 'power3.out' }
    );
  }, [custom.playerStyle, custom.animationSpeed]);

  // Live FFT spectrum sampling for Waveform Scope (4) and Spectrum Bars (8)
  useEffect(() => {
    if (!player.isPlaying) return;
    if (custom.playerStyle !== 4 && custom.playerStyle !== 8) return;
    const id = window.setInterval(() => {
      setSpectrum(gorsAudio.getSpectrumLevels(32));
    }, 80);
    return () => window.clearInterval(id);
  }, [player.isPlaying, custom.playerStyle]);

  if (!currentTrack) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="text-sm text-[#939BA6]">Select a track from Discover to start listening.</p>
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="mt-4 rounded-lg px-5 py-2.5 text-sm font-semibold text-[#0B0D10]"
          style={{ backgroundColor: 'var(--gors-accent)' }}
        >
          Browse Catalog
        </button>
      </div>
    );
  }

  const effectiveDur = player.durationSec || currentTrack.durationSec;
  const r128Info = calculateR128GainDb(
    currentTrack.lufsIntegrated,
    player.targetLufs,
    currentTrack.truePeakDb
  );
  const isOffline = player.offlineTrackIds.includes(currentTrack.id);

  // 8 Background styles (restrained 6:3:1 dark palette)
  const getBackgroundStyleObject = (): React.CSSProperties => {
    const accent = currentTrack.album.dominantColor;
    switch (custom.backgroundStyle) {
      case 1:
        return { backgroundColor: '#0B0D10' };
      case 2:
        return {
          backgroundColor: '#111317',
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.03) 1px, transparent 0)',
          backgroundSize: '16px 16px',
        };
      case 3:
        return {
          backgroundColor: currentTrack.album.secondaryColor || '#151820',
        };
      case 4:
        return {
          backgroundColor: '#0B0D10',
          backgroundImage: `radial-gradient(circle at 25% 20%, ${accent}22 0%, transparent 55%)`,
        };
      case 5:
        return {
          backgroundColor: '#0C0F14',
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        };
      case 6:
        return { backgroundColor: '#0E141B' };
      case 7:
        return { backgroundColor: '#13100D' };
      case 8:
        return { backgroundColor: '#000000' };
    }
  };

  // Gesture handler for swipe-to-seek and double-tap seek
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    touchStartX.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (custom.swipeSeekGesture && touchStartX.current !== null) {
      const deltaX = e.clientX - touchStartX.current;
      if (Math.abs(deltaX) > 48) {
        const deltaSec = deltaX > 0 ? custom.doubleTapSeekSec : -custom.doubleTapSeekSec;
        const nextPos = Math.max(0, Math.min(effectiveDur, player.currentTimeSec + deltaSec));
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
      const deltaSec = side === 'right' ? custom.doubleTapSeekSec : -custom.doubleTapSeekSec;
      const nextPos = Math.max(0, Math.min(effectiveDur, player.currentTimeSec + deltaSec));
      onSeek(nextPos);
      setGestureHint(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
      window.setTimeout(() => setGestureHint(null), 900);
      lastTapRef.current = null;
    } else {
      lastTapRef.current = { time: now, side };
    }
  };

  const renderTransport = (compact = false) => (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex items-center gap-3">
        <span className="w-10 text-right text-xs font-mono-tabular text-[#939BA6]">
          {formatTimecode(player.currentTimeSec)}
        </span>
        <input
          type="range"
          aria-label="Track seek position"
          min={0}
          max={effectiveDur}
          step={0.25}
          value={Math.min(player.currentTimeSec, effectiveDur)}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="gors-slider w-full"
        />
        <span className="w-10 text-xs font-mono-tabular text-[#939BA6]">
          {formatTimecode(effectiveDur)}
        </span>
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => dispatch(toggleShuffle())}
          aria-label="Shuffle"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#939BA6] hover:text-[#F1F3F5]"
          style={player.shuffle ? { color: 'var(--gors-accent)' } : undefined}
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          aria-label="Previous"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#F1F3F5] hover:bg-white/5"
        >
          <SkipBack className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={player.isPlaying ? 'Pause' : 'Play'}
          className="inline-flex h-12 w-12 items-center justify-center rounded-full text-[#0B0D10] transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--gors-accent)' }}
        >
          {player.isPlaying ? (
            <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Next"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#F1F3F5] hover:bg-white/5"
        >
          <SkipForward className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(cycleRepeatMode())}
          aria-label={`Repeat ${player.repeatMode}`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#939BA6] hover:text-[#F1F3F5]"
          style={player.repeatMode !== 'off' ? { color: 'var(--gors-accent)' } : undefined}
        >
          {player.repeatMode === 'one' ? (
            <Repeat1 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Repeat className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

  const renderTrackMeta = (centered = false) => (
    <div className={centered ? 'text-center' : 'text-left'}>
      <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F3F5]">
        {currentTrack.title}
      </h1>
      <p className="mt-1 text-sm text-[#939BA6]">
        <button
          type="button"
          onClick={() => dispatch(openArtistView(currentTrack.artist.slug))}
          className="hover:text-[#F1F3F5]"
        >
          {currentTrack.artist.name}
        </button>
        <span aria-hidden="true"> · </span>
        <button
          type="button"
          onClick={() => dispatch(openAlbumView(currentTrack.album.slug))}
          className="hover:text-[#F1F3F5]"
        >
          {currentTrack.album.title}
        </button>
      </p>
      <p className="mt-2 text-xs font-mono-tabular text-[#939BA6]">
        {currentTrack.isrc} · {player.activeProvider.toUpperCase()} · {currentTrack.bitDepth}-bit/{(currentTrack.sampleRateHz / 1000).toFixed(0)}kHz · {player.r128Enabled ? `R128 ${r128Info.gainDb >= 0 ? '+' : ''}${r128Info.gainDb} dB` : 'Bypass'}
      </p>
    </div>
  );

  const queueTracks = player.queue
    .map((id) => player.catalog.find((t) => t.id === id))
    .filter((t): t is TrackDTO => Boolean(t));

  return (
    <div
      className="min-h-[calc(100vh-140px)] transition-colors duration-300"
      style={getBackgroundStyleObject()}
    >
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {/* Style & DSP Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#939BA6]">
              <span>Player Style</span>
              <select
                aria-label="Player Style"
                value={custom.playerStyle}
                onChange={(e) => dispatch(setPlayerStyle(Number(e.target.value) as PlayerStyleId))}
                className="rounded-lg border border-white/12 bg-[#14181F] px-2.5 py-1.5 text-xs font-medium text-[#F1F3F5]"
              >
                {(Object.keys(PLAYER_STYLE_NAMES) as unknown as PlayerStyleId[]).map((id) => (
                  <option key={id} value={id}>
                    {id}. {PLAYER_STYLE_NAMES[id]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#939BA6]">
              <span>Background</span>
              <select
                aria-label="Background Style"
                value={custom.backgroundStyle}
                onChange={(e) =>
                  dispatch(setBackgroundStyle(Number(e.target.value) as BackgroundStyleId))
                }
                className="rounded-lg border border-white/12 bg-[#14181F] px-2.5 py-1.5 text-xs font-medium text-[#F1F3F5]"
              >
                {(Object.keys(BACKGROUND_STYLE_NAMES) as unknown as BackgroundStyleId[]).map(
                  (id) => (
                    <option key={id} value={id}>
                      {id}. {BACKGROUND_STYLE_NAMES[id]}
                    </option>
                  )
                )}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleOffline(currentTrack.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#14181F] px-3 py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-[#1B2029]"
            >
              {isOffline ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Offline Ready
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Save Offline
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowDspPanel((v) => !v)}
              aria-expanded={showDspPanel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#14181F] px-3 py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-[#1B2029]"
              style={showDspPanel ? { borderColor: 'var(--gors-accent)', color: 'var(--gors-accent)' } : undefined}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Audio DSP & EQ
            </button>
          </div>
        </div>

        {/* ISRC Resolution Status Line */}
        <p className="text-xs text-[#939BA6]">
          {player.resolutionNotice}
          {gestureHint && (
            <span className="ml-3 font-mono-tabular text-[#F1F3F5]">
              Seek {gestureHint}
            </span>
          )}
        </p>

        {/* Main 9-Style Standalone Player Canvas */}
        <div
          ref={deckRef}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          data-testid="standalone-player-deck"
          data-player-style={custom.playerStyle}
          data-background-style={custom.backgroundStyle}
          className="rounded-xl border border-white/10 bg-[#14181F]/80 p-6 sm:p-8"
        >
          {/* Style 1: Studio Deck */}
          {custom.playerStyle === 1 && (
            <div className="grid grid-cols-1 gap-8 md:grid-cols-12 items-center">
              <div className="md:col-span-5">
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full max-w-sm mx-auto rounded-xl border border-white/10 object-cover"
                />
              </div>
              <div className="md:col-span-7 space-y-6">
                {renderTrackMeta(false)}
                {renderTransport(false)}
              </div>
            </div>
          )}

          {/* Style 2: Vinyl Turntable */}
          {custom.playerStyle === 2 && (
            <div className="flex flex-col items-center gap-8 py-4">
              <div
                className={`relative h-64 w-64 sm:h-72 sm:w-72 rounded-full border border-white/15 bg-[#0B0D10] p-4 ${
                  player.isPlaying ? 'animate-[spin_14s_linear_infinite]' : ''
                }`}
              >
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full rounded-full object-cover"
                />
                <div className="absolute inset-0 m-auto h-6 w-6 rounded-full border-2 border-white/40 bg-[#0B0D10]" />
              </div>
              <div className="w-full max-w-lg space-y-6">
                {renderTrackMeta(true)}
                {renderTransport(false)}
              </div>
            </div>
          )}

          {/* Style 3: Minimal Typography */}
          {custom.playerStyle === 3 && (
            <div className="mx-auto max-w-2xl space-y-8 py-8 text-center">
              <p className="text-xs font-mono-tabular text-[#939BA6]">
                {currentTrack.album.label} · {currentTrack.album.releaseYear}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#F1F3F5]">
                {currentTrack.title}
              </h1>
              <p className="text-base text-[#939BA6]">
                {currentTrack.artist.name} — {currentTrack.album.title}
              </p>
              {renderTransport(false)}
            </div>
          )}

          {/* Style 4: Waveform Scope */}
          {custom.playerStyle === 4 && (
            <div className="space-y-6">
              <div className="flex items-center gap-4">
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-lg object-cover border border-white/10"
                />
                {renderTrackMeta(false)}
              </div>
              <div className="flex h-36 items-center justify-between gap-1 rounded-lg border border-white/8 bg-[#0B0D10] px-4 py-3">
                {spectrum.map((lvl, idx) => (
                  <div
                    key={idx}
                    className="flex-1 rounded-sm transition-all duration-75"
                    style={{
                      height: `${Math.round(lvl * 100)}%`,
                      backgroundColor: idx % 2 === 0 ? 'var(--gors-accent)' : 'rgba(241,243,245,0.28)',
                    }}
                  />
                ))}
              </div>
              {renderTransport(false)}
            </div>
          )}

          {/* Style 5: Split Art & Queue */}
          {custom.playerStyle === 5 && (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-6 space-y-5">
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full max-w-sm rounded-xl border border-white/10 object-cover"
                />
                {renderTrackMeta(false)}
                {renderTransport(true)}
              </div>
              <div className="lg:col-span-6 border-t lg:border-t-0 lg:border-l border-white/10 pt-4 lg:pt-0 lg:pl-6">
                <h2 className="font-display text-sm font-semibold text-[#F1F3F5]">
                  Up Next ({queueTracks.length})
                </h2>
                <div className="mt-3 max-h-80 overflow-y-auto divide-y divide-white/6">
                  {queueTracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onPlayTrack(t.id)}
                      className="flex w-full items-center justify-between py-2.5 text-left hover:bg-white/5 px-2 rounded"
                    >
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-medium"
                          style={
                            t.id === currentTrack.id
                              ? { color: 'var(--gors-accent)' }
                              : { color: '#F1F3F5' }
                          }
                        >
                          {t.title}
                        </p>
                        <p className="truncate text-xs text-[#939BA6]">{t.artist.name}</p>
                      </div>
                      <span className="text-xs font-mono-tabular text-[#939BA6] ml-3">
                        {formatTimecode(t.durationSec)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Style 6: Compact Console */}
          {custom.playerStyle === 6 && (
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="flex items-center justify-between gap-4 border-b border-white/8 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={currentTrack.album.coverUrl}
                    alt={currentTrack.album.title}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <h1 className="truncate font-display text-lg font-semibold text-[#F1F3F5]">
                      {currentTrack.title}
                    </h1>
                    <p className="truncate text-xs text-[#939BA6]">
                      {currentTrack.artist.name} · {currentTrack.album.title}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono-tabular text-[#939BA6] shrink-0">
                  {currentTrack.bpm} BPM · {currentTrack.musicalKey}
                </span>
              </div>
              {renderTransport(true)}
            </div>
          )}

          {/* Style 7: Editorial Liner */}
          {custom.playerStyle === 7 && (
            <div className="grid grid-cols-1 gap-8 md:grid-cols-12 items-start">
              <div className="md:col-span-4">
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full rounded-xl object-cover border border-white/10"
                />
              </div>
              <div className="md:col-span-8 space-y-5">
                {renderTrackMeta(false)}
                <p className="text-sm leading-relaxed text-[#939BA6]">
                  {currentTrack.artist.bio}
                </p>
                <div className="grid grid-cols-3 gap-4 border-y border-white/8 py-3 text-xs">
                  <div>
                    <span className="text-[#939BA6] block">Label</span>
                    <span className="font-medium text-[#F1F3F5]">{currentTrack.album.label}</span>
                  </div>
                  <div>
                    <span className="text-[#939BA6] block">Integrated</span>
                    <span className="font-mono-tabular text-[#F1F3F5]">
                      {currentTrack.lufsIntegrated.toFixed(1)} LUFS
                    </span>
                  </div>
                  <div>
                    <span className="text-[#939BA6] block">True Peak</span>
                    <span className="font-mono-tabular text-[#F1F3F5]">
                      {currentTrack.truePeakDb.toFixed(1)} dBTP
                    </span>
                  </div>
                </div>
                {renderTransport(false)}
              </div>
            </div>
          )}

          {/* Style 8: Spectrum Bars */}
          {custom.playerStyle === 8 && (
            <div className="space-y-6">
              <div className="flex flex-col items-center text-center gap-3">
                <img
                  src={currentTrack.album.coverUrl}
                  alt={currentTrack.album.title}
                  referrerPolicy="no-referrer"
                  className="h-28 w-28 rounded-xl object-cover border border-white/10"
                />
                {renderTrackMeta(true)}
              </div>
              <div className="flex h-32 items-end justify-between gap-1.5 rounded-lg border border-white/8 bg-[#0B0D10] p-4">
                {spectrum.map((lvl, idx) => (
                  <div
                    key={idx}
                    className="flex-1 rounded-t-sm transition-all duration-75"
                    style={{
                      height: `${Math.max(8, Math.round(lvl * 100))}%`,
                      backgroundColor: 'var(--gors-accent)',
                      opacity: 0.4 + lvl * 0.6,
                    }}
                  />
                ))}
              </div>
              {renderTransport(false)}
            </div>
          )}

          {/* Style 9: Focus Mono */}
          {custom.playerStyle === 9 && (
            <div className="mx-auto max-w-xl space-y-6 py-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-3 text-xs font-mono-tabular text-[#939BA6]">
                <span>ISRC {currentTrack.isrc}</span>
                <span>{currentTrack.musicalKey}</span>
                <span>{currentTrack.bpm} BPM</span>
              </div>
              {renderTrackMeta(false)}
              {renderTransport(false)}
            </div>
          )}
        </div>

        {/* Audio DSP & 10-Band Equalizer Panel */}
        {showDspPanel && (
          <section
            aria-label="Audio DSP and Equalizer"
            className="rounded-xl border border-white/10 bg-[#14181F] p-6 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                  Audio Processing & Spatial Console
                </h2>
                <p className="text-xs text-[#939BA6]">
                  Real-time Web Audio API 10-band EQ, EBU R128 loudness leveling, tempo, pitch, and crossfade.
                </p>
              </div>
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
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      player.eqPreset === presetName
                        ? 'border-white/30 bg-[#1B2029] text-[#F1F3F5]'
                        : 'border-white/8 text-[#939BA6] hover:text-[#F1F3F5]'
                    }`}
                  >
                    {presetName}
                  </button>
                ))}
              </div>
            </div>

            {/* 10-Band EQ Sliders */}
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-3">
              {EQ_BANDS_HZ.map((freq, idx) => (
                <div key={freq} className="flex flex-col items-center gap-2">
                  <span className="text-[11px] font-mono-tabular text-[#939BA6]">
                    {player.eqBandsDb[idx] >= 0 ? '+' : ''}
                    {player.eqBandsDb[idx].toFixed(1)}
                  </span>
                  <input
                    type="range"
                    aria-label={`${freq} Hz gain`}
                    min={-12}
                    max={12}
                    step={0.5}
                    value={player.eqBandsDb[idx]}
                    onChange={(e) =>
                      dispatch(setEqBand({ index: idx, db: Number(e.target.value) }))
                    }
                    className="gors-slider w-full"
                  />
                  <span className="text-[11px] font-mono-tabular text-[#939BA6]">
                    {freq >= 1000 ? `${freq / 1000}k` : freq}
                  </span>
                </div>
              ))}
            </div>

            {/* EBU R128, Tempo, Pitch, Crossfade, Spatial */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/8 pt-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="r128-toggle" className="font-medium text-[#F1F3F5]">
                    EBU R128 Target
                  </label>
                  <input
                    id="r128-toggle"
                    type="checkbox"
                    checked={player.r128Enabled}
                    onChange={(e) => dispatch(setR128Enabled(e.target.checked))}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Target LUFS"
                  min={-23}
                  max={-9}
                  step={0.5}
                  value={player.targetLufs}
                  onChange={(e) => dispatch(setTargetLufs(Number(e.target.value)))}
                  className="gors-slider w-full"
                />
                <p className="text-xs font-mono-tabular text-[#939BA6]">
                  {player.targetLufs.toFixed(1)} LUFS · Applied {r128Info.gainDb >= 0 ? '+' : ''}{r128Info.gainDb} dB
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F1F3F5]">Playback Speed</span>
                  <span className="font-mono-tabular text-[#939BA6]">{player.speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  aria-label="Playback speed"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={player.speed}
                  onChange={(e) => dispatch(setSpeed(Number(e.target.value)))}
                  className="gors-slider w-full"
                />
                <label className="flex items-center gap-2 text-xs text-[#939BA6]">
                  <input
                    type="checkbox"
                    checked={player.preservePitch}
                    onChange={(e) => dispatch(setPreservePitch(e.target.checked))}
                  />
                  Preserve pitch on speed change
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F1F3F5]">Pitch Shift</span>
                  <span className="font-mono-tabular text-[#939BA6]">
                    {player.pitchSemitones > 0 ? '+' : ''}
                    {player.pitchSemitones} st
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Pitch shift semitones"
                  min={-12}
                  max={12}
                  step={1}
                  value={player.pitchSemitones}
                  onChange={(e) => dispatch(setPitchSemitones(Number(e.target.value)))}
                  className="gors-slider w-full"
                />
                <div className="flex items-center justify-between text-xs text-[#939BA6]">
                  <span>Stream Protocol</span>
                  <select
                    aria-label="Stream protocol"
                    value={player.streamMode}
                    onChange={(e) =>
                      dispatch(setStreamMode(e.target.value as 'hls' | 'direct'))
                    }
                    className="rounded border border-white/10 bg-[#0B0D10] px-2 py-0.5 text-xs text-[#F1F3F5]"
                  >
                    <option value="hls">HLS Adaptive</option>
                    <option value="direct">Direct PCM WAV</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F1F3F5]">Crossfade & Spatial</span>
                  <span className="font-mono-tabular text-[#939BA6]">{player.crossfadeSec}s</span>
                </div>
                <input
                  type="range"
                  aria-label="Crossfade seconds"
                  min={0}
                  max={12}
                  step={1}
                  value={player.crossfadeSec}
                  onChange={(e) => dispatch(setCrossfadeSec(Number(e.target.value)))}
                  className="gors-slider w-full"
                />
                <div className="flex items-center justify-between gap-2 text-xs text-[#939BA6]">
                  <span>Spatial Balance</span>
                  <input
                    type="range"
                    aria-label="Spatial balance"
                    min={0}
                    max={1}
                    step={0.05}
                    value={player.spatialWidth}
                    onChange={(e) => dispatch(setSpatialWidth(Number(e.target.value)))}
                    className="gors-slider w-24"
                  />
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
