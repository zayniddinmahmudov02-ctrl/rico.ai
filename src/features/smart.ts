/**
 * «Aqlli» amallar: «eee/aaa» tovushlarini topish, qisqa bo‘laklar taklifi va
 * ritmga moslab montaj. Toza funksiyalar.
 */
import { speechRanges } from '../audio/analyze';
import { windowOf } from '../core/speed';
import { windowKeys } from '../core/keys';
import { MIN_CLIP, place } from '../core/timeline';
import type { Asset, Project, Word } from '../core/types';

/** so‘z sifatida yozilgan ortiqcha tovush: «eee», «aaa», «mmm», «hmm», «emm» */
export const isFiller = (word: string): boolean =>
  /^(e{2,}|a{2,}|o{3,}|m{2,}|h+m+|e+m{2,}|a+m{2,}|u+h+)$/i.test(word.replace(/[^\p{L}]/gu, ''));

/** so‘zlar orasidagi ortiqcha tovushlar, so‘z vaqtlarida */
export const fillerWords = (words: Word[]): [number, number][] => words.filter((w) => isFiller(w.text)).map((w) => [w.start, w.end]);

const BANDS = [300, 650, 1100, 1800, 2700, 3800];
const FRAME = 0.02;

/** Har 20 ms uchun balandlik (dB), noldan o‘tishlar va tovush spektri shakli. */
function features(data: Float32Array, rate: number) {
  const size = Math.round(rate * FRAME);
  const count = Math.floor(data.length / size);
  const db = new Float32Array(count);
  const zcr = new Float32Array(count);
  const shape = Array.from({ length: count }, () => new Float32Array(BANDS.length));
  BANDS.forEach((hz, b) => {
    // tor o‘tkazuvchi filtr (RBJ, Q = 2)
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / 4;
    const a0 = 1 + alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < count * size; i++) {
      const x = data[i];
      const y = (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
      [x2, x1, y2, y1] = [x1, x, y1, y];
      shape[Math.floor(i / size)][b] += y * y;
    }
  });
  for (let f = 0; f < count; f++) {
    let energy = 0;
    let crossings = 0;
    for (let i = f * size; i < (f + 1) * size; i++) {
      energy += data[i] * data[i];
      if (i && data[i] >= 0 !== data[i - 1] >= 0) crossings++;
    }
    db[f] = 10 * Math.log10(energy / size + 1e-10);
    zcr[f] = crossings / size;
    const total = shape[f].reduce((s, v) => s + v, 0) || 1;
    for (let b = 0; b < BANDS.length; b++) shape[f][b] /= total;
  }
  return { db, zcr, shape, count };
}

/**
 * Cho‘zilgan bir xil unli («eee», «aaa»): kamida `min` soniya davomida balandlik
 * ham, tovush shakli ham deyarli o‘zgarmaydi. Nutqda bunday uzun tekis joy kam
 * uchraydi, lekin qo‘shiq va cho‘zib aytilgan so‘z ham tushishi mumkin —
 * natija foydalanuvchi tasdig‘idan keyin kesiladi.
 */
export function steadyVowels(data: Float32Array, rate: number, min = 0.45): [number, number][] {
  const { db, zcr, shape, count } = features(data, rate);
  if (!count) return [];
  const sorted = [...db].sort((a, b) => a - b);
  const loud = sorted[Math.floor(count * 0.9)];
  const steady = (i: number, from: number) => {
    let flux = 0;
    let drift = 0;
    for (let b = 0; b < BANDS.length; b++) {
      flux += Math.abs(shape[i][b] - shape[i - 1][b]);
      drift += Math.abs(shape[i][b] - shape[from][b]);
    }
    return db[i] > loud - 22 && db[i] > -45 && zcr[i] < 0.12 && flux < 0.22 && drift < 0.45 && Math.abs(db[i] - db[i - 1]) < 4;
  };
  const out: [number, number][] = [];
  let from = 1;
  for (let i = 2; i <= count; i++) {
    if (i < count && steady(i, from)) continue;
    const length = (i - from) * FRAME;
    if (length >= min && length <= 2.5) out.push([from * FRAME, i * FRAME]);
    from = i;
  }
  return out;
}

