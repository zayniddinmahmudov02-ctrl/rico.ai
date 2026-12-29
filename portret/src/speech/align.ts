/**
 * Matn tovushlarini ovoz vaqtiga taqsimlash (AIsiz):
 *  1) so‘zlar pauzalar orasidagi bo‘laklarga dinamik dasturlash bilan beriladi;
 *  2) har bo‘lak ichida tovush chegaralari balandlik konvertiga moslanadi.
 */
import { HOP, type Analysis } from './audio';
import type { PhoneSpec, Word } from './uzbek';
import type { TimedPhone } from './visemes';

export interface WordInfo {
  text: string;
  /** urg‘u kuchi 0..1 */
  emphasis: number;
  /** so‘zdan keyingi tinish — subtitr qatorini bo‘lishda */
  punct?: ',' | '.';
  /** subtitrdagi yozuv, o‘qilishidan farq qilsa (son: "30%"; davomi — bo‘sh) */
  show?: string;
}

export interface Alignment {
  phones: TimedPhone[];
  words: WordInfo[];
}

const wordWeight = (w: Word) => w.phones.reduce((s, p) => s + p.weight, 0);

/** Pauzalar soni so‘zlardan ko‘p bo‘lsa, eng qisqa pauzalar birlashtiriladi. */
function mergeSegments(segments: [number, number][], max: number): [number, number][] {
  const out = segments.map((s): [number, number] => [s[0], s[1]]);
  while (out.length > max) {
    let best = 1;
    for (let i = 2; i < out.length; i++) {
      if (out[i][0] - out[i - 1][1] < out[best][0] - out[best - 1][1]) best = i;
    }
    out[best - 1][1] = out[best][1];
    out.splice(best, 1);
  }
  return out;
}

/** Har bir bo‘lakka tegishli so‘zlar oralig‘ini topadi. */
function assignWords(words: Word[], segments: [number, number][]): number[] {
  const n = words.length;
  const k = segments.length;
  const weight = words.map(wordWeight);
  const prefix = [0];
  for (const w of weight) prefix.push(prefix[prefix.length - 1] + w);
  const voiced = segments.reduce((s, [a, b]) => s + b - a, 0);
  const perUnit = voiced / prefix[n];

  const cost = Array.from({ length: k + 1 }, () => new Float64Array(n + 1).fill(Infinity));
  const from = Array.from({ length: k + 1 }, () => new Int32Array(n + 1));
  cost[0][0] = 0;
  for (let s = 1; s <= k; s++) {
    const [a, b] = segments[s - 1];
    const expected = (b - a) / perUnit;
    const gap = s < k ? segments[s][0] - b : 0;
    for (let i = s; i <= n - (k - s); i++) {
      // bo‘lak oxiridagi pauza tinish belgisiga mos kelishi kerak
      let boundary = 0;
      if (s < k) {
        const punct = words[i - 1].punct;
        boundary = punct === '.' ? -1.5 : punct === ',' ? -0.8 : 1.2 + Math.min(1, gap) * 5;
      }
      let inner = 0;
      for (let j = i - 1; j >= s - 1; j--) {
        if (j < i - 1) inner += words[j].punct === '.' ? 5 : words[j].punct === ',' ? 1 : 0;
        if (cost[s - 1][j] === Infinity) continue;
        const sum = prefix[i] - prefix[j];
        const d = expected - sum;
        const c = cost[s - 1][j] + (d * d) / (0.35 * sum + 1.5) + boundary + inner;
        if (c < cost[s][i]) {
          cost[s][i] = c;
          from[s][i] = j;
        }
      }
    }
  }
  const ends = new Array<number>(k);
  let i = n;
  for (let s = k; s >= 1; s--) {
    ends[s - 1] = i;
    i = from[s][i];
  }
  return ends;
}

/** Bitta ovozli bo‘lak ichida tovush chegaralari (kadr indekslarida). */
function fitPhones(phones: PhoneSpec[], energy: Float32Array): number[] {
  const n = energy.length;
  const m = phones.length;
  const total = phones.reduce((s, p) => s + p.weight, 0);
  const proportional = () => {
    let acc = 0;
    return phones.map((p) => Math.round(((acc += p.weight) / total) * n));
  };
  if (n < m * 3) return proportional();

  // bo‘lak ichida balandlikni qayta normallashtirish
  let max = 0;
  for (const v of energy) max = Math.max(max, v);
  const env = energy.map((v) => v / Math.max(0.05, max));
  const s1 = new Float64Array(n + 1);
  const s2 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    s1[i + 1] = s1[i] + env[i];
    s2[i + 1] = s2[i] + env[i] * env[i];
  }

  const expected = phones.map((p) => (p.weight / total) * n);
  const minLen = expected.map((d) => Math.max(3, Math.floor(d * 0.45)));
  const maxLen = expected.map((d, i) => Math.max(minLen[i] + 1, Math.ceil(d * 2.1) + 1));
  let cost = new Float64Array(n + 1).fill(Infinity);
  cost[0] = 0;
  const back: Int32Array[] = [];
  for (let i = 0; i < m; i++) {
    const next = new Float64Array(n + 1).fill(Infinity);
    const prev = new Int32Array(n + 1).fill(-1);
    const x = phones[i].energy;
    const d = expected[i];
    for (let e = minLen[i]; e <= n; e++) {
      for (let len = minLen[i]; len <= maxLen[i] && len <= e; len++) {
        const s = e - len;
        if (cost[s] === Infinity) continue;
        const fit = s2[e] - s2[s] - 2 * x * (s1[e] - s1[s]) + len * x * x;
        const dur = (len - d) / d;
        const c = cost[s] + fit + 0.22 * d * dur * dur;
        if (c < next[e]) {
          next[e] = c;
          prev[e] = s;
        }
      }
    }
    cost = next;
    back.push(prev);
  }
  if (cost[n] === Infinity) return proportional();
  const ends = new Array<number>(m);
  let e = n;
  for (let i = m - 1; i >= 0; i--) {
    ends[i] = e;
    e = back[i][e];
  }
  return ends;
}

