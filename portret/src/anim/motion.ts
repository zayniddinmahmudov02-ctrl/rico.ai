/**
 * Tabiiy harakatlar: Mimika.faceAt (qosh, lab burchaklari, bosh, qorachiq, nafas)
 * va urug‘li pirpirash jadvali. Hammasi vaqtning sof funksiyasi, shuning uchun
 * ko‘rish va eksport bir xil chiqadi.
 */
import { eyeAt, faceAt, stressTimes } from '../mouth/face';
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
  smile: number;
}

export const MOTION_ITEMS: { id: keyof MotionSettings; label: string }[] = [
  { id: 'blink', label: 'Ko‘z yumish (tezligi)' },
  { id: 'gaze', label: 'Qarashning mayda siljishi' },
  { id: 'breath', label: 'Nafas olish' },
  { id: 'sway', label: 'Boshning sokin tebranishi' },
  { id: 'nod', label: 'Urg‘uda bosh irg‘ash' },
  { id: 'brow', label: 'Urg‘uda qosh ko‘tarish' },
  { id: 'smile', label: 'Boshida va oxirida tabassum' },
];

export const defaultMotion = (): MotionSettings => ({ blink: 1, gaze: 1, breath: 1, sway: 1, nod: 1, brow: 1, smile: 1 });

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

/** deform(): headTurn = 1 → 8°, headNod = 1 → 7° */
const TURN_DEG = 8;
const NOD_DEG = 7;

const MOUTH_EXPR = ['smile', 'mouthWidth', 'pucker', 'lipPress', 'jawOpen', 'upperLip', 'lowerLip', 'cheekRaise'] as const;
const BROW_EXPR = ['browL', 'browR', 'browInner', 'browFurrow', 'forehead'] as const;

/**
 * Vaqt chizig‘ida (qo‘lda yoki "Avto mimika" holatida) shu sohaga ifoda berilgan
 * bo‘lsa, u ustun: avtomatik qism 0.15 dan boshlab to‘liq so‘nadi.
 */
const free = (pose: Pose, ids: readonly (keyof Pose)[]) =>
  1 - smooth(Math.max(...ids.map((id) => Math.abs(pose[id]))) / 0.15);

export interface MotionFrame {
  pose: Pose;
  /** 0 — ochiq, 1 — yopiq */
  blink: number;
  /** pose.smile ichidagi avtomatik tabassum — lablarni ochmaydi (pauzada tish ko‘rinmaydi) */
  autoSmile: number;
  /** −1..1 nafas (sozlama bilan) */
  breath: number;
}

export class Motion {
  private blinkGaps: number[] = [];
  private cache: { rate: number; times: number[] } = { rate: -1, times: [] };

  constructor(seed = 1) {
    const rb = random(seed);
    for (let t = 0; t < HORIZON; ) {
      // tasodifiy 2–6 soniyada bir. Mimika.faceAt().blink ishlatilmaydi:
      // u ba’zan 1.3 s da qayta pirpiratadi va tezlik sozlamasini bilmaydi.
      const gap = 2 + rb() * 4;
      this.blinkGaps.push(gap);
      t += gap;
    }
  }

  /** 0 — ochiq, 1 — yopiq */
  blink(t: number, rate: number): number {
    if (rate <= 0) return 0;
    if (this.cache.rate !== rate) {
      const times: number[] = [];
      let at = 0.4;
      for (const gap of this.blinkGaps) times.push((at += gap / rate));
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

  /** Qorachiqning mayda siljishi (Mimika eyeX). */
  gaze(t: number): { x: number; y: number } {
    return { x: eyeAt(t), y: 0 };
  }

  /** Mimika ustiga tabiiy harakatlarni qo‘shadi. */
  apply(
    t: number, pose: Pose, set: MotionSettings, phones: TimedPhone[], words: WordInfo[], duration: number,
  ): MotionFrame {
    const out = { ...pose };
    const f = faceAt(t, stressTimes(phones, words), duration);

    out.gazeX += this.gaze(t).x * set.gaze;

    // nafas: bosh, bo‘yin va yelka chizig‘i biroz ko‘tariladi
    const breath = f.breath * set.breath;
    out.headShift += breath * 0.3;
    out.nostrilFlare += Math.max(0, breath) * 0.12;

    // bosh: Mimika gradusda beradi; headY dagi urg‘u irg‘ashi (brow × 1.2) alohida sozlanadi
    const nod = f.brow * 1.2;
    out.headTurn += (f.headX / TURN_DEG) * set.sway;
    out.headNod += ((f.headY - nod) / NOD_DEG) * set.sway + (nod / NOD_DEG) * set.nod;
    // yonga og‘ish Mimika’da yo‘q — oldingi sokin tebranish qoldi
    out.headTilt += (Math.sin(t * 0.53 + 4) * 0.7 + Math.sin(t * 1.37) * 0.3) * 0.15 * set.sway;

    const brow = f.brow * 0.45 * set.brow * free(pose, BROW_EXPR);
    out.browL += brow;
    out.browR += brow;

    const autoSmile = Math.max(0, f.smile * set.smile * free(pose, MOUTH_EXPR));
    out.smile += autoSmile;

    return { pose: out, blink: this.blink(t, set.blink), autoSmile, breath };
  }
}
