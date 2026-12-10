import { useEffect, useState } from 'react';
import {
  extractDominantColorsFromRgba,
  type CoverPalette,
} from '../core/coverPalette';

const DEFAULT_PALETTE: CoverPalette = {
  dominantColor: '#7C9CF5',
  secondaryColor: '#1B2436',
  contrastForeground: '#080A0F',
};

const paletteCache = new Map<string, CoverPalette>();

export function useCoverPalette(coverUrl?: string | null): CoverPalette {
  const [palette, setPalette] = useState<CoverPalette>(() =>
    coverUrl && paletteCache.has(coverUrl)
      ? paletteCache.get(coverUrl)!
      : DEFAULT_PALETTE
  );

  useEffect(() => {
    const cleanUrl = coverUrl?.trim();
    if (!cleanUrl) {
      setPalette(DEFAULT_PALETTE);
      return;
    }

    const cached = paletteCache.get(cleanUrl);
    if (cached) {
      setPalette(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const src =
      cleanUrl.startsWith('https://') || cleanUrl.startsWith('http://')
        ? `/api/cover-image?url=${encodeURIComponent(cleanUrl)}`
        : cleanUrl;

    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        // Crop center 70% to avoid YouTube 16:9 black letterbox strips biasing the sample
        const sx = Math.round(img.naturalWidth * 0.15);
        const sy = Math.round(img.naturalHeight * 0.15);
        const sw = Math.max(1, Math.round(img.naturalWidth * 0.7));
        const sh = Math.max(1, Math.round(img.naturalHeight * 0.7));
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const extracted = extractDominantColorsFromRgba(data);
        paletteCache.set(cleanUrl, extracted);
        setPalette(extracted);
      } catch {
        setPalette(DEFAULT_PALETTE);
      }
    };

    img.onerror = () => {
      if (!cancelled) {
        setPalette(DEFAULT_PALETTE);
      }
    };

    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  return palette;
}