/** M, B, P va F, V video kadrida ko‘rinishi uchun eng kam davomiylik. */
function ensureClosures(phones: TimedPhone[], min = 0.07) {
  phones.forEach((p, i) => {
    if (p.viseme !== 'MBP' && p.viseme !== 'FV') return;
    let need = min - (p.end - p.start);
    for (const [j, side] of [[i - 1, 'left'], [i + 1, 'right']] as const) {
      const q = phones[j];
      if (need <= 0 || !q) continue;
      const touching = side === 'left' ? Math.abs(q.end - p.start) < 1e-6 : Math.abs(q.start - p.end) < 1e-6;
      if (!touching) continue;
      const take = Math.min(need, Math.max(0, q.end - q.start - 0.04));
      if (side === 'left') {
        q.end -= take;
        p.start -= take;
      } else {
        q.start += take;
        p.end += take;
      }
      need -= take;
    }
  });
}

export function align(words: Word[], analysis: Analysis): Alignment {
  if (!words.length) return { phones: [], words: [] };
  let segments = analysis.segments;
  if (!segments.length) segments = [[0, analysis.duration]];
  segments = mergeSegments(segments, words.length);

  const ends = assignWords(words, segments);
  const phones: TimedPhone[] = [];
  let first = 0;
  segments.forEach(([a, b], s) => {
    const own: { spec: PhoneSpec; word: number }[] = [];
    for (let w = first; w < ends[s]; w++) {
      words[w].phones.forEach((spec, i) => {
        // o‘zbek tilida urg‘u odatda oxirgi bo‘g‘inda
        const last = i === findLastVowel(words[w].phones);
        own.push({ spec: last ? { ...spec, weight: spec.weight * 1.2 } : spec, word: w });
      });
    }
    first = ends[s];
    if (!own.length) return;
    const from = Math.round(a / HOP);
    const to = Math.max(from + 1, Math.min(analysis.energy.length, Math.round(b / HOP)));
    const bounds = fitPhones(own.map((o) => o.spec), analysis.energy.subarray(from, to));
    let prev = a;
    own.forEach((o, i) => {
      const end = i === own.length - 1 ? b : Math.max(prev + 0.012, a + ((b - a) * bounds[i]) / (to - from));
      phones.push({
        id: phones.length + 1, ch: o.spec.ch, viseme: o.spec.viseme,
        start: prev, end: Math.min(b, end), word: o.word,
      });
      prev = Math.min(b, end);
    });
  });
  ensureClosures(phones);

  // Urg‘u: tinish belgisi/ta’kid yoki boshqalardan sezilarli balandroq so‘z
  const loud = words.map((_, w) => {
    const own = phones.filter((p) => p.word === w);
    if (!own.length) return 0;
    const from = Math.floor(own[0].start / HOP);
    const to = Math.min(analysis.energy.length, Math.ceil(own[own.length - 1].end / HOP));
    const top = [...analysis.energy.subarray(from, to)].sort((x, y) => y - x).slice(0, 8);
    return top.reduce((s, v) => s + v, 0) / Math.max(1, top.length);
  });
  const median = [...loud].sort((x, y) => x - y)[Math.floor(loud.length / 2)] ?? 0;
  const info = words.map((w, i): WordInfo => {
    // ovozli bo‘lak topilmagan bo‘lsa, balandlikdan urg‘u chiqarilmaydi
    const byLoudness = analysis.segments.length ? Math.min(1, Math.max(0, (loud[i] - median - 0.035) * 9)) : 0;
    return {
      text: w.text,
      emphasis: Math.round(Math.max(w.emphatic ? 1 : 0, byLoudness) * 100) / 100,
      ...(w.punct ? { punct: w.punct } : {}),
      ...(w.show !== undefined ? { show: w.show } : {}),
    };
  });
  return { phones, words: info };
}

function findLastVowel(phones: PhoneSpec[]): number {
  for (let i = phones.length - 1; i >= 0; i--) if ('AEIOU'.includes(phones[i].viseme[0])) return i;
  return -1;
}
