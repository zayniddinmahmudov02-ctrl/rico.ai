/**
 * Majburiy moslashtirish (forced alignment): matni ma’lum ovozda har bir
 * harfning vaqtini CTC ehtimollaridan topadi (Viterbi). Faqat toza funksiyalar.
 */
import type { LetterTime, Word } from '../core/types';
import { distribute } from '../features/captions';
import { normalizeForSpeech } from '../features/uznum';

/**
 * `tokens[i]` — i-harfga mos lug‘at raqamlari (katta va kichik harf),
 * `blanks` — bo‘sh deb hisoblanadiganlar (CTC blank, probel, tinish belgilari).
 * Natija: har harfning [birinchi kadr, oxirgi kadr + 1]. Kadr yetmasa null.
 */
export function viterbi(
  logProbs: Float32Array, frames: number, size: number, tokens: number[][], blanks: number[],
): [number, number][] | null {
  const n = tokens.length;
  if (!n) return [];
  // holatlar: bo‘sh, 1-harf, bo‘sh, 2-harf, …, bo‘sh
  const states = 2 * n + 1;
  const same = (a: number, b: number) => tokens[a].join() === tokens[b].join();
  let score = new Float64Array(states).fill(-Infinity);
  let next = new Float64Array(states);
  const back = new Uint8Array(frames * states);
  const letter = new Float64Array(n);

  for (let t = 0; t < frames; t++) {
    const row = t * size;
    let blank = -Infinity;
    for (const id of blanks) blank = Math.max(blank, logProbs[row + id]);
    for (let i = 0; i < n; i++) {
      let best = -Infinity;
      for (const id of tokens[i]) best = Math.max(best, logProbs[row + id]);
      letter[i] = best;
    }
    for (let s = 0; s < states; s++) {
      const odd = s % 2 === 1;
      let step = 0;
      let best = t === 0 ? (s < 2 ? 0 : -Infinity) : score[s];
      if (t > 0 && s > 0 && score[s - 1] > best) {
        best = score[s - 1];
        step = 1;
      }
      // harfdan harfga bo‘shliqsiz — faqat harflar har xil bo‘lsa
      if (t > 0 && odd && s > 2 && !same((s - 1) / 2, (s - 3) / 2) && score[s - 2] > best) {
        best = score[s - 2];
        step = 2;
      }
      next[s] = best + (odd ? letter[(s - 1) / 2] : blank);
      back[row / size * states + s] = step;
    }
    [score, next] = [next, score];
  }

  let s = score[states - 1] >= score[states - 2] ? states - 1 : states - 2;
  if (!Number.isFinite(score[s])) return null;
  const spans: [number, number][] = Array.from({ length: n }, () => [-1, -1]);
  for (let t = frames - 1; t >= 0; t--) {
    if (s % 2 === 1) {
      const i = (s - 1) / 2;
      if (spans[i][1] < 0) spans[i][1] = t + 1;
      spans[i][0] = t;
    }
    s -= back[t * states + s];
  }
  return spans.every(([a]) => a >= 0) ? spans : null;
}

/** o‘ va g‘ dagi belgining barcha ko‘rinishlari */
const MARKS = /[‘’ʻʼʹ′`´']/g;

/** Moslashtirish uchun matn: kichik harf, so‘zlar orasida bitta probel; model lug‘atidagi belgilar. */
export function alignText(text: string): string {
  return text
    .replace(/\[[^\]\n]*\]/g, ' ')
    .toLowerCase()
    .replace(MARKS, '’')
    .replace(/([og])’/g, '$1ʻ')
    .replace(/[-–—]/g, ' ')
    .replace(/[^\p{L}’ʻ\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Model chiqishidan harf vaqtlari. `vocab` — model lug‘ati, blank = vocab.length.
 * Probellar ham qaytadi (so‘z chegarasi). Moslab bo‘lmasa null.
 */
export function alignLetters(
  logProbs: Float32Array, frames: number, vocab: string[], text: string, frameSeconds: number, offset = 0,
): LetterTime[] | null {
  const ids = (c: string) => [...new Set([c, c.toUpperCase()])].map((x) => vocab.indexOf(x)).filter((i) => i >= 0);
  const chars = [...alignText(text)].filter((c) => c === ' ' || ids(c).length);
  const letters = chars.filter((c) => c !== ' ');
  const blanks = [vocab.length, ...[' ', '.', ',', '!', '?', '-', ':', '"'].flatMap(ids)];
  const spans = viterbi(logProbs, frames, vocab.length + 1, letters.map(ids), blanks);
  if (!spans) return null;

  const time = (frame: number) => Math.round((offset + frame * frameSeconds) * 1000) / 1000;
  const out: LetterTime[] = [];
  let k = 0;
  for (const c of chars) {
    if (c === ' ') {
      const from = k ? time(spans[k - 1][1]) : time(0);
      out.push([' ', from, k < spans.length ? Math.max(from, time(spans[k][0])) : from]);
    } else {
      out.push([c, time(spans[k][0]), time(spans[k][1])]);
      k++;
    }
  }
  return out;
}

/** Harf vaqtlaridan so‘z vaqtlari. */
export function letterWords(letters: readonly LetterTime[]): Word[] {
  const words: Word[] = [];
  let open = false;
  for (const [c, start, end] of letters) {
    if (c === ' ') {
      open = false;
      continue;
    }
    const last = words.at(-1);
    if (open && last) {
      last.text += c;
      last.end = end;
    } else words.push({ text: c, start, end });
    open = true;
  }
  return words;
}

/** solishtirish kaliti: aytilishi bo‘yicha, belgisiz */
const key = (word: string) => normalizeForSpeech(word).toLowerCase().replace(MARKS, '').replace(/[^\p{L}]/gu, '');
const weight = (word: string) => normalizeForSpeech(word).length + 1;

/**
 * Ekran matni so‘zlariga ovoz matni so‘zlarining vaqtlarini beradi. Bir xil
 * so‘zlar tayanch bo‘ladi, farqlilari («A1» ↔ «A bir», «200 000») orasidagi
 * vaqtga uzunligiga qarab taqsimlanadi.
 */
export function screenWords(screen: string, spoken: readonly Word[], start: number, end: number): Word[] {
  const words = screen.split(/\s+/).filter(Boolean);
  if (!spoken.length) return distribute(words.join(' '), start, end, weight);
  const a = words.map(key);
  const b = spoken.map((w) => key(w.text));

  // eng uzun umumiy ketma-ketlik
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] && a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] && a[i] === b[j] && table[i][j] === table[i + 1][j + 1] + 1) pairs.push([i++, j++]);
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  pairs.push([a.length, b.length]);

  const out: Word[] = [];
  let [i, j] = [0, 0];
  let at = start;
  for (const [pi, pj] of pairs) {
    if (pi > i) {
      const between = spoken.slice(j, pj);
      const from = between[0]?.start ?? at;
      const to = between.at(-1)?.end ?? spoken[pj]?.start ?? end;
      out.push(...distribute(words.slice(i, pi).join(' '), from, Math.max(from + 0.04 * (pi - i), to), weight));
    }
    if (pi < a.length) out.push({ text: words[pi], start: spoken[pj].start, end: spoken[pj].end });
    at = spoken[pj]?.end ?? end;
    [i, j] = [pi + 1, pj + 1];
  }
  // harf belgisi qisqa: pauza bo‘lmasa so‘z keyingisigacha davom etadi (karaoke to‘ldirishi uzilmaydi)
  return out.map((w, k) => {
    const next = out[k + 1]?.start ?? end;
    return next > w.end && next - w.end < 0.3 ? { ...w, end: next } : w;
  });
}
