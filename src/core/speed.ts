/**
 * Klip tezligi: o‘zgarmas, egri chiziq bo‘yicha va teskari o‘ynatish. Toza funksiyalar.
 *
 * `clip.duration` — vaqt chizig‘idagi uzunlik, `clip.in` — manbadagi eng kichik
 * vaqt. Egri chiziq klipning o‘z uzunligi (0…1) bo‘yicha bo‘lak-bo‘lak chiziqli.
 */
import type { Clip, SpeedPoint } from './types';

export const MIN_RATE = 0.1;
export const MAX_RATE = 10;

export const clampRate = (v: number) => Math.max(MIN_RATE, Math.min(MAX_RATE, v));

/** tayyor egri chiziqlar */
export const SPEED_PRESETS: readonly { id: string; label: string; points: SpeedPoint[] }[] = [
  { id: 'kirish', label: 'Sekin boshlanish', points: [{ p: 0, v: 0.4 }, { p: 0.5, v: 1 }, { p: 1, v: 2.5 }] },
  { id: 'final', label: 'Sekin final', points: [{ p: 0, v: 2.5 }, { p: 0.5, v: 1 }, { p: 1, v: 0.4 }] },
  { id: 'orta', label: 'O‘rtasi sekin', points: [{ p: 0, v: 3 }, { p: 0.3, v: 0.5 }, { p: 0.7, v: 0.5 }, { p: 1, v: 3 }] },
  { id: 'sakrash', label: 'O‘rtasi tez', points: [{ p: 0, v: 0.6 }, { p: 0.35, v: 4 }, { p: 0.65, v: 4 }, { p: 1, v: 0.6 }] },
  { id: 'zarba', label: 'Zarba', points: [{ p: 0, v: 4 }, { p: 0.42, v: 4 }, { p: 0.5, v: 0.25 }, { p: 0.72, v: 0.25 }, { p: 0.8, v: 4 }, { p: 1, v: 4 }] },
  { id: 'puls', label: 'Pulslar', points: [{ p: 0, v: 3 }, { p: 0.2, v: 0.5 }, { p: 0.4, v: 3 }, { p: 0.6, v: 0.5 }, { p: 0.8, v: 3 }, { p: 1, v: 0.5 }] },
];

/** egri chiziqning p nuqtadagi qiymati (chetdan tashqarida — chet qiymati) */
export function curveAt(points: SpeedPoint[], p: number): number {
  if (p <= points[0].p) return points[0].v;
  for (let i = 1; i < points.length; i++) {
    const b = points[i];
    if (p > b.p) continue;
    const a = points[i - 1];
    return b.p - a.p < 1e-9 ? b.v : a.v + ((b.v - a.v) * (p - a.p)) / (b.p - a.p);
  }
  return points.at(-1)!.v;
}

/** 0 dan p gacha integral; chetdan tashqarida chet tezligi bilan davom etadi */
function integral(points: SpeedPoint[], p: number): number {
  if (p <= 0) return p * points[0].v;
  let sum = 0;
  let prev: SpeedPoint = { p: 0, v: points[0].v };
  for (const point of [...points, { p: 1, v: points.at(-1)!.v }]) {
    const to = Math.min(p, point.p);
    if (to > prev.p) {
      const v = point.p - prev.p < 1e-9 ? point.v : prev.v + ((point.v - prev.v) * (to - prev.p)) / (point.p - prev.p);
      sum += ((prev.v + v) / 2) * (to - prev.p);
    }
    if (p <= point.p) return sum;
    prev = point;
  }
  return sum + (p - 1) * prev.v;
}

const curveOf = (clip: Clip) => (clip.speed?.curve?.length ? clip.speed.curve : null);

/** o‘rtacha tezlik (muzlatilgan klipda 0) */
export function meanRate(clip: Clip): number {
  if (clip.freeze) return 0;
  const curve = curveOf(clip);
  return curve ? integral(curve, 1) : (clip.speed?.rate ?? 1);
}

/** klip egallaydigan manba uzunligi, soniya */
export const sourceLength = (clip: Clip): number => (clip.freeze ? 0 : clip.duration * meanRate(clip));

/** klip boshidan `local` soniya o‘tgandagi tezlik */
export function rateAt(clip: Clip, local: number): number {
  if (clip.freeze) return 0;
  const curve = curveOf(clip);
  return curve ? curveAt(curve, local / (clip.duration || 1)) : (clip.speed?.rate ?? 1);
}

