/**
 * «Aktyorlik» rejasi: ko‘z pirpirashi, nigoh, bosh harakati, nafas va qosh.
 * Reja butun video uchun bir marta tuziladi; har kadr vaqtning sof funksiyasi,
 * shuning uchun ko‘rish va eksport bir xil.
 */
import type { Word } from '../core/types';
import { keywordEmotions, sentencesOf, type TimedMood } from './mood';

interface Blink { t: number }
interface Gaze { t: number; length: number; x: number; y: number }
interface Nod { t: number; depth: number }
interface Tilt { start: number; end: number; angle: number }
interface Brow { t: number; left: number; right: number; hold: number }

export interface ActPlan {
  /** bosh harakatidagi to‘lqinlar fazasi */
  phase: number[];
  blinks: Blink[];
  gazes: Gaze[];
  nods: Nod[];
  tilts: Tilt[];
  brows: Brow[];
}

export interface Act {
  blink: number;
  gazeX: number;
  gazeY: number;
  /** gradus: + o‘ngga, + pastga, + soat strelkasi bo‘yicha */
  yaw: number;
  pitch: number;
  roll: number;
  /** nafas −1…1 */
  breath: number;
  browL: number;
  browR: number;
}

/** qosh shundan tez-tez ko‘tarilmaydi, soniya */
export const BROW_GAP = 3.5;
/** nafas davri, soniya */
export const BREATH = 3.6;
const NOD_GAP = 1.5;

/** takrorlanadigan tasodif (mulberry32) */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ActInput {
  duration: number;
  seed: number;
  moods: readonly TimedMood[];
  /** subtitr so‘zlari, vaqt chizig‘i vaqtida */
  words: readonly Word[];
  /** t vaqtidagi ovoz balandligi 0…1 */
  loud: (t: number) => number;
}

/** Har gapdagi urg‘uli so‘z: kalit so‘z, bo‘lmasa eng baland aytilgani. */
function stressed(words: readonly Word[], loud: (t: number) => number): { t: number; key: boolean }[] {
  return sentencesOf(words).flatMap((s) => {
    const key = s.words.find((w) => keywordEmotions(w.text).some((e) => e !== 'taklif' && e !== 'samimiyat'));
    let best: Word | null = null;
    let level = 0.6;
    for (const w of s.words) {
      let peak = 0;
      for (let t = w.start; t < w.end; t += 0.03) peak = Math.max(peak, loud(t));
      if (peak > level) [best, level] = [w, peak];
    }
    const chosen = key ?? best ?? s.words.find((w) => w.text.includes('!'));
    return chosen ? [{ t: chosen.start, key: !!key }] : [];
  });
}

