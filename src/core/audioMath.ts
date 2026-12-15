export interface LyricWordTiming {
  text: string;
  startSec: number;
  endSec: number;
  isBackground?: boolean;
  spaceAfter?: boolean;
}

export interface LyricLine {
  timeSec: number;
  endSec?: number;
  text: string;
  isInstrumental?: boolean;
  words?: LyricWordTiming[];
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

function getLyricLineExplicitEndSec(line: LyricLine): number | undefined {
  const lastWordEnd =
    line.words && line.words.length > 0
      ? line.words[line.words.length - 1].endSec
      : undefined;

  const explicitEnd =
    lastWordEnd !== undefined && line.endSec !== undefined
      ? Math.min(line.endSec, lastWordEnd)
      : lastWordEnd ?? line.endSec;

  return explicitEnd !== undefined && Number.isFinite(explicitEnd)
    ? explicitEnd
    : undefined;
}

/**
 * Resolves the UI focus line index for lyrics display & scrolling.
 * Once a timed line's explicit end timestamp (`endSec` or last word's `endSec`) passes,
 * focus immediately advances to the next line so row scrolling does not wait for the next vocal start.
 */
export function findFocusedLyricIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  rowLeadSec: number = 0.35
): number {
  const baseIndex = findActiveLyricIndex(lines, currentTimeSec);
  if (baseIndex < 0 || baseIndex >= lines.length - 1) {
    return baseIndex;
  }

  const currentLine = lines[baseIndex];
  const nextLine = lines[baseIndex + 1];
  const explicitEnd = getLyricLineExplicitEndSec(currentLine);

  if (explicitEnd !== undefined) {
    if (explicitEnd < nextLine.timeSec && currentTimeSec >= explicitEnd) {
      return baseIndex + 1;
    }
    return baseIndex;
  }

  if (currentLine.isInstrumental) {
    const gap = nextLine.timeSec - currentLine.timeSec;
    const lead = Math.min(rowLeadSec, gap * 0.25);
    if (gap > 0.6 && currentTimeSec >= nextLine.timeSec - lead) {
      return baseIndex + 1;
    }
    return baseIndex;
  }

  // Row-only sources (e.g., LRCLIB without endSec): gently anticipate the next row just before entry
  const span = nextLine.timeSec - currentLine.timeSec;
  if (span >= 1.2 && currentTimeSec >= nextLine.timeSec - rowLeadSec) {
    return baseIndex + 1;
  }

  return baseIndex;
}

/**
 * Resolves both the actively sung line (`activeIndex`) and scroll focus (`scrollTargetIndex`).
 * When a line has finished and the view moves to the next row before its vocal entry,
 * `activeIndex` becomes -1 so previous and upcoming rows both render gray until singing resumes.
 */