/** boshidan `local` soniyagacha o‘tilgan manba uzunligi (teskarilik hisobga olinmaydi) */
function travelled(clip: Clip, local: number): number {
  const curve = curveOf(clip);
  const d = clip.duration || 1;
  return curve ? d * integral(curve, local / d) : (clip.speed?.rate ?? 1) * local;
}

/** vaqt chizig‘idagi mahalliy vaqt → manba vaqti */
export function sourceAt(clip: Clip, local: number): number {
  if (clip.freeze) return clip.in;
  if (!clip.speed) return clip.in + local;
  const s = travelled(clip, local);
  return clip.speed.reverse ? clip.in + sourceLength(clip) - s : clip.in + s;
}

/** manba vaqti → klip boshidan mahalliy vaqt (chetdan tashqarida chet tezligi bilan) */
export function localAt(clip: Clip, source: number): number {
  if (clip.freeze) return Math.max(0, Math.min(clip.duration, source - clip.in));
  if (!clip.speed) return source - clip.in;
  const s = clip.speed.reverse ? clip.in + sourceLength(clip) - source : source - clip.in;
  const length = sourceLength(clip);
  if (s <= 0) return s / rateAt(clip, 0);
  if (s >= length) return clip.duration + (s - length) / rateAt(clip, clip.duration);
  // o‘suvchi funksiya: ikkiga bo‘lib qidiriladi
  let lo = 0;
  let hi = clip.duration;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (travelled(clip, mid) < s) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** tezlik tabiiy (1x, oldinga) */
export const isPlain = (clip: Clip): boolean =>
  !clip.freeze && (!clip.speed || (!clip.speed.reverse && !clip.speed.curve?.length && Math.abs(clip.speed.rate - 1) < 1e-6));

/** egri chiziqning [a, b] oralig‘i (0…1 birliklarda, chetdan tashqariga ham) qaytadan 0…1 ga yoyiladi */
function slice(points: SpeedPoint[], a: number, b: number): SpeedPoint[] {
  const span = b - a;
  return [
    { p: 0, v: curveAt(points, a) },
    ...points.filter((x) => x.p > a + 1e-9 && x.p < b - 1e-9).map((x) => ({ p: (x.p - a) / span, v: x.v })),
    { p: 1, v: curveAt(points, b) },
  ];
}

/**
 * Klipning [a, b] mahalliy oralig‘iga mos `in`, `duration` va tezlik. Bo‘lish va
 * chetidan kesish shunga tayanadi: oraliq klip uzunligidan tashqariga ham chiqadi.
 */
export function windowOf(clip: Clip, a: number, b: number): Pick<Clip, 'in' | 'duration' | 'speed'> {
  const duration = b - a;
  if (clip.freeze) return { in: clip.in, duration, speed: clip.speed };
  const speed = clip.speed;
  if (!speed) return { in: clip.in + a, duration, speed };
  const curve = curveOf(clip);
  const next = curve ? { ...speed, curve: slice(curve, a / clip.duration, b / clip.duration) } : { ...speed };
  const from = speed.reverse ? sourceAt(clip, b) : sourceAt(clip, a);
  return { in: Math.max(0, from), duration, speed: next };
}

/** Tezlikni almashtiradi: manba oralig‘i o‘zgarmaydi, klip uzunligi qayta hisoblanadi. */
export function setSpeed(clip: Clip, speed: Clip['speed']): number {
  const length = sourceLength(clip);
  const before = clip.duration;
  const reverse = speed?.reverse || undefined;
  const curve = speed?.curve?.length ? speed.curve.map((x) => ({ p: x.p, v: clampRate(x.v) })) : undefined;
  const rate = clampRate(speed?.rate ?? 1);
  clip.speed = !curve && !reverse && Math.abs(rate - 1) < 1e-6 ? undefined : { rate, curve, reverse };
  clip.duration = length / meanRate(clip);
  return before ? clip.duration / before : 1;
}

/** bog‘langan ovoz va subtitr uchun «manba vaqti»: muzlatilgan klipda ham o‘rni saqlanadi */
export const anchorTime = (clip: Clip, local: number): number => (clip.freeze ? clip.in + local : sourceAt(clip, local));

/** klipga bog‘langan vaqtlar oralig‘i */
export const anchorRange = (clip: Clip): [number, number] => [clip.in, clip.in + (clip.freeze ? clip.duration : sourceLength(clip))];
