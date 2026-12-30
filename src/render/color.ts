/** Tayyor filtrlar va «Avto rang» hisobi. Formulalar compositor shader’i bilan bir xil. */
import type { ColorSettings, CurvePoint, Curves, FilterId } from '../core/types';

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
  sepiya: f('Sepiya', { sepia: 0.9, contrast: 0.05 }),
  tungi: f('Tungi', { temperature: -0.55, brightness: -0.12, contrast: 0.15, saturation: -0.2, vignette: 0.5 }),
  pastel: f('Pastel', { fade: 0.22, saturation: -0.05, brightness: 0.08, contrast: -0.15, temperature: 0.1 }),
  dramatik: f('Dramatik', { contrast: 0.38, saturation: -0.25, brightness: -0.04, vignette: 0.55 }),
  zumrad: f('Zumrad', { temperature: -0.2, saturation: 0.22, contrast: 0.14, fade: 0.05 }),
};

export const isNeutral = (c: ColorSettings) =>
  !c.brightness && !c.contrast && !c.saturation && !c.temperature && !c.tint && c.filter === 'none' && !c.lut
  && !c.exposure && !c.shadows && !c.highlights && !c.sharpness && !c.vignette
  && !c.hsl?.some((row) => row.some(Boolean)) && !hasCurves(c.curves);

export const HSL_BANDS = ['Qizil', 'To‘q sariq', 'Sariq', 'Yashil', 'Moviy', 'Ko‘k', 'Binafsha', 'Pushti'] as const;

/** to‘g‘ri chiziq: o‘zgarishsiz egri chiziq */
export const IDENTITY_CURVE: CurvePoint[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }];

const straight = (points?: CurvePoint[]) => !points?.length || points.every((p) => Math.abs(p.x - p.y) < 0.004);

export const hasCurves = (curves?: Curves): boolean => !!curves && Object.values(curves).some((p) => !straight(p));

/** nuqtalardan o‘tuvchi monoton kubik (Fritsch–Carlson): oshib ketmaydi */
export function curveValue(points: CurvePoint[], x: number): number {
  const p = [...points].sort((a, b) => a.x - b.x);
  if (!p.length) return x;
  if (x <= p[0].x) return p[0].y;
  if (x >= p.at(-1)!.x) return p.at(-1)!.y;
  const slope = p.slice(1).map((b, i) => (b.y - p[i].y) / Math.max(1e-6, b.x - p[i].x));
  const tangent = p.map((_, i) => {
    const [a, b] = [slope[i - 1] ?? slope[i], slope[i] ?? slope[i - 1]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const i = p.findIndex((q) => q.x > x) - 1;
  const h = p[i + 1].x - p[i].x;
  const t = (x - p[i].x) / h;
  const [t2, t3] = [t * t, t * t * t];
  const y = (2 * t3 - 3 * t2 + 1) * p[i].y + (t3 - 2 * t2 + t) * h * tangent[i]
    + (-2 * t3 + 3 * t2) * p[i + 1].y + (t3 - t2) * h * tangent[i + 1];
  return Math.max(0, Math.min(1, y));
}

/** 256 kirish qiymati uchun RGBA jadval: avval umumiy egri chiziq, keyin kanal o‘ziniki */
export function curveTable(curves: Curves): Uint8Array {
  const out = new Uint8Array(256 * 4);
  const use = (points: CurvePoint[] | undefined, v: number) => (points?.length ? curveValue(points, v) : v);
  for (let i = 0; i < 256; i++) {
    const all = use(curves.m, i / 255);
    (['r', 'g', 'b'] as const).forEach((channel, c) => (out[i * 4 + c] = Math.round(use(curves[channel], all) * 255)));
    out[i * 4 + 3] = 255;
  }
  return out;
}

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
