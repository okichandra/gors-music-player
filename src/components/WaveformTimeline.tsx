import React, { useMemo, useRef, useState } from 'react';
import { formatTimecode } from '../core/audioMath';
import { computeWaveformSeekTime, generateTrackWaveform } from '../core/waveform';
import { useAppSelector } from '../store/store';

interface WaveformTimelineProps {
  seedKey: string;
  fallbackDurationSec: number;
  onSeek: (sec: number) => void;
  variant?: 'full' | 'compact';
}

export const WaveformTimeline: React.FC<WaveformTimelineProps> = ({
  seedKey,
  fallbackDurationSec,
  onSeek,
  variant = 'full',
}) => {
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const durationSec = useAppSelector((s) => s.player.durationSec);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);

  const effectiveDur = Math.max(1, durationSec || fallbackDurationSec || 180);
  const barCount = variant === 'full' ? 72 : 48;
  const bars = useMemo(
    () => generateTrackWaveform(seedKey, barCount),
    [seedKey, barCount]
  );

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoverFraction, setHoverFraction] = useState<number | null>(null);

  const progressFraction = Math.max(0, Math.min(1, currentTimeSec / effectiveDur));
  const activeFraction =
    dragging && hoverFraction !== null ? hoverFraction : progressFraction;

  const computeFractionFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const frac = computeFractionFromClientX(e.clientX);
    setDragging(true);
    setHoverFraction(frac);
    onSeek(computeWaveformSeekTime(frac, effectiveDur));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const frac = computeFractionFromClientX(e.clientX);
    setHoverFraction(frac);
    if (dragging) {
      onSeek(computeWaveformSeekTime(frac, effectiveDur));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      const frac = computeFractionFromClientX(e.clientX);
      onSeek(computeWaveformSeekTime(frac, effectiveDur));
      setDragging(false);
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSeek(Math.min(effectiveDur, currentTimeSec + 5));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSeek(Math.max(0, currentTimeSec - 5));
    }
  };

  const hoverTime =
    hoverFraction !== null ? computeWaveformSeekTime(hoverFraction, effectiveDur) : null;

  return (
    <div
      className={`flex items-center ${
        variant === 'compact' ? 'hidden sm:flex w-full gap-2.5' : 'w-full gap-3'
      }`}
    >
      <span
        className={`shrink-0 text-right font-mono-tabular text-white/60 ${
          variant === 'compact' ? 'w-9 text-[11px]' : 'w-11 text-xs'
        }`}
      >
        {formatTimecode(currentTimeSec)}
      </span>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Audio waveform seek timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDur)}
        aria-valuenow={Math.round(currentTimeSec)}
        data-testid={variant === 'full' ? 'player-waveform-timeline' : 'mini-waveform-timeline'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          if (!dragging) setHoverFraction(null);
        }}
        onKeyDown={handleKeyDown}
        className={`relative flex flex-1 cursor-pointer select-none items-center gap-[2px] touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded-md ${
          variant === 'compact' ? 'h-6' : 'h-12'
        }`}
      >
        {bars.map((amp, idx) => {
          const barPos = (idx + 0.5) / bars.length;
          const isPlayed = barPos <= activeFraction;
          const isHovered = hoverFraction !== null && barPos <= hoverFraction && !isPlayed;
          const isHead =
            isPlaying && Math.abs(barPos - activeFraction) < 1.5 / bars.length;

          const heightPct = Math.round(amp * 100);
          return (
            <span
              key={idx}
              aria-hidden="true"
              className="flex-1 rounded-full transition-[background-color,transform] duration-150"
              style={{
                height: `${isHead ? Math.min(100, heightPct + 12) : heightPct}%`,
                backgroundColor: isPlayed
                  ? 'var(--gors-accent, #7C9CF5)'
                  : isHovered
                  ? 'rgba(255, 255, 255, 0.48)'
                  : 'rgba(255, 255, 255, 0.2)',
                transform: isHead ? 'scaleY(1.06)' : undefined,
              }}
            />
          );
        })}

        {hoverTime !== null && variant === 'full' && (
          <div
            aria-hidden="true"
            className="pointer-events-none -top-7 absolute -translate-x-1/2 rounded-full bg-[#121620]/95 border border-white/15 px-2 py-0.5 text-[10px] font-mono-tabular text-white shadow-lg"
            style={{ left: `${(hoverFraction ?? 0) * 100}%` }}
          >
            {formatTimecode(hoverTime)}
          </div>
        )}
      </div>

      <span
        className={`shrink-0 font-mono-tabular text-white/60 ${
          variant === 'compact' ? 'w-9 text-[11px]' : 'w-11 text-xs'
        }`}
      >
        {formatTimecode(effectiveDur)}
      </span>
    </div>
  );
};
