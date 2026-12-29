/**
 * Tabiiy harakatlar. Hammasi vaqtning sof funksiyasi (urug‘li tasodif),
 * shuning uchun ko‘rish va eksport bir xil chiqadi.
 */
import type { WordInfo } from '../speech/align';
import type { TimedPhone } from '../speech/visemes';
import { smooth, type Pose } from './pose';

export interface MotionSettings {
  blink: number;
  gaze: number;
  breath: number;
  sway: number;
  nod: number;
  brow: number;
}

export const MOTION_ITEMS: { id: keyof MotionSettings; label: string }[] = [
  { id: 'blink', label: 'Ko‘z yumish (tezligi)' },
  { id: 'gaze', label: 'Qarashning mayda siljishi' },
  { id: 'breath', label: 'Nafas olish' },
  { id: 'sway', label: 'Boshning sokin tebranishi' },
  { id: 'nod', label: 'Urg‘uda bosh irg‘ash' },
  { id: 'brow', label: 'Urg‘uda qosh ko‘tarish' },
];

export const defaultMotion = (): MotionSettings => ({ blink: 1, gaze: 1, breath: 1, sway: 0.6, nod: 1, brow: 1 });

export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HORIZON = 900; // soniya

export class Motion {
  private blinkGaps: number[] = [];
  private saccades: { t: number; x: number; y: number }[] = [{ t: 0, x: 0, y: 0 }];
  private cache: { rate: number; times: number[] } = { rate: -1, times: [] };

  constructor(seed = 1) {
    const rb = random(seed);
    for (let t = 0; t < HORIZON; ) {
      // ba’zan ketma-ket ikki marta
      const gap = rb() < 0.12 ? 0.32 : 2 + rb() * 3.4;
      this.blinkGaps.push(gap);
      t += gap;
    }
    const rg = random(seed + 1);
    for (let t = 0.6; t < HORIZON; t += 0.5 + rg() * 1.5) {
      // ko‘pincha kameraga qaraydi
      const away = rg() < 0.45;
      this.saccades.push({ t, x: away ? (rg() - 0.5) * 0.6 : (rg() - 0.5) * 0.1, y: away ? (rg() - 0.5) * 0.3 : 0 });
    }
  }

  /** 0 — ochiq, 1 — yopiq */
  blink(t: number, rate: number): number {
    if (rate <= 0) return 0;
    if (this.cache.rate !== rate) {
      const times: number[] = [];
      let at = 0.4;
      for (const gap of this.blinkGaps) times.push((at += gap < 0.5 ? gap : gap / rate));
      this.cache = { rate, times };
    }
    for (const at of this.cache.times) {
      const x = t - at;
      if (x < 0) break;
      if (x < 0.07) return smooth(x / 0.07);
      if (x < 0.1) return 1;
      if (x < 0.21) return 1 - smooth((x - 0.1) / 0.11);
    }
    return 0;
  }

  gaze(t: number): { x: number; y: number } {
    let i = 0;
    while (i + 1 < this.saccades.length && this.saccades[i + 1].t <= t) i++;
    const now = this.saccades[i];
    const before = this.saccades[Math.max(0, i - 1)];
    const w = smooth((t - now.t) / 0.06);
    return { x: before.x + (now.x - before.x) * w, y: before.y + (now.y - before.y) * w };
  }

  /** Mimika ustiga tabiiy harakatlarni qo‘shadi. */
  apply(t: number, pose: Pose, set: MotionSettings, phones: TimedPhone[], words: WordInfo[]): { pose: Pose; blink: number } {
    const out = { ...pose };
    const gaze = this.gaze(t);
    out.gazeX += gaze.x * set.gaze;
    out.gazeY += gaze.y * set.gaze;

    const breath = Math.sin((t * Math.PI * 2) / 4.1);
    out.headShift += breath * 0.3 * set.breath;
    out.nostrilFlare += Math.max(0, breath) * 0.12 * set.breath;

    out.headTurn += (Math.sin(t * 0.73) * 0.6 + Math.sin(t * 1.9 + 1) * 0.4) * 0.16 * set.sway;
    out.headNod += (Math.sin(t * 0.91 + 2) * 0.6 + Math.sin(t * 2.3) * 0.4) * 0.11 * set.sway;
    out.headTilt += (Math.sin(t * 0.53 + 4) * 0.7 + Math.sin(t * 1.37) * 0.3) * 0.15 * set.sway;

    let nod = 0;
    let brow = 0;
    for (const p of emphasisPoints(phones, words)) {
      const x = t - p.t;
      if (x < -0.3 || x > 0.8) continue;
      // irg‘ash: tez pastga, sekin qaytish
      const n = (x + 0.12) / 0.2;
      if (n > 0) nod = Math.max(nod, n * Math.exp(1 - n) * p.strength);
      const b = x < 0.05 ? smooth((x + 0.22) / 0.27) : 1 - smooth((x - 0.25) / 0.45);
      brow = Math.max(brow, b * p.strength);
    }
    out.headNod += nod * 0.55 * set.nod;
    out.browL += brow * 0.45 * set.brow;
    out.browR += brow * 0.45 * set.brow;

    return { pose: out, blink: this.blink(t, set.blink) };
  }
}

/** Urg‘uli so‘zning oxirgi unlisi — irg‘ash shu paytga to‘g‘ri keladi. */
export function emphasisPoints(phones: TimedPhone[], words: WordInfo[]): { t: number; strength: number }[] {
  const out: { t: number; strength: number }[] = [];
  words.forEach((w, i) => {
    if (w.emphasis <= 0) return;
    const own = phones.filter((p) => p.word === i);
    if (!own.length) return;
    const vowels = own.filter((p) => ['A', 'E', 'I', 'O', 'OO', 'U'].includes(p.viseme));
    const at = vowels[vowels.length - 1] ?? own[0];
    out.push({ t: (at.start + at.end) / 2, strength: w.emphasis });
  });
  return out;
}
