/** Og‘iz shakllari (vizemalar) va ular orasidagi silliq o‘tish. */
import { smooth } from '../anim/pose';

export interface MouthShape {
  /** lablar orasining ochilishi (jag‘ bilan) */
  open: number;
  /** + yoyilgan, − toraygan */
  wide: number;
  /** lablar doiralanishi va oldinga chiqishi */
  round: number;
  /** yuqori lab ko‘tarilishi */
  upper: number;
  /** pastki labning yuqori tishga tegishi (F, V) */
  tuck: number;
  /** lablarning to‘liq yopilishi (M, B, P) */
  close: number;
  teethTop: number;
  teethBottom: number;
  /** til uchining ko‘tarilishi */
  tongue: number;
}

const shape = (s: Partial<MouthShape>): MouthShape => ({
  open: 0, wide: 0, round: 0, upper: 0, tuck: 0, close: 0, teethTop: 0.85, teethBottom: 0.7, tongue: 0, ...s,
});

export const VISEMES = {
  SIL: { label: 'Tinch', color: '#4a5064', shape: shape({}) },
  A: { label: 'A', color: '#e5544b', shape: shape({ open: 1, wide: 0.15, upper: 0.15 }) },
  E: { label: 'E', color: '#e57a3c', shape: shape({ open: 0.55, wide: 0.6, upper: 0.3, teethTop: 1, teethBottom: 0.8 }) },
  I: { label: 'I', color: '#e59c2e', shape: shape({ open: 0.3, wide: 0.85, upper: 0.35, teethTop: 1, teethBottom: 1 }) },
  O: { label: 'O', color: '#c4589c', shape: shape({ open: 0.75, wide: -0.45, round: 0.55, teethTop: 0.6, teethBottom: 0.25 }) },
  OO: { label: 'O‘', color: '#a65fc0', shape: shape({ open: 0.48, wide: -0.6, round: 0.8, teethTop: 0.55, teethBottom: 0.25 }) },
  U: { label: 'U', color: '#7f66d6', shape: shape({ open: 0.28, wide: -0.85, round: 1, teethTop: 0.5, teethBottom: 0.3 }) },
  MBP: { label: 'M B P', color: '#2f9e8f', shape: shape({ close: 1 }) },
  FV: { label: 'F V', color: '#3ba56b', shape: shape({ open: 0.2, upper: 1, tuck: 1, teethTop: 1, teethBottom: 0 }) },
  TDN: { label: 'T D N', color: '#4a8fd4', shape: shape({ open: 0.3, wide: 0.2, tongue: 0.85, teethTop: 0.7, teethBottom: 0.5 }) },
  L: { label: 'L', color: '#3f7fc4', shape: shape({ open: 0.45, tongue: 1, teethTop: 0.7, teethBottom: 0.4 }) },
  R: { label: 'R', color: '#5a74c8', shape: shape({ open: 0.32, wide: -0.1, round: 0.15, tongue: 0.6, teethTop: 0.7, teethBottom: 0.5 }) },
  SZ: { label: 'S Z', color: '#5b9a3a', shape: shape({ open: 0.14, wide: 0.55, upper: 0.3, teethTop: 1, teethBottom: 1 }) },
  SH: { label: 'Sh Ch J', color: '#86993a', shape: shape({ open: 0.24, wide: -0.45, round: 0.65, upper: 0.3, teethTop: 1, teethBottom: 1 }) },
  KG: { label: 'K G', color: '#8b7355', shape: shape({ open: 0.4, tongue: 0.2 }) },
  NG: { label: 'Ng', color: '#9b7b68', shape: shape({ open: 0.24, wide: 0.1, tongue: 0.12 }) },
  QX: { label: 'Q X G‘', color: '#a0645a', shape: shape({ open: 0.55 }) },
  H: { label: 'H', color: '#777f96', shape: shape({ open: 0.45 }) },
  Y: { label: 'Y', color: '#b98a2e', shape: shape({ open: 0.25, wide: 0.6, tongue: 0.4 }) },
} as const;

export type Viseme = keyof typeof VISEMES;

export interface TimedPhone {
  id: number;
  ch: string;
  viseme: Viseme;
  start: number;
  end: number;
  /** so‘z tartib raqami */
  word: number;
}

const KEYS = Object.keys(shape({})) as (keyof MouthShape)[];
export const restShape = () => shape({});

