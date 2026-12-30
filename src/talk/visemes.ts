/**
 * Og‘iz shakllari va ular orasidagi silliq o‘tish. Faqat matematika: bir xil
 * vaqt — bir xil kadr (ko‘rish va eksport mos).
 */

export type Viseme =
  | 'sil' | 'a' | 'e' | 'i' | 'o' | 'oo' | 'u' | 'bmp' | 'fv' | 'sh' | 'sz' | 'tdn' | 'l' | 'r' | 'kg' | 'h';

export interface Segment {
  start: number;
  end: number;
  v: Viseme;
  /** shu bo‘lakdagi ovoz balandligi 0…1; berilmasa 1 */
  loud?: number;
}

export interface Lips {
  /** lablar orasi: 1 — og‘iz kengligining ~34% */
  open: number;
  /** yoyilish (i, e) 0…1 */
  wide: number;
  /** dumaloqlanish (o, o‘, u) 0…1 */
  round: number;
  /** cho‘chchayish (sh, ch, j) 0…1 */
  pucker: number;
  /** pastki lab yuqori tishga tegadi (f, v) 0…1 */
  tuck: number;
  /** lablar to‘liq yopiq (m, b, p) 0…1 */
  close: number;
  /** til uchi ko‘tarilishi 0…1 */
  tongue: number;
}

const rest: Lips = { open: 0, wide: 0, round: 0, pucker: 0, tuck: 0, close: 0, tongue: 0 };
const shape = (s: Partial<Lips>): Lips => ({ ...rest, ...s });

export const SHAPES: Record<Viseme, Lips> = {
  sil: shape({}),
  a: shape({ open: 1, wide: 0.15 }),
  e: shape({ open: 0.55, wide: 0.6 }),
  i: shape({ open: 0.3, wide: 0.9, tongue: 0.15 }),
  o: shape({ open: 0.65, round: 0.75 }),
  oo: shape({ open: 0.45, round: 0.9 }),
  u: shape({ open: 0.3, round: 1 }),
  bmp: shape({ close: 1 }),
  fv: shape({ open: 0.18, wide: 0.1, tuck: 1 }),
  sh: shape({ open: 0.22, round: 0.3, pucker: 1, tongue: 0.3 }),
  sz: shape({ open: 0.13, wide: 0.45, tongue: 0.35 }),
  tdn: shape({ open: 0.22, wide: 0.2, tongue: 0.85 }),
  l: shape({ open: 0.38, wide: 0.1, tongue: 1 }),
  r: shape({ open: 0.3, round: 0.1, tongue: 0.6 }),
  kg: shape({ open: 0.38 }),
  h: shape({ open: 0.42 }),
};

const FRAME = 1 / 30;
/** bir shakldan ikkinchisiga o‘tish: 2,5 kadr */
export const BLEND = 2.5 * FRAME;
/** og‘iz tovushdan 2 kadr oldin ocha boshlaydi (o‘tishning yarmi BLEND ichida) */
export const LEAD = 2 * FRAME - BLEND / 2;

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Qisqa tovush ham kamida bitta kadrda to‘liq ko‘rinsin: 1 — bo‘lak ichida. */
function hold(s: Segment, t: number): number {
  const half = Math.max((s.end - s.start) / 2, 0.022);
  const away = Math.abs(t - (s.start + s.end) / 2) - half;
  return smooth(1 - away / 0.045);
}

const KEYS = Object.keys(rest) as (keyof Lips)[];

/** `track` — boshlanishi bo‘yicha tartiblangan bo‘laklar. */
export function lipsAt(track: readonly Segment[], time: number): Lips & { voice: number } {
  const t = time + LEAD;
  const out = { ...rest };
  let close = 0;
  let tuck = 0;
  let round = 0;
  let pucker = 0;
  let voice = 0;
  /** o‘tish chegarasi: ikki qo‘shni bo‘lak ulushi yig‘indisi 1 */
  const edge = (x: number) => smooth((t - x) / BLEND + 0.5);

  for (const s of track) {
    if (s.start > t + BLEND) break;
    if (s.end < t - BLEND) continue;
    const w = Math.max(0, edge(s.start) - edge(s.end));
    const target = SHAPES[s.v] ?? SHAPES.sil;
    // ochilish ovoz balandligiga bog‘liq: past ovoz — kichik, baland — katta
    const gain = 0.35 + 0.75 * (s.loud ?? 0.85);
    voice += w;
    for (const k of KEYS) out[k] += target[k] * w * (k === 'open' ? gain : 1);
    if (s.v === 'bmp') close = Math.max(close, hold(s, t));
    if (s.v === 'fv') tuck = Math.max(tuck, hold(s, t));
    if (target.round >= 0.5) round = Math.max(round, target.round * 0.85 * hold(s, t));
    if (target.pucker) pucker = Math.max(pucker, 0.85 * hold(s, t));
  }

  out.open = Math.min(1, out.open);
  out.round = Math.max(out.round, round);
  out.pucker = Math.max(out.pucker, pucker);
  out.tuck = Math.max(out.tuck, tuck);
  // f, v: pastki lab yuqori tishda — og‘iz deyarli yumuq
  out.open += (SHAPES.fv.open - out.open) * tuck;
  out.round *= 1 - tuck;
  out.pucker *= 1 - tuck;
  // m, b, p: lablar to‘liq yopiladi
  out.close = close;
  for (const k of ['open', 'round', 'pucker', 'tuck'] as const) out[k] *= 1 - close;
  out.wide *= 1 - 0.6 * close;
  // voice: shu paytda tovush bormi (0 — pauza)
  return { ...out, voice: Math.min(1, voice) };
}