export interface Segment {
  start: number;
  end: number;
  /** 0…1: nutq zichligi va jonliligi */
  score: number;
}

/**
 * Uzun yozuvdan qisqa video uchun eng «to‘la» bo‘laklar: boshi va oxiri pauzaga
 * to‘g‘rilanadi, bir-biriga kirmaydi.
 */
export function suggestShorts(data: Float32Array, rate: number, seconds: number, count = 4): Segment[] {
  const total = data.length / rate;
  const speech = speechRanges(data, rate, 0, total, { thresholdDb: null, minSilence: 0.35, padding: 0.1 });
  if (!speech.length) return [];
  const loudness = (a: number, b: number) => {
    let sum = 0;
    let n = 0;
    for (let i = Math.round(a * rate); i < Math.min(data.length, Math.round(b * rate)); i += 16, n++) sum += data[i] * data[i];
    return Math.sqrt(sum / Math.max(1, n));
  };
  const overall = loudness(0, total) || 1;
  const all: Segment[] = [];
  for (const [start] of speech) {
    // boshlanishdan taxminan `seconds` keyingi pauzada tugaydi
    const limit = start + seconds;
    const inside = speech.filter(([a, b]) => a >= start && b <= limit * 1.0 + seconds * 0.15);
    const end = inside.at(-1)?.[1] ?? Math.min(total, limit);
    if (end - start < seconds * 0.6) continue;
    const spoken = speech.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, end) - Math.max(a, start)), 0);
    const energy = Math.min(1.5, loudness(start, end) / overall) / 1.5;
    all.push({ start, end, score: Math.round((0.7 * (spoken / (end - start)) + 0.3 * energy) * 100) / 100 });
  }
  const picked: Segment[] = [];
  for (const s of all.sort((a, b) => b.score - a.score)) {
    if (picked.length >= count) break;
    if (picked.every((p) => s.end <= p.start + 0.5 || s.start >= p.end - 0.5)) picked.push(s);
  }
  return picked.sort((a, b) => a.start - b.start);
}

/**
 * Asosiy yo‘lakdagi kliplar chegarasini ritmga tushiradi: har klip `every` zarba
 * davom etadi (manbasi yetmasa — sig‘adigancha). Qaytaradi: nechta klip moslandi.
 */
export function cutToBeat(project: Project, beats: number[], every: number): number {
  const grid = beats.filter((_, i) => i % every === 0);
  if (grid.length < 2) return 0;
  const assets = new Map<string, Asset>(project.assets.map((a) => [a.id, a]));
  let changed = 0;
  let end = 0;
  for (const clip of project.clips) {
    // o‘tishlar ritmni siljitmasin
    clip.transition = { ...clip.transition, type: 'none' };
    const asset = assets.get(clip.assetId);
    const endless = asset?.kind === 'image' || clip.freeze;
    const next = grid.filter((t) => t > end + Math.max(MIN_CLIP, 0.25));
    if (!next.length) {
      end = place(project.clips).find((p) => p.clip.id === clip.id)!.end;
      continue;
    }
    let target = next[0];
    let length = target - end;
    // qisqa videoni cho‘zib bo‘lmaydi: manbasi yetadigan eng uzoq zarba
    if (!endless && length > clip.duration) {
      const fits = next.filter((t) => t - end <= clip.duration + 1e-6);
      target = fits.at(-1) ?? end + clip.duration;
      length = target - end;
    }
    const before = structuredClone(clip);
    Object.assign(clip, windowOf(before, 0, length));
    if (asset?.kind === 'image') clip.in = before.in;
    clip.keys = windowKeys(before.keys, 0, length);
    end += length;
    changed++;
  }
  return changed;
}