/** M, B, P yopilishi kamida bitta video kadrga (1/30 s) to‘g‘ri kelishi kerak. */
const MIN_HOLD = 0.042;

function hold(p: TimedPhone, t: number): number {
  const d = p.end - p.start;
  const mid = (p.start + p.end) / 2;
  const half = Math.max(MIN_HOLD, d * 0.62) / 2;
  const dist = Math.abs(t - mid) - half;
  if (dist <= 0) return 1;
  const ramp = 0.055;
  if (dist >= ramp) return 0;
  const x = 1 - dist / ramp;
  return x * x * (3 - 2 * x);
}

/** pauzada og‘iz shu vaqtda yopiladi / keyingi tovush oldidan ochila boshlaydi (s) */
const CLOSE_TIME = 0.08;
const OPEN_TIME = 0.07;

/**
 * Pauza to‘sig‘i: 1 — nutq ketmoqda, 0 — pauza (og‘iz to‘liq yopiq).
 * 60 ms dan qisqa uzilish pauza hisoblanmaydi, 160 ms dan uzuni to‘liq pauza.
 */
export function speakingAt(phones: TimedPhone[], t: number): number {
  let before = -Infinity;
  let after = Infinity;
  for (const p of phones) {
    if (p.start > t) {
      after = p.start;
      break;
    }
    before = Math.max(before, p.end);
  }
  if (t < before) return 1;
  const pause = smooth((after - before - 0.06) / 0.1);
  return 1 - pause * Math.min(smooth((t - before) / CLOSE_TIME), smooth((after - t) / OPEN_TIME));
}

/**
 * t vaqtdagi og‘iz shakli. Qo‘shni tovushlar bir-biriga ta’sir qiladi
 * (koartikulyatsiya), M/B/P va F/V esa qat’iy bajariladi.
 * phones boshlanish vaqti bo‘yicha tartiblangan bo‘lishi kerak.
 */
export function mouthAt(phones: TimedPhone[], t: number, energy = 0.8): MouthShape {
  const out = restShape();
  const acc = Object.fromEntries(KEYS.map((k) => [k, 0])) as unknown as MouthShape;
  let total = 0;
  let close = 0;
  let tuck = 0;

  const influence = (center: number, half: number) => {
    const x = Math.abs(t - center) / (half * 0.95 + 0.028);
    return x > 3 ? 0 : Math.exp(-x * x * x);
  };
  const addShape = (s: MouthShape, w: number) => {
    if (w <= 0) return;
    for (const k of KEYS) acc[k] += s[k] * w;
    total += w;
  };

  let prevEnd = 0;
  for (const p of phones) {
    // Tovushlar orasidagi bo‘shliq = tinch holat
    if (p.start - prevEnd > 0.06 && t > prevEnd - 0.4 && t < p.start + 0.4) {
      addShape(VISEMES.SIL.shape, influence((prevEnd + p.start) / 2, (p.start - prevEnd) / 2));
    }
    prevEnd = Math.max(prevEnd, p.end);
    if (p.end < t - 0.4 || p.start > t + 0.4) continue;
    addShape(VISEMES[p.viseme].shape, influence((p.start + p.end) / 2, (p.end - p.start) / 2));
    if (p.viseme === 'MBP') close = Math.max(close, hold(p, t));
    if (p.viseme === 'FV') tuck = Math.max(tuck, hold(p, t));
  }
  // Chetlarda va uzun pauzada tinch holatga qaytish
  const rest = Math.max(0, 0.12 - total);
  addShape(VISEMES.SIL.shape, rest);

  for (const k of KEYS) out[k] = total > 0 ? acc[k] / total : out[k];
  // ochilish ovoz balandligiga bog‘liq: past ovoz — kichik, baland ovoz — katta
  out.open *= 0.5 + 0.6 * smooth((energy - 0.3) / 0.65);
  out.close = close;
  out.tuck = Math.max(out.tuck * 0.5, tuck);
  if (tuck > 0) {
    out.open += (VISEMES.FV.shape.open - out.open) * tuck;
    out.upper += (VISEMES.FV.shape.upper - out.upper) * tuck;
    out.round *= 1 - tuck;
  }
  const gate = speakingAt(phones, t);
  for (const k of ['open', 'wide', 'round', 'upper', 'tuck', 'tongue'] as const) out[k] *= gate;
  return out;
}
