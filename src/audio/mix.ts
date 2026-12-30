/**
 * Ovoz aralashtirish: toza funksiyalar. Ko‘rish va eksport shu bitta hisobdan
 * foydalanadi, shuning uchun eshitilgani bilan faylga yozilgani bir xil.
 */

import { CEILING, masterFor, masterGain, meter, type Master } from './loudness';

export interface MixItem {
  left: Float32Array;
  right: Float32Array;
  /** vaqt chizig‘idagi boshlanish, namunada */
  start: number;
  length: number;
  /** manbadagi boshlanish */
  offset: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  music: boolean;
  /** motion ovoz effekti: musiqani pasaytirishga ta’sir qilmaydi */
  sfx?: boolean;
}

export interface Mix {
  items: MixItem[];
  /** musiqa uchun pasaytirish egri chizig‘i, har HOP namunada bitta qiymat */
  duck: Float32Array | null;
  length: number;
  /** yakuniy balandlik (−14 LUFS, −1 dB); yo‘q bo‘lsa faqat yumshoq cheklagich */
  master?: Master;
}

export const HOP = 480; // 10 ms @ 48 kHz

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-7));

/** Jim joylar hisobga olinmagan o‘rtacha balandlik (RMS). */
export function activeLevel(data: Float32Array, from = 0, to = data.length): number {
  const window = 960;
  let sum = 0;
  let count = 0;
  for (let at = Math.max(0, from); at < Math.min(to, data.length); at += window) {
    const end = Math.min(at + window, data.length);
    let e = 0;
    for (let i = at; i < end; i++) e += data[i] * data[i];
    e /= end - at;
    if (e > 1e-5) { // −50 dBFS dan baland
      sum += e;
      count++;
    }
  }
  return count ? Math.sqrt(sum / count) : 0;
}

/** Balandlikni maqsadga keltiruvchi koeffitsiyent (chegaralangan). */
export function normalizeGain(level: number, targetDb: number): number {
  if (level <= 0) return 1;
  return Math.max(0.25, Math.min(6, 10 ** ((targetDb - db(level)) / 20)));
}

function sourceIndex(item: MixItem, i: number): number {
  const at = item.offset + i;
  if (at < item.left.length) return at;
  if (!item.loop) return -1;
  const span = item.left.length - item.offset;
  return span > 0 ? item.offset + (i % span) : -1;
}

/** Nutq bor joylarda musiqani pasaytirish egri chizig‘ini quradi. */
export function buildDuck(items: MixItem[], length: number, duckDb: number): Float32Array {
  const windows = Math.ceil(length / HOP) + 1;
  const energy = new Float32Array(windows);
  for (const item of items) {
    if (item.music || item.sfx || !item.gain) continue;
    const end = Math.min(item.length, length - item.start);
    for (let i = 0; i < end; i += 4) {
      const s = sourceIndex(item, i);
      if (s < 0) break;
      const v = item.left[s] * item.gain;
      energy[Math.floor((item.start + i) / HOP)] += (v * v) / (HOP / 4);
    }
  }
  const speaking = new Uint8Array(windows);
  const ahead = 15;  // 150 ms oldin pasayishni boshlaydi
  const hold = 40;   // 400 ms gacha pauzada ko‘tarilmaydi
  for (let i = 0; i < windows; i++) {
    if (energy[i] > 6e-5) speaking.fill(1, Math.max(0, i - ahead), Math.min(windows, i + hold));
  }
  const low = 10 ** (-duckDb / 20);
  const duck = new Float32Array(windows);
  let gain = speaking[0] ? low : 1;
  for (let i = 0; i < windows; i++) {
    const target = speaking[i] ? low : 1;
    // pasayish tez (~120 ms), qaytish sekin (~500 ms)
    gain += (target - gain) * (target < gain ? 0.15 : 0.04);
    duck[i] = gain;
  }
  return duck;
}

/** Balandlik 0,89 dan oshsa yumshoq cheklaydi: qirqilish bo‘lmaydi. */
export function limit(v: number): number {
  const a = Math.abs(v);
  if (a <= 0.89) return v;
  return Math.sign(v) * (0.89 + 0.1 * Math.tanh((a - 0.89) / 0.1));
}

/** ovozlar yig‘indisi, hali cheklanmagan */
function sum(mix: Mix, from: number, length: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (const item of mix.items) {
    const first = Math.max(0, from - item.start);
    const last = Math.min(item.length, from + length - item.start);
    for (let i = first; i < last; i++) {
      const s = sourceIndex(item, i);
      if (s < 0) break;
      let gain = item.gain;
      if (i < item.fadeIn) gain *= i / item.fadeIn;
      if (item.length - i < item.fadeOut) gain *= (item.length - i) / item.fadeOut;
      const out = item.start + i - from;
      if (item.music && mix.duck) {
        const pos = (item.start + i) / HOP;
        const k = Math.floor(pos);
        const a = mix.duck[k] ?? 1;
        gain *= a + ((mix.duck[k + 1] ?? a) - a) * (pos - k);
      }
      left[out] += item.left[s] * gain;
      right[out] += item.right[s] * gain;
    }
  }
  return [left, right];
}

export function renderMix(mix: Mix, from: number, length: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const [left, right] = sum(mix, from, length);
  const { master } = mix;
  for (let i = 0; i < length; i++) {
    if (master) {
      const gain = masterGain(master, from + i);
      left[i] = Math.max(-CEILING, Math.min(CEILING, left[i] * gain));
      right[i] = Math.max(-CEILING, Math.min(CEILING, right[i] * gain));
    } else {
      left[i] = limit(left[i]);
      right[i] = limit(right[i]);
    }
  }
  return [left, right];
}

/** Butun miksni bir marta o‘lchab, yakuniy balandlikni hisoblaydi (bo‘lak-bo‘lak). */
export function measureMaster(mix: Mix): Master {
  const counter = meter();
  const chunk = 48_000;
  for (let from = 0; from < mix.length; from += chunk) counter.add(...sum(mix, from, Math.min(chunk, mix.length - from)));
  return masterFor(counter.done());
}
