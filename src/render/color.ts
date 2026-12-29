/** Tayyor filtrlar va «Avto rang» hisobi. Formulalar compositor shader’i bilan bir xil. */
import type { ColorSettings, FilterId } from '../core/types';

export interface FilterDef {
  label: string;
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  fade: number;
  sepia: number;
  vignette: number;
}

const f = (label: string, v: Partial<FilterDef> = {}): FilterDef => ({
  brightness: 0, contrast: 0, saturation: 0, temperature: 0, fade: 0, sepia: 0, vignette: 0, ...v, label,
});

export const FILTERS: Record<FilterId, FilterDef> = {
  none: f('Asl'),
  kino: f('Kino', { contrast: 0.18, saturation: -0.12, temperature: -0.08, vignette: 0.45 }),
  issiq: f('Issiq', { temperature: 0.45, saturation: 0.1, brightness: 0.04 }),
  sovuq: f('Sovuq', { temperature: -0.45, contrast: 0.05 }),
  oqqora: f('Oq-qora', { saturation: -1, contrast: 0.15 }),
  vintage: f('Vintage', { sepia: 0.45, fade: 0.12, contrast: -0.08, vignette: 0.35 }),
  yorqin: f('Yorqin', { saturation: 0.35, contrast: 0.12, brightness: 0.05 }),
  mat: f('Mat', { fade: 0.18, contrast: -0.12, saturation: -0.1 }),
};

export const isNeutral = (c: ColorSettings) =>
  !c.brightness && !c.contrast && !c.saturation && !c.temperature && !c.tint && c.filter === 'none' && !c.lut;

export type AutoValues = Pick<ColorSettings, 'brightness' | 'contrast' | 'saturation' | 'temperature' | 'tint'>;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Math.round(v * 100) / 100 || 0;

/**
 * Bir nechta kadr piksellaridan (RGBA) yorug‘lik, kontrast va oq balansini topadi.
 * Ehtiyotkor: to‘liq tuzatishning bir qismi qo‘llanadi.
 */
export function autoColor(frames: Uint8ClampedArray[]): AutoValues {
  const histogram = new Uint32Array(256);
  let count = 0;
  let sr = 0, sg = 0, sb = 0, mids = 0, chroma = 0;
  for (const px of frames) {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      histogram[y]++;
      count++;
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
      if (y > 25 && y < 235) {
        sr += r;
        sg += g;
        sb += b;
        mids++;
      }
    }
  }
  if (!count) return { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0 };

  const percentile = (p: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v];
      if (seen >= count * p) return v / 255;
    }
    return 1;
  };
  const lo = percentile(0.01);
  const hi = percentile(0.99);
  const span = Math.max(0.05, hi - lo);
  const contrast = clamp((0.94 / span - 1) * 0.7, -0.1, 0.5);
  // deyarli bir xil rangli kadrda yorug‘likni o‘zgartirmaymiz
  const brightness = span < 0.15 ? 0 : clamp((0.5 - (lo + hi) / 2) * 4 * 0.6, -0.5, 0.5);

  let temperature = 0;
  let tint = 0;
  if (mids > count * 0.1) {
    const r = sr / mids, g = sg / mids, b = sb / mids;
    temperature = clamp(((b - r) / (0.2 * (r + b) || 1)) * 0.5, -0.6, 0.6);
    const m = (r * (1 + 0.2 * temperature) + b * (1 - 0.2 * temperature)) / 2;
    tint = clamp(((g - m) / (0.15 * g || 1)) * 0.4, -0.5, 0.5);
  }
  const saturation = clamp((0.2 - chroma / count / 255) * 0.9, -0.05, 0.18);

  return {
    brightness: round(brightness), contrast: round(contrast), saturation: round(saturation),
    temperature: round(temperature), tint: round(tint),
  };
}
