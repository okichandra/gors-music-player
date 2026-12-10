export interface CoverPalette {
  dominantColor: string;
  secondaryColor: string;
  contrastForeground: string;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return { r, g, b };
}

/**
 * Ensures extracted dominant artwork colors remain vivid and visible on dark surfaces
 * (prevents muddy near-black or overly washed-out whites).
 */
export function normalizeAccentForDarkUi(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  let nr = r;
  let ng = g;
  let nb = b;

  if (lum < 0.36) {
    const boost = 0.36 / Math.max(0.08, lum);
    nr = Math.min(255, nr * boost);
    ng = Math.min(255, ng * boost);
    nb = Math.min(255, nb * boost);
  } else if (lum > 0.85 && max - min < 28) {
    // Soften pure gray-white covers into cool platinum tint
    return '#DCE4F2';
  }

  return rgbToHex(nr, ng, nb);
}

/**
 * Computes WCAG-safe foreground text hex (#080A0F or #FFFFFF) against a solid accent color.
 */
export function getContrastForegroundHex(bgHex: string): '#080A0F' | '#FFFFFF' {
  const rgb = hexToRgb(bgHex);
  if (!rgb) return '#080A0F';

  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };

  const lum =
    0.2126 * toLinear(rgb.r) +
    0.7152 * toLinear(rgb.g) +
    0.0722 * toLinear(rgb.b);

  return lum > 0.36 ? '#080A0F' : '#FFFFFF';
}

/**
 * Extracts dominant & secondary colors from RGBA image samples using vibrancy-weighted color quantization.
 */
export function extractDominantColorsFromRgba(
  rgba: Uint8ClampedArray | number[]
): CoverPalette {
  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    count: number;
    score: number;
  }

  const buckets = new Map<string, Bucket>();

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 120) continue;

    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const sat = max === 0 ? 0 : (max - min) / max;

    // Skip near-black letterbox / deep shadow & blown-out white glare
    if (lum < 0.08 || lum > 0.94) continue;

    // Quantize to 24px RGB cells so similar hues group cleanly
    const kr = Math.floor(r / 24);
    const kg = Math.floor(g / 24);
    const kb = Math.floor(b / 24);
    const key = `${kr},${kg},${kb}`;

    const weight = 0.6 + sat * 2.8 + (lum > 0.2 && lum < 0.78 ? 0.8 : 0);
    const prev = buckets.get(key);
    if (prev) {
      prev.rSum += r;
      prev.gSum += g;
      prev.bSum += b;
      prev.count += 1;
      prev.score += weight;
    } else {
      buckets.set(key, {
        rSum: r,
        gSum: g,
        bSum: b,
        count: 1,
        score: weight,
      });
    }
  }

  if (buckets.size === 0) {
    return {
      dominantColor: '#7C9CF5',
      secondaryColor: '#1E293B',
      contrastForeground: '#080A0F',
    };
  }

  const ranked = Array.from(buckets.values()).sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const r1 = top.rSum / top.count;
  const g1 = top.gSum / top.count;
  const b1 = top.bSum / top.count;
  const dominantColor = normalizeAccentForDarkUi(r1, g1, b1);

  // Pick a distinct secondary color if available, otherwise darken the primary hue
  let secondaryColor = rgbToHex(r1 * 0.35, g1 * 0.35, b1 * 0.35);
  for (let i = 1; i < ranked.length; i++) {
    const c = ranked[i];
    const r2 = c.rSum / c.count;
    const g2 = c.gSum / c.count;
    const b2 = c.bSum / c.count;
    const dist = Math.abs(r2 - r1) + Math.abs(g2 - g1) + Math.abs(b2 - b1);
    if (dist >= 75) {
      secondaryColor = rgbToHex(r2 * 0.55, g2 * 0.55, b2 * 0.55);
      break;
    }
  }

  return {
    dominantColor,
    secondaryColor,
    contrastForeground: getContrastForegroundHex(dominantColor),
  };
}
