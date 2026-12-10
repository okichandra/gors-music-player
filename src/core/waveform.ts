import { clamp } from './audioMath';

/**
 * Generates deterministic normalized waveform bar amplitudes [0.18..1.0]
 * seeded by track metadata so each song displays a distinctive dynamic envelope.
 */
export function generateTrackWaveform(seedKey: string, barCount: number = 64): number[] {
  const count = Math.max(12, Math.min(160, Math.round(barCount)));
  const cleanSeed = seedKey || 'gors-waveform';
  let h = 2166136261;
  for (let i = 0; i < cleanSeed.length; i++) {
    h ^= cleanSeed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }

  const raw: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= i + 0x9e3779b9;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    const rand = ((h >>> 0) % 1000) / 1000;

    // Shape intro/verse/chorus/outro dynamic contour
    const pos = i / Math.max(1, count - 1);
    const contour =
      0.42 +
      0.34 * Math.sin(pos * Math.PI) +
      0.16 * Math.sin(pos * Math.PI * 3.2 + (h & 7));
    const amp = clamp(0.18 + contour * 0.55 + rand * 0.34, 0.18, 1.0);
    raw.push(amp);
  }

  // Light 3-tap smoothing to avoid jagged unnatural spikes while keeping transients crisp
  return raw.map((val, idx) => {
    const prev = raw[Math.max(0, idx - 1)];
    const next = raw[Math.min(count - 1, idx + 1)];
    const smoothed = prev * 0.2 + val * 0.6 + next * 0.2;
    return Number(clamp(smoothed, 0.18, 1.0).toFixed(3));
  });
}

/**
 * Converts a normalized horizontal pointer fraction (0..1) into seek position in seconds.
 */
export function computeWaveformSeekTime(fraction: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const f = clamp(Number.isFinite(fraction) ? fraction : 0, 0, 1);
  return Number((f * durationSec).toFixed(2));
}

/**
 * Immutable array reorder helper used for drag-and-drop & keyboard playlist track sorting.
 */
export function reorderArray<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}
