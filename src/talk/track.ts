/** Ovoz balandligi va so‘zlar → [{start, end, v}]. Toza funksiyalar. */
import type { MimikaSegment, MimikaSound } from '../../portret/src/mouth/mimika.js';
import { autoThreshold, envelope } from '../audio/analyze';
import { wordSounds } from './letters';

/** balandlik qadami, soniya */
export const STEP = 0.01;
/** shundan qisqa uzilish pauza emas (portlovchi tovush oldidagi jimlik) */
const MIN_PAUSE = 0.1;
/** bundan qisqa ovoz — shiqillash («A» kabi qisqa so‘z tushib qolmasligi uchun kichik) */
const MIN_VOICE = 0.03;

export interface Voice {
  /** har 10 ms balandligi, dBFS */
  env: Float32Array;
  threshold: number;
  peak: number;
}

export function analyzeVoice(samples: Float32Array, rate: number): Voice {
  const env = envelope(samples, rate, STEP);
  const sorted = env.slice().sort();
  return { env, threshold: autoThreshold(env), peak: sorted[Math.floor(sorted.length * 0.95)] ?? 0 };
}

/** Faylning t soniyasidagi balandlik, 0…1. */
export function loudAt(v: Voice, t: number): number {
  const db = v.env[Math.floor(t / STEP)] ?? -100;
  return Math.max(0, Math.min(1, (db - v.threshold) / Math.max(1, v.peak - v.threshold)));
}

/** [from, to] ichida ovoz bor oraliqlar, fayl vaqtida. */
export function voicedRanges(v: Voice, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const last = Math.min(v.env.length, Math.ceil(to / STEP));
  for (let i = Math.max(0, Math.floor(from / STEP)); i < last; i++) {
    if (v.env[i] <= v.threshold) continue;
    const a = Math.max(from, i * STEP);
    while (i + 1 < last && v.env[i + 1] > v.threshold) i++;
    const b = Math.min(to, (i + 1) * STEP);
    const prev = out.at(-1);
    if (prev && a - prev[1] < MIN_PAUSE) prev[1] = b;
    else out.push([a, b]);
  }
  return out.filter(([a, b]) => b - a >= MIN_VOICE);
}

export interface Spread {
  /** ovozli bo‘laklar, vaqt bo‘yicha; orasi — pauza */
  segments: MimikaSegment[];
  /** har bir so‘zning boshlanishi */
  wordStarts: number[];
}

/** pauza so‘z chegarasiga shuncha yaqin bo‘lsa, ikkalasi ustma-ust qo‘yiladi, soniya */
const SNAP = 0.5;
/** tinish belgisidan keyin pauza kutiladi */
const SNAP_PUNCT = 1;
/** subtitr yo‘q bo‘lganda: taxminiy bo‘g‘inlar */
const FILLER: MimikaSound[] = ['e', 'tdn', 'a', 'sz'];
const FILLER_RATE = 11;

/**
 * So‘zlarni ovozli oraliqlarga tovushlar (harflar) soniga qarab taqsimlaydi.
 * Pauza yaqinidagi so‘z chegarasi pauzaga «yopishadi», so‘z ikkiga bo‘linmaydi.
 */
export function spread(words: string[], ranges: [number, number][]): Spread {
  const voiced = ranges.reduce((s, [a, b]) => s + b - a, 0);
  if (!voiced) return { segments: [], wordStarts: [] };

  let sounds = words.map(wordSounds);
  const known = sounds.some((s) => s.length);
  if (!known) {
    sounds = [Array.from({ length: Math.max(1, Math.round(voiced * FILLER_RATE)) }, (_, i) => FILLER[i % FILLER.length])];
  }
  const total = sounds.reduce((n, s) => n + s.length, 0);

  // tayanch nuqtalar: [ovozli vaqt, tovush tartib raqami]
  const anchors: [number, number][] = [[0, 0]];
  const ends: number[] = [];
  sounds.reduce((n, s) => (ends.push(n + s.length), n + s.length), 0);
  let at = 0;
  for (const [a, b] of ranges.slice(0, -1)) {
    at += b - a;
    let best = 0;
    let cost = 1;
    for (let k = 0; k < ends.length - 1; k++) {
      if (ends[k] <= anchors.at(-1)![1] || ends[k] >= total) continue;
      const limit = /[.!?…,;:]$/.test(words[k]) ? SNAP_PUNCT : SNAP;
      const c = Math.abs((ends[k] / total) * voiced - at) / limit;
      if (c < cost) {
        cost = c;
        best = ends[k];
      }
    }
    if (best) anchors.push([at, best]);
  }
  anchors.push([voiced, total]);

  /** tovush tartib raqami → ovozli vaqt */
  const position = (n: number) => {
    const i = Math.max(1, anchors.findIndex(([, w]) => w >= n));
    const [p0, w0] = anchors[i - 1];
    const [p1, w1] = anchors[i];
    return p0 + ((p1 - p0) * (n - w0)) / Math.max(1e-9, w1 - w0);
  };

  const segments: MimikaSegment[] = [];
  const wordStarts: number[] = [];
  let n = 0;
  for (const word of sounds) {
    let start: number | null = null;
    for (const v of word) {
      const from = position(n);
      const to = position(++n);
      let offset = 0;
      for (const [a, b] of ranges) {
        const lo = Math.max(from, offset);
        const hi = Math.min(to, offset + b - a);
        if (hi - lo > 0.005) {
          segments.push({ start: a + lo - offset, end: a + hi - offset, v });
          start ??= a + lo - offset;
        }
        offset += b - a;
      }
    }
    // tovushsiz so‘z (masalan «—») keyingisi boshlanadigan joyda
    wordStarts.push(start ?? segments.at(-1)?.end ?? ranges[0][0]);
  }
  return { segments, wordStarts: known ? wordStarts : [] };
}

/** Bo‘laklar orasini va [from, to] chetlarini «sil» bilan to‘ldiradi. */
export function withPauses(segments: MimikaSegment[], from: number, to: number): MimikaSegment[] {
  const out: MimikaSegment[] = [];
  let at = from;
  for (const s of segments) {
    if (s.start - at > 0.02) out.push({ start: at, end: s.start, v: 'sil' });
    out.push(s);
    at = s.end;
  }
  if (to - at > 0.02) out.push({ start: at, end: to, v: 'sil' });
  return out;
}
