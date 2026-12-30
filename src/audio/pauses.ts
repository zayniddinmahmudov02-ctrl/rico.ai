/**
 * Nutqdagi pauzalar: vergulda 0,15–0,25 s, gap oxirida 0,35–0,6 s, narx oldidan
 * urg‘uli pauza. Ovoz modeli qoldirgan jimlik shu uzunlikka keltiriladi.
 * Toza funksiyalar.
 */
import { findFacts } from '../avatar/shots';
import type { LetterTime } from '../core/types';

/** matnga bog‘liq barqaror «tasodif»: bir xil matn — bir xil pauza, lekin hamma joyda bir xil emas */
const jitter = (text: string) => ([...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 1000) / 1000 - 0.5;

export const COMMA_PAUSE = 0.2;
/** narx oldidagi pauza (gap ichida va gaplar orasida) */
export const PRICE_PAUSE = 0.4;
export const PRICE_GAP = 0.58;

/** Gap tugagach pauza; `next` — keyingi gap (narx bilan boshlansa, uzunroq). */
export function sentencePause(text: string, next = ''): number {
  const end = /([.!?…])["»”’')\]]*\s*$/.exec(text)?.[1];
  const base = end === '?' ? 0.5 : end === '!' ? 0.45 : end === '…' ? 0.56 : 0.41;
  const price = findFacts(next).some((f) => f.kind === 'narx' && next.trimStart().indexOf(f.value) < 12);
  return price ? PRICE_GAP : Math.round((base + jitter(text) * 0.08) * 1000) / 1000;
}

/** Gap ichidagi pauza o‘rinlari: harflar vaqtidan (probel — so‘z chegarasi). */
export interface Gap {
  /** oldingi so‘z tugagan va keyingisi boshlanadigan vaqt, s */
  end: number;
  next: number;
  target: number;
}

/**
 * `text` — ekrandagi gap, `letters` — ovozga o‘qilgan matnning harflari. So‘zlar
 * soni har xil bo‘lishi mumkin (raqamlar so‘zga aylanadi), shuning uchun tinish
 * belgilari va narx o‘qilgan matndan (`spoken`) olinadi.
 */
export function innerGaps(spoken: string, letters: LetterTime[]): Gap[] {
  const words: { from: number; to: number }[] = [];
  let open = false;
  for (const [char, from, to] of letters) {
    if (!char.trim()) {
      open = false;
      continue;
    }
    if (open) words[words.length - 1].to = to;
    else words.push({ from, to });
    open = true;
  }
  const said = spoken.replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  // harflar va matn mos kelmasa, taxmin qilinmaydi
  if (said.length !== words.length) return [];
  const price = priceStart(said);
  return said.flatMap((word, i): Gap[] => {
    if (i + 1 >= words.length) return [];
    const at = { end: words[i].to, next: words[i + 1].from };
    if (i + 1 === price && i >= 0) return [{ ...at, target: PRICE_PAUSE }];
    if (/[,;:—–]["»”’')]*$/.test(word)) return [{ ...at, target: Math.round((COMMA_PAUSE + jitter(word) * 0.08) * 1000) / 1000 }];
    return [];
  });
}

const CURRENCY = /^(so['‘’ʻʼ`´]m|sum|dollar|evro|yevro)/i;
const SPOKEN_NUMBER = /^(bir|ikki|uch|to['‘’ʻʼ`´]rt|besh|olti|yetti|sakkiz|to['‘’ʻʼ`´]qqiz|o['‘’ʻʼ`´]n|yigirma|o['‘’ʻʼ`´]ttiz|qirq|ellik|oltmish|yetmish|sakson|to['‘’ʻʼ`´]qson|yuz|ming|million|milliard|yarim|\d+)$/i;

/** o‘qilgan matnda narx boshlanadigan so‘z (raqam so‘zlari + pul birligi); yo‘q bo‘lsa −1 */
function priceStart(words: string[]): number {
  const money = words.findIndex((w) => CURRENCY.test(w));
  if (money < 1) return -1;
  let at = money;
  while (at > 0 && SPOKEN_NUMBER.test(words[at - 1])) at--;
  return at < money ? at : -1;
}

export interface Shaped {
  samples: Float32Array;
  /** eski ovozdagi vaqt → yangisidagi */
  move: (t: number) => number;
}

/** Berilgan joylardagi jimlikni `target` uzunligiga keltiradi (kesadi yoki qo‘shadi). */
export function shapePauses(samples: Float32Array, rate: number, gaps: Gap[]): Shaped {
  const frame = Math.round(rate * 0.01);
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += frame) {
    let e = 0;
    const end = Math.min(at + frame, samples.length);
    for (let i = at; i < end; i++) e += samples[i] * samples[i];
    levels.push(Math.sqrt(e / (end - at)));
  }
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.9)] ?? 0;
  const quiet = Math.max(0.004, loud * 0.08);

  /** [boshi, oxiri) kesiladi va o‘rniga `add` namuna jimlik qo‘yiladi */
  const edits: { from: number; to: number; add: number }[] = [];
  let done = 0;
  for (const gap of [...gaps].sort((a, b) => a.end - b.end)) {
    const lo = Math.max(done, Math.floor((gap.end - 0.08) / 0.01));
    const hi = Math.min(levels.length - 1, Math.ceil((gap.next + 0.08) / 0.01));
    if (lo > hi) continue;
    // oynaga tegadigan eng uzun jim bo‘lak
    let [best, length, quietest] = [-1, 0, lo];
    for (let i = lo; i <= hi; i++) {
      if (levels[i] < levels[quietest]) quietest = i;
      if (levels[i] > quiet) continue;
      let j = i;
      while (j + 1 < levels.length && levels[j + 1] <= quiet) j++;
      if (j - i + 1 > length) [best, length] = [i, j - i + 1];
      i = j;
    }
    const target = Math.round(gap.target * rate);
    if (best < 0) {
      const at = Math.min(samples.length, quietest * frame + Math.floor(frame / 2));
      edits.push({ from: at, to: at, add: target });
      done = quietest + 1;
      continue;
    }
    const from = best * frame;
    const size = Math.min(samples.length, (best + length) * frame) - from;
    const middle = from + Math.floor(size / 2);
    if (size > target) {
      const cut = size - target;
      edits.push({ from: middle - Math.floor(cut / 2), to: middle + Math.ceil(cut / 2), add: 0 });
    } else edits.push({ from: middle, to: middle, add: target - size });
    done = best + length;
  }

  const total = samples.length + edits.reduce((n, e) => n + e.add - (e.to - e.from), 0);
  const out = new Float32Array(total);
  const fade = Math.round(rate * 0.005);
  let read = 0;
  let write = 0;
  const copy = (end: number, fadeIn: boolean, fadeOut: boolean) => {
    const part = samples.subarray(read, end);
    out.set(part, write);
    for (let i = 0; i < Math.min(fade, part.length); i++) {
      if (fadeIn) out[write + i] *= i / fade;
      if (fadeOut) out[write + part.length - 1 - i] *= i / fade;
    }
    write += part.length;
  };
  edits.forEach((edit, i) => {
    copy(edit.from, i > 0, true);
    write += edit.add;
    read = edit.to;
  });
  copy(samples.length, edits.length > 0, false);

  const move = (t: number) => {
    const at = t * rate;
    let shift = 0;
    for (const e of edits) {
      if (at <= e.from) break;
      if (at < e.to) return (e.from + shift) / rate;
      shift += e.add - (e.to - e.from);
    }
    return (at + shift) / rate;
  };
  return { samples: out, move };
}
