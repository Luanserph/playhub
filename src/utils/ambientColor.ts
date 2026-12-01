import { useEffect, useState } from 'react';
import { isLiteModeActive } from './liteMode';

const DEFAULT_AMBIENT_RGB = '228, 228, 231';
const FALLBACK_PALETTE = [
  '229, 169, 60',
  '125, 185, 232',
  '214, 118, 108',
  '156, 138, 230',
  '98, 196, 168',
  '224, 146, 98',
];

const MAX_COLOR_CACHE_ENTRIES = 500;
const colorCache = new Map<string, string>();

function setCachedColor(key: string, rgb: string): void {
  if (colorCache.has(key)) {
    colorCache.delete(key);
  } else if (colorCache.size >= MAX_COLOR_CACHE_ENTRIES) {
    const oldestKey = colorCache.keys().next().value;
    if (oldestKey !== undefined) colorCache.delete(oldestKey);
  }
  colorCache.set(key, rgb);
}

function hashFallbackRgb(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length] ?? DEFAULT_AMBIENT_RGB;
}

export function extractDominantRgb(imageUrl: string | null | undefined): Promise<string> {
  if (!imageUrl || typeof document === 'undefined' || isLiteModeActive()) {
    return Promise.resolve(DEFAULT_AMBIENT_RGB);
  }

  const cached = colorCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const finish = (rgb: string) => {
      setCachedColor(imageUrl, rgb);
      resolve(rgb);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(hashFallbackRgb(imageUrl));
          return;
        }
        ctx.drawImage(img, 0, 0, 16, 16);
        const { data } = ctx.getImageData(0, 0, 16, 16);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const a = data[i + 3] ?? 0;
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510;
          if (lum < 0.1 || lum > 0.92) continue;

          const sat = max === 0 ? 0 : (max - min) / max;
          const weight = 0.25 + sat * sat * 2.2;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          weightSum += weight;
        }

        if (weightSum <= 0.01) {
          finish(hashFallbackRgb(imageUrl));
          return;
        }

        let r = Math.round(rSum / weightSum);
        let g = Math.round(gSum / weightSum);
        let b = Math.round(bSum / weightSum);

        // Eleva levemente cores muito escuras para que a borda fina de 1.5px fique visível
        const maxC = Math.max(r, g, b);
        if (maxC < 120 && maxC > 0) {
          const boost = 145 / maxC;
          r = Math.min(255, Math.round(r * boost));
          g = Math.min(255, Math.round(g * boost));
          b = Math.min(255, Math.round(b * boost));
        }

        finish(`${r}, ${g}, ${b}`);
      } catch {
        // Fallback seguro caso CORS impeça leitura de pixels do canvas
        finish(hashFallbackRgb(imageUrl));
      }
    };

    img.onerror = () => finish(hashFallbackRgb(imageUrl));
    img.src = imageUrl;
  });
}

export function useAmbientRgb(
  imageUrl: string | null | undefined,
  enabled = true
): string {
  const lite = isLiteModeActive();
  const [rgb, setRgb] = useState<string>(() =>
    !lite && imageUrl && colorCache.has(imageUrl)
      ? (colorCache.get(imageUrl) ?? DEFAULT_AMBIENT_RGB)
      : DEFAULT_AMBIENT_RGB
  );

  useEffect(() => {
    if (lite || !enabled || !imageUrl) return;
    let active = true;
    void extractDominantRgb(imageUrl).then((resolved) => {
      if (active) setRgb(resolved);
    });
    return () => {
      active = false;
    };
  }, [imageUrl, enabled, lite]);

  return lite ? DEFAULT_AMBIENT_RGB : rgb;
}
