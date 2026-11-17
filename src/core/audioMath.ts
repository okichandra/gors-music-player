export interface LyricLine {
  timeSec: number;
  text: string;
  translations?: Record<string, string>;
}

export const EQ_BANDS_HZ = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Warm Studio': [2.5, 2.0, 1.0, 0, -0.5, -0.5, 0.5, 1.0, 1.5, 1.0],
  'Vocal Clarity': [-1.5, -1.0, 0, 1.0, 2.0, 3.0, 2.5, 1.5, 0.5, 0],
  'Acoustic Depth': [3.0, 2.5, 1.5, 0.5, 0, 0, 1.0, 1.5, 2.0, 1.5],
  'Late Night': [1.5, 1.0, 0, -1.0, -1.0, 0, 0.5, 1.0, -0.5, -1.5],
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Computes EBU R128 loudness normalization gain while respecting true-peak headroom.
 */
export function calculateR128GainDb(
  trackIntegratedLufs: number,
  targetLufs: number = -14.0,
  trackTruePeakDb: number = -1.0,
  maxCeilingDbTp: number = -1.0
): {
  gainDb: number;
  linearGain: number;
  limitedByPeak: boolean;
} {
  const rawGainDb = targetLufs - trackIntegratedLufs;
  const maxSafeGainDb = maxCeilingDbTp - trackTruePeakDb;
  const limitedByPeak = rawGainDb > maxSafeGainDb;
  const effectiveGainDb = clamp(Math.min(rawGainDb, maxSafeGainDb), -18, 12);

  return {
    gainDb: Number(effectiveGainDb.toFixed(2)),
    linearGain: Number(dbToLinear(effectiveGainDb).toFixed(4)),
    limitedByPeak,
  };
}

/**
 * Equal-power crossfade gains for smooth transitions between outgoing and incoming tracks.
 */
export function equalPowerCrossfadeGains(progress: number): {
  outgoingGain: number;
  incomingGain: number;
} {
  const t = clamp(progress, 0, 1);
  const outgoingGain = Math.cos(t * Math.PI * 0.5);
  const incomingGain = Math.sin(t * Math.PI * 0.5);
  return {
    outgoingGain: Number(outgoingGain.toFixed(4)),
    incomingGain: Number(incomingGain.toFixed(4)),
  };
}

/**
 * Converts semitone pitch shift + tempo multiplier into Web Audio playbackRate & detune cents.
 */
export function computePlaybackPitchRate(
  speedMultiplier: number,
  pitchSemitones: number,
  preservePitch: boolean
): {
  playbackRate: number;
  detuneCents: number;
} {
  const safeSpeed = clamp(speedMultiplier, 0.5, 2.0);
  const safeSemitones = clamp(pitchSemitones, -12, 12);
  const pitchFactor = Math.pow(2, safeSemitones / 12);

  if (preservePitch) {
    return {
      playbackRate: Number(safeSpeed.toFixed(3)),
      detuneCents: Math.round(safeSemitones * 100),
    };
  }

  return {
    playbackRate: Number((safeSpeed * pitchFactor).toFixed(3)),
    detuneCents: 0,
  };
}

/**
 * Finds the active lyric line index for the given timestamp in seconds.
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (!lines.length) return -1;
  if (currentTimeSec < lines[0].timeSec) return -1;

  let low = 0;
  let high = lines.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSec <= currentTimeSec) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
