/**
 * Mimika.js ulanishi: vaqt chizig‘idagi tovushlar → og‘iz shakli, ★ so‘zlar → yuz.
 * Hammasi vaqtning sof funksiyasi, shuning uchun ko‘rinish va eksport bir xil.
 */
import './mimika.js';
import type { MimikaFace, MimikaSegment, MimikaSound } from './mimika.js';
import { smooth } from '../anim/pose';
import type { WordInfo } from '../speech/align';
import { mouthAt, type MouthShape, type TimedPhone, type Viseme } from '../speech/visemes';

const SOUND: Record<Viseme, MimikaSound> = {
  SIL: 'sil', A: 'a', E: 'e', I: 'i', O: 'o', OO: 'o', U: 'u', MBP: 'bmp', FV: 'fv', L: 'l',
  TDN: 'tdn', R: 'tdn', SZ: 'sz', SH: 'sz', KG: 'kg', NG: 'kg', QX: 'kg', H: 'kg', Y: 'i',
};

/** shundan uzun uzilish "sil" bo‘lagi bo‘ladi (visemes.speakingAt bilan bir xil chegara) */
const PAUSE = 0.06;

/** Tovushlar (boshlanishi bo‘yicha tartiblangan) → Mimika bo‘laklari. */
export function mouthTrack(phones: TimedPhone[]): MimikaSegment[] {
  const track: MimikaSegment[] = [];
  let prev = 0;
  for (const p of phones) {
    if (p.start - prev > PAUSE) track.push({ start: prev, end: p.start, v: 'sil' });
    track.push({ start: p.start, end: p.end, v: SOUND[p.viseme] ?? 'sil' });
    prev = Math.max(prev, p.end);
  }
  return track;
}

export interface Stress {
  /** ★ so‘zning boshlanishi, s */
  t: number;
  /** urg‘u kuchi 0..1 (ovoz balandligidan topilgan ★ kuchsizroq bo‘ladi) */
  strength: number;
}

/** ★ belgili so‘zlarning boshlanish vaqtlari, tartiblangan. */
export function stressTimes(phones: TimedPhone[], words: WordInfo[]): Stress[] {
  const start = new Map<number, number>();
  for (const p of phones) {
    if (!((words[p.word]?.emphasis ?? 0) > 0)) continue;
    start.set(p.word, Math.min(start.get(p.word) ?? Infinity, p.start));
  }
  return [...start].map(([w, t]) => ({ t, strength: words[w].emphasis })).sort((a, b) => a.t - b.t);
}

/**
 * Jag‘ ochilishi: deform() da open = 1.15 → lablar orasi 0.29 IOD, ya’ni og‘iz
 * kengligining ~34%. Undan kattasi iyak ostidagi terini cho‘zib buzadi.
 */
const OPEN = 1.15;

/** Ovoz balandligi (energiya 0..1) → Mimika "loud" (visemes.mouthAt dagi egri chiziq). */
export const loudness = (energy: number) => smooth((energy - 0.3) / 0.65);

/**
 * t vaqtdagi og‘iz shakli. Ochilish, kenglik va til — Mimika.mouthAt dan;
 * M/B/P ning to‘liq yopilishi va F/V da pastki labning tishga tegishi esa
 * visemes.mouthAt qoidalaridan (har bir 30 kadr/s kadrida kafolatlangan).
 */
export function speechMouth(phones: TimedPhone[], t: number, energy: number): MouthShape {
  const shape = mouthAt(phones, t, energy);
  const m = Mimika.mouthAt(t, mouthTrack(phones), loudness(energy));
  shape.open = m.open * OPEN;
  shape.wide = m.wide;
  // o, u: lablar dumaloqlashib oldinga chiqadi (F/V da emas)
  shape.round = Math.min(1, Math.max(0, -m.wide * 1.15)) * (1 - shape.tuck);
  shape.tongue = m.tongue;
  return shape;
}

/**
 * Yuz harakatlari. Mimika.faceAt urg‘u kuchini bilmaydi, shuning uchun har bir ★
 * alohida hisoblanib kuchiga ko‘paytiriladi; headY ga irg‘ash (brow × 1.2)
 * mimika.js dagidek qo‘shiladi.
 */
export function faceAt(t: number, stresses: Stress[], duration: number): MimikaFace {
  const f = Mimika.faceAt(t, [], duration);
  let brow = 0;
  for (const s of stresses) {
    if (Math.abs(t - s.t) < 1.5) brow = Math.max(brow, Mimika.faceAt(t, [s.t], duration).brow * s.strength);
  }
  return { ...f, brow, headY: f.headY + brow * 1.2, eyeX: eyeAt(t) };
}

/** Qorachiq: mimika.js uni sakrab almashtiradi — o‘tish 60 ms ga yoyiladi. */
export function eyeAt(t: number): number {
  let eye = 0;
  for (const dt of [0, 0.02, 0.04, 0.06]) eye += Mimika.faceAt(Math.max(0, t - dt), [], Infinity).eyeX / 4;
  return eye;
}
