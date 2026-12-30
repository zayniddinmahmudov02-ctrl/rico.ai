/** Ssenariyni sahnalarga bo‘lish va sahnalardan vaqt chizig‘ini qurish. Toza funksiyalar. */
import { speechRanges } from '../audio/analyze';
import { defaultColor, uid, type Asset, type Keyframe, type Mood, type Project, type Word } from '../core/types';
import { distribute, groupWords } from './captions';
import { normalizeForSpeech } from './uznum';

/** ovoz modeli chiqaradigan chastota */
export const VOICE_RATE = 24000;
/** sahna boshida ovozdan oldingi va oxiridan keyingi pauza */
const LEAD = 0.3;
const TAIL = 0.45;
/** gaplar orasidagi pauza */
const GAP = 0.25;
const TRANSITION = 0.4;
const MIN_SCENE = 2;
const SCENE_CHARS = 120;

const spoken = (s: string) => /[\p{L}\p{N}]/u.test(s);

export function splitSentences(text: string): string[] {
  return text.replace(/\s+/g, ' ').split(/(?<=[.!?…]["»”]?) /).map((s) => s.trim()).filter(spoken);
}

/**
 * Bo‘sh qator — yangi sahna. Bo‘sh qator bo‘lmasa har qator bitta sahna;
 * yaxlit matn esa 1–2 gapdan iborat sahnalarga bo‘linadi.
 */
export function splitScenes(text: string): string[] {
  const clean = text.replace(/\r/g, '').trim();
  let blocks = clean.split(/\n\s*\n/);
  if (blocks.length === 1) blocks = clean.split('\n');
  if (blocks.length > 1) return blocks.map((b) => b.replace(/\s+/g, ' ').trim()).filter(spoken);
  const scenes: string[] = [];
  for (const sentence of splitSentences(clean)) {
    const last = scenes.at(-1);
    if (last && last.length + 1 + sentence.length <= SCENE_CHARS) scenes[scenes.length - 1] = `${last} ${sentence}`;
    else scenes.push(sentence);
  }
  return scenes;
}

/** ovoz modelining taxminiy tezligi: soniyasiga belgi (30 soniyalik reklamada o‘lchangan) */
const CHARS_PER_SECOND = 16;
/** har gapga qo‘shiladigan pauza: gaplar va kliplar orasidagi jimlik */
const PAUSE = 0.3;

/** Ovozga o‘qiladigan gaplar (raqamlar so‘zga aylangan) taxminan necha soniya chiqadi. */
export function estimateSeconds(sentences: string[]): number {
  return sentences.reduce((sum, s) => sum + (s ? s.length / CHARS_PER_SECOND + PAUSE : 0), 0);
}

/** Matn kattaligiga qarab kliplar soni chegarasi: 20 soniyagacha 3 ta, 30 gacha 4 ta, uzunrog‘ida 6 ta. */
export const maxClips = (seconds: number) => (seconds <= 20 ? 3 : seconds <= 30 ? 4 : 6);

/**
 * Ketma-ket bo‘laklarni `count` ta, uzunligi iloji boricha teng guruhga ajratadi.
 * Qaytadi: har guruhning [boshi, oxiri) indekslari.
 */
export function balance(lengths: number[], count: number): [number, number][] {
  const n = lengths.length;
  const k = Math.min(count, n);
  if (!k) return [];
  const sums = [0];
  for (const length of lengths) sums.push(sums[sums.length - 1] + length);
  // cost[g][i] — birinchi i bo‘lakni g guruhga bo‘lishda uzunliklar kvadratlari yig‘indisining eng kichigi
  const cost = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(0));
  cost[0][0] = 0;
  for (let g = 1; g <= k; g++) {
    for (let i = g; i <= n; i++) {
      for (let j = g - 1; j < i; j++) {
        const value = cost[g - 1][j] + (sums[i] - sums[j]) ** 2;
        if (value < cost[g][i]) [cost[g][i], from[g][i]] = [value, j];
      }
    }
  }
  const out: [number, number][] = [];
  for (let g = k, i = n; g > 0; i = from[g][i], g--) out.unshift([from[g][i], i]);
  return out;
}

/** bosh va oxiridagi jimlikni olib tashlaydi */
export function trimSilence(audio: Float32Array, rate = VOICE_RATE): Float32Array {
  const ranges = speechRanges(audio, rate, 0, audio.length / rate, { thresholdDb: -45, minSilence: 60, padding: 0.04 });
  if (!ranges.length) return audio;
  return audio.subarray(Math.round(ranges[0][0] * rate), Math.round(ranges.at(-1)![1] * rate));
}

/** so‘z aytilishining taxminiy uzunligi: raqamlar so‘zga aylangan holda, tinish belgisida pauza */
const weight = (word: string) => normalizeForSpeech(word).length + 1 + (/[,;:—]$/.test(word) ? 4 : 0);

export interface Narration {
  samples: Float32Array;
  /** vaqtlar `samples` boshidan */
  words: Word[];
  /** har gapning boshlanishi, soniya */
  starts: number[];
  /** har gapning jimligi kesilgan ovozi */
  parts: Float32Array[];
}

/**
 * Sahna gaplarining ovozini birlashtiradi va so‘z vaqtlarini hisoblaydi. `pause` —
 * gapdan keyingi jimlik; `trimmed` — chetdagi jimlik allaqachon kesilgan.
 */
export function assemble(
  sentences: { text: string; audio: Float32Array; pause?: number }[], rate = VOICE_RATE, trimmed = false,
): Narration {
  const parts = sentences.map((s) => ({ ...s, audio: trimmed ? s.audio : trimSilence(s.audio, rate) }));
  const gaps = parts.map((p, i) => (i + 1 < parts.length ? Math.round((p.pause ?? GAP) * rate) : 0));
  const samples = new Float32Array(parts.reduce((n, p, i) => n + p.audio.length + gaps[i], 0));
  const words: Word[] = [];
  const starts: number[] = [];
  let at = 0;
  parts.forEach((part, i) => {
    starts.push(at / rate);
    samples.set(part.audio, at);
    words.push(...distribute(part.text, at / rate, (at + part.audio.length) / rate, weight));
    at += part.audio.length + gaps[i];
  });
  return { samples, words, starts, parts: parts.map((p) => p.audio) };
}

export interface BuiltScene {
  /** kadrda turadigan rasm yoki video */
  media: Asset;
  voice: Asset;
  words: Word[];
  /** yuz ifodasi; `at` — ovoz boshidan, soniya */
  mood?: Mood[];
  /** ovozgacha jimlik va kadr davomiyligi; berilmasa odatdagi sahna */
  lead?: number;
  duration?: number;
  /** kadr o‘lchami (sekin zoom); berilsa kadrlar orasida keskin almashinuv bo‘ladi */
  keys?: Keyframe[];
}

/** AI yaratgan fayllar: almashtirilganda kutubxonada to‘planib qolmasin */
export const GENERATED = /^ai-(ovoz|fon|taqdimotchi|slayd|musiqa)-/;

/** Videoda AI yaratgan taqdimotchi yoki AI ovoz bormi: bo‘lsa, «AI taqdimotchi» belgisi qo‘yiladi. */
export function isSynthetic(project: Project): boolean {
  const used = new Set([...project.clips, ...project.audio].map((x) => x.assetId));
  return project.assets.some((a) => used.has(a.id) && /^ai-(ovoz|taqdimotchi)-/.test(a.name));
}

/** fon musiqasi balandligi (nutq paytida yana pasayadi) */
const MUSIC_VOLUME = 0.5;

export function applyScenes(project: Project, scenes: BuiltScene[], replace: boolean, music?: Asset | null): void {
  for (const asset of [...scenes.flatMap((s) => [s.media, s.voice]), ...(music ? [music] : [])]) {
    if (!project.assets.some((a) => a.id === asset.id)) project.assets.push(asset);
  }
  if (replace) {
    project.clips = [];
    project.cues = [];
    project.audio = project.audio.filter((a) => a.role !== 'voice');
    const used = new Set([
      ...scenes.flatMap((s) => [s.media.id, s.voice.id]), ...project.audio.map((a) => a.assetId), project.logo?.assetId, music?.id,
    ]);
    project.assets = project.assets.filter((a) => used.has(a.id) || !GENERATED.test(a.name));
  }

  scenes.forEach(({ media, voice, words, mood, lead = LEAD, duration, keys }) => {
    const id = uid();
    const montage = !!keys;
    project.clips.push({
      id, assetId: media.id, in: 0,
      duration: duration ?? Math.max(MIN_SCENE, lead + voice.duration + TAIL),
      // sahna videosining o‘z ovozi AI ovozga xalaqit bermasin
      volume: 0, fit: montage ? 'cover' : 'auto',
      // har sahnada yaqinlashib-uzoqlashish yo‘q: butun video bitta sekin zoom bilan (render/scene.ts)
      motion: 'none',
      transition: { type: project.clips.length && !montage ? 'fade' : 'none', duration: TRANSITION },
      color: defaultColor(),
      ...(keys ? { keys } : {}),
      // har ifoda o‘z gapi bilan birga
      ...(mood?.length ? { mood: mood.map((m) => ({ ...m, at: m.at + lead })) } : {}),
    });
    project.audio.push({
      id: uid(), assetId: voice.id, role: 'voice', anchor: id, start: lead, in: 0, duration: voice.duration,
      volume: 1, fadeIn: 0, fadeOut: 0, loop: false,
    });
    const timed = words.map((w) => ({ text: w.text, start: w.start + lead, end: w.end + lead }));
    for (const group of groupWords(timed)) project.cues.push({ id: uid(), anchor: id, words: group });
  });

  if (music && !project.audio.some((a) => a.role === 'music')) {
    project.audio.push({
      id: uid(), assetId: music.id, role: 'music', anchor: null, start: 0, in: 0, duration: music.duration,
      volume: MUSIC_VOLUME, fadeIn: 0.5, fadeOut: 1.5, loop: true,
    });
  }
}