export function resolveLyricSyncIndices(
  lines: LyricLine[],
  currentTimeSec: number,
  rowLeadSec: number = 0.35
): {
  activeIndex: number;
  scrollTargetIndex: number;
} {
  const baseIndex = findActiveLyricIndex(lines, currentTimeSec);
  const scrollTargetIndex = findFocusedLyricIndex(lines, currentTimeSec, rowLeadSec);

  if (baseIndex < 0) {
    return { activeIndex: -1, scrollTargetIndex };
  }

  if (scrollTargetIndex !== baseIndex) {
    return { activeIndex: -1, scrollTargetIndex };
  }

  if (baseIndex === lines.length - 1) {
    const explicitEnd = getLyricLineExplicitEndSec(lines[baseIndex]);
    if (explicitEnd !== undefined && currentTimeSec >= explicitEnd) {
      return { activeIndex: -1, scrollTargetIndex };
    }
  }

  return { activeIndex: baseIndex, scrollTargetIndex };
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Computes active lyric index and continuous 0..1 progress across the active lyric line
 * for smooth character-by-character follow-through highlighting.
 */
export function computeLyricLineState(
  lines: LyricLine[],
  currentTimeSec: number,
  trackDurationSec: number
): {
  activeIndex: number;
  lineProgress: number;
} {
  const activeIndex = findActiveLyricIndex(lines, currentTimeSec);
  if (activeIndex < 0 || !lines[activeIndex]) {
    return { activeIndex: -1, lineProgress: 0 };
  }
  const start = lines[activeIndex].timeSec;
  const nextStart =
    activeIndex + 1 < lines.length
      ? lines[activeIndex + 1].timeSec
      : Math.max(start + 4, trackDurationSec || start + 6);
  const span = Math.max(0.4, nextStart - start);
  const lineProgress = clamp((currentTimeSec - start) / span, 0, 1);
  return {
    activeIndex,
    lineProgress: Number(lineProgress.toFixed(4)),
  };
}

export const LYRIC_UNLIT_BLUR_PX = 1.2;
export const LYRIC_UNLIT_OPACITY = 0.56;

/**
 * Computes moving-blur and fade parameters per lyric line based on distance from active or focused line.
 */
export function getLyricLineVisualParams(
  index: number,
  activeIndex: number,
  blurEnabled: boolean = true,
  focusIndex?: number
): {
  isActive: boolean;
  distance: number;
  opacity: number;
  blurPx: number;
} {
  if (activeIndex < 0) {
    const anchor = focusIndex !== undefined && focusIndex >= 0 ? focusIndex : 0;
    const distance = Math.abs(index - anchor);
    const opacity =
      distance <= 1 ? LYRIC_UNLIT_OPACITY : distance === 2 ? 0.38 : 0.26;
    const blurPx = blurEnabled
      ? distance <= 1
        ? LYRIC_UNLIT_BLUR_PX
        : distance === 2
        ? 1.7
        : 2.4
      : 0;
    return {
      isActive: false,
      distance,
      opacity,
      blurPx,
    };
  }

  const distance = Math.abs(index - activeIndex);
  if (distance === 0) {
    return {
      isActive: true,
      distance: 0,
      opacity: 1,
      blurPx: 0,
    };
  }

  const opacity = distance === 1 ? LYRIC_UNLIT_OPACITY : distance === 2 ? 0.38 : 0.26;
  const blurPx = blurEnabled
    ? distance === 1
      ? LYRIC_UNLIT_BLUR_PX
      : distance === 2
      ? 1.7
      : 2.4
    : 0;

  return {
    isActive: false,
    distance,
    opacity,
    blurPx,
  };
}

export interface LyricWordChars {
  word: string;
  chars: string[];
  startCharIndex: number;
}

/**
 * Splits a lyric line into word groups with per-character global indices and computes
 * `activeCharIndex` from normalized 0..1 line progress for character-by-character follow-through.
 */
export function computeLyricCharState(
  text: string,
  lineProgress: number
): {
  wordGroups: LyricWordChars[];
  totalChars: number;
  activeCharIndex: number;
} {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { wordGroups: [], totalChars: 0, activeCharIndex: -1 };
  }

  const wordGroups: LyricWordChars[] = [];
  let cursor = 0;
  for (const word of words) {
    const chars = Array.from(word);
    wordGroups.push({
      word,
      chars,
      startCharIndex: cursor,
    });
    cursor += chars.length;
  }

  const totalChars = cursor;
  if (totalChars <= 1) {
    return { wordGroups, totalChars, activeCharIndex: totalChars - 1 };
  }

  const p = clamp(lineProgress, 0, 1);
  const activeCharIndex =
    p >= 0.96
      ? totalChars - 1
      : Math.min(totalChars - 1, Math.floor(p * totalChars));

  return { wordGroups, totalChars, activeCharIndex };
}

/**
 * Splits a lyric line into words and computes the currently active word index
 * from normalized 0..1 line progress.
 */
export function computeLyricWordState(
  text: string,
  lineProgress: number
): {
  words: string[];
  activeWordIndex: number;
} {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { words: [], activeWordIndex: -1 };
  }
  if (words.length === 1) {
    return { words, activeWordIndex: 0 };
  }
  const p = clamp(lineProgress, 0, 0.9999);
  const activeWordIndex = Math.min(words.length - 1, Math.floor(p * words.length));
  return { words, activeWordIndex };
}

export type LyricSyncMode = 'auto' | 'line' | 'char';

/**
 * Determines whether lyrics should sync line-by-line (recommended for low-tempo songs
 * or sparse vocal phrasing where sub-word character timing drifts) vs character-by-character.
 */
export function shouldUseLineByLineSync(params: {
  lines: LyricLine[];
  bpm?: number;
  explicitMode?: LyricSyncMode;
  sourceId?: string;
}): boolean {
  if (params.sourceId === 'lrclib') return true;
  if (params.explicitMode === 'line') return true;
  if (params.explicitMode === 'char') return false;

  if (typeof params.bpm === 'number' && params.bpm > 0 && params.bpm <= 88) {
    return true;
  }

  const lines = params.lines;
  if (lines.length < 2) return true;

  const gaps: number[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].isInstrumental) continue;
    const span = lines[i + 1].timeSec - lines[i].timeSec;
    if (span > 0.3 && span < 30) {
      gaps.push(span);
    }
  }
  if (gaps.length === 0) return false;

  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const medianGap =
    gaps.length % 2 === 1 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;

  return medianGap >= 5.8;
}