export function planActing({ duration, seed, moods, words, loud }: ActInput): ActPlan {
  // har bir tur o‘z ketma-ketligidan: matn o‘zgarsa ham ko‘z pirpirashi o‘rnida qoladi
  const [eyes, look, head, brow] = [1, 2, 3, 4].map((k) => random(seed * 31 + k));
  const phase = Array.from({ length: 6 }, () => head() * Math.PI * 2);

  // har 4 soniyada bir marta, tasodifiy joyda; har 8 tadan biri qo‘sh → daqiqasiga 15–18
  const blinks: Blink[] = [];
  let double = 0;
  for (let i = 0; i * 4 < duration; i++) {
    if (i % 8 === 0) double = i + Math.floor(eyes() * 8);
    const t = i * 4 + 0.4 + eyes() * 2.8;
    blinks.push({ t });
    if (i === double) blinks.push({ t: t + 0.32 });
  }

  const gazes: Gaze[] = [];
  for (let t = 1.8 + look() * 2.5; t < duration - 0.8;) {
    const length = 0.3 + look() * 0.3;
    gazes.push({ t, length, x: (look() < 0.5 ? -1 : 1) * (0.55 + look() * 0.45), y: (look() - 0.6) * 0.7 });
    t += length + 3 + look() * 3.5;
  }

  const stresses = stressed(words, loud);
  const nods: Nod[] = [];
  const addNod = (t: number, depth: number) => {
    if (nods.every((n) => Math.abs(n.t - t) >= NOD_GAP)) nods.push({ t, depth });
  };
  // oxirgi chaqiriqdagi irg‘ash boshqasidan ustun
  for (const m of moods) if (m.nod) addNod(m.t + 0.45, 3.2);
  for (const s of stresses) addNod(s.t, s.key ? 2.6 : 1.8);

  const tilts: Tilt[] = sentencesOf(words).filter((s) => /\?["»”)]*$/.test(s.text)).map((s) => ({
    start: s.start, end: s.end, angle: moods.findLast((m) => m.t <= s.start + 0.05)?.emotion === 'savol' ? -2 : 2,
  }));

  // qosh faqat hayrat, savol va urg‘uda; muhimrog‘i avval joy oladi
  const candidates = [
    ...moods.flatMap((m) => {
      const power = Math.min(1, 0.5 + (m.strength ?? 1));
      if (m.emotion === 'hayrat' || m.emotion === 'lol') return [{ t: m.t - 0.1, rank: 3, size: 0.8, spread: 0.2, power, hold: 0.6 }];
      if (m.emotion === 'savol' || m.emotion === 'qiziqish') return [{ t: m.t - 0.1, rank: 2, size: 0.65, spread: 0.3, power, hold: 0.9 }];
      return [];
    }),
    ...stresses.map((s) => ({ t: s.t - 0.08, rank: 1, size: 0.4, spread: 0.3, power: 1, hold: 0.12 })),
  ].sort((a, b) => b.rank - a.rank || a.t - b.t);
  const brows: Brow[] = [];
  for (const c of candidates) {
    if (brows.some((b) => Math.abs(b.t - c.t) < BROW_GAP)) continue;
    // balandlik har safar har xil, bir tomoni biroz pastroq
    const high = (c.size + brow() * c.spread) * c.power;
    const low = high * (0.65 + brow() * 0.2);
    const left = brow() < 0.5;
    brows.push({ t: c.t, left: left ? high : low, right: left ? low : high, hold: c.hold });
  }
  brows.sort((a, b) => a.t - b.t);

  return { phase, blinks, gazes, nods: nods.sort((a, b) => a.t - b.t), tilts, brows };
}

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** tez yumiladi, biroz turadi, sekinroq ochiladi */
const blinkShape = (d: number) => (d < 0 ? 0 : d < 0.07 ? smooth(d / 0.07) : d < 0.11 ? 1 : 1 - smooth((d - 0.11) / 0.13));
const nodShape = (d: number) => (d < 0 ? 0 : d < 0.2 ? smooth(d / 0.2) : 1 - smooth((d - 0.2) / 0.36));
const browShape = (d: number, hold: number) =>
  (d < 0 ? 0 : d < 0.18 ? smooth(d / 0.18) : 1 - smooth((d - 0.18 - hold) / 0.45));

export function actAt(plan: ActPlan, t: number): Act {
  const wave = (hz: number, i: number) => Math.sin(2 * Math.PI * hz * t + plan.phase[i]);
  const act: Act = {
    blink: 0, gazeX: 0, gazeY: 0, browL: 0, browR: 0,
    // bir-biriga karrali bo‘lmagan to‘lqinlar: silliq va takrorlanmaydi (1–3°)
    yaw: 1.5 * wave(0.097, 0) + 0.7 * wave(0.231, 1),
    roll: 0.9 * wave(0.071, 2) + 0.45 * wave(0.177, 3),
    pitch: 0.6 * wave(0.131, 4) + 0.35 * wave(0.293, 5),
    breath: Math.sin((2 * Math.PI * t) / BREATH),
  };
  for (const b of plan.blinks) if (t >= b.t && t < b.t + 0.3) act.blink = Math.max(act.blink, blinkShape(t - b.t));
  for (const g of plan.gazes) {
    if (t < g.t || t > g.t + g.length + 0.1) continue;
    const k = smooth((t - g.t) / 0.08) * (1 - smooth((t - g.t - g.length) / 0.1));
    act.gazeX = g.x * k;
    act.gazeY = g.y * k;
  }
  for (const n of plan.nods) if (t >= n.t && t < n.t + 0.6) act.pitch += n.depth * nodShape(t - n.t);
  for (const q of plan.tilts) act.roll += q.angle * smooth((t - q.start + 0.25) / 0.5) * (1 - smooth((t - q.end) / 0.6));
  for (const b of plan.brows) {
    if (t < b.t || t > b.t + 2) continue;
    const k = browShape(t - b.t, b.hold);
    act.browL = Math.max(act.browL, b.left * k);
    act.browR = Math.max(act.browR, b.right * k);
  }
  return act;
}
