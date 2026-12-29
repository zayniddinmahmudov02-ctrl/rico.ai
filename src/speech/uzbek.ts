/** O‘zbek lotin matnini so‘z va tovushlarga (vizemalarga) ajratish. */
import type { Viseme } from './visemes';

export interface PhoneSpec {
  ch: string;
  viseme: Viseme;
  /** nisbiy davomiylik */
  weight: number;
  /** kutilayotgan ovoz balandligi (0..1) — vaqtni moslashda ishlatiladi */
  energy: number;
}

export interface Word {
  text: string;
  phones: PhoneSpec[];
  /** so‘zdan keyingi tinish belgisi */
  punct: '' | ',' | '.';
  /** matnda ta’kidlangan: "!", BOSH HARFLAR yoki *yulduzcha* */
  emphatic: boolean;
  /** subtitrdagi yozuv: son raqam bilan ko‘rsatiladi, qolgan so‘zlarida bo‘sh */
  show?: string;
}

const p = (viseme: Viseme, weight: number, energy: number) => ({ viseme, weight, energy });

export const PHONES: Record<string, Omit<PhoneSpec, 'ch'>> = {
  a: p('A', 1.15, 0.95),
  e: p('E', 1.0, 0.9),
  i: p('I', 0.9, 0.82),
  o: p('O', 1.1, 0.95),
  'o‘': p('OO', 1.05, 0.9),
  u: p('U', 0.95, 0.82),
  b: p('MBP', 0.7, 0.3),
  p: p('MBP', 0.75, 0.15),
  m: p('MBP', 0.75, 0.6),
  f: p('FV', 0.85, 0.35),
  v: p('FV', 0.7, 0.55),
  t: p('TDN', 0.65, 0.2),
  d: p('TDN', 0.6, 0.35),
  n: p('TDN', 0.7, 0.62),
  l: p('L', 0.65, 0.65),
  r: p('R', 0.6, 0.6),
  s: p('SZ', 0.95, 0.45),
  z: p('SZ', 0.8, 0.55),
  sh: p('SH', 0.95, 0.5),
  ch: p('SH', 0.9, 0.4),
  j: p('SH', 0.75, 0.45),
  k: p('KG', 0.7, 0.2),
  g: p('KG', 0.65, 0.35),
  ng: p('NG', 0.85, 0.6),
  q: p('QX', 0.7, 0.2),
  x: p('QX', 0.85, 0.4),
  'g‘': p('QX', 0.7, 0.5),
  h: p('H', 0.6, 0.35),
  y: p('Y', 0.55, 0.65),
};

export const VOWELS = new Set(['a', 'e', 'i', 'o', 'o‘', 'u']);

const APOSTROPHES = /[‘’ʻʼʹ`´']/g;

const ONES = ['nol', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz'];
const TENS = ['', 'o‘n', 'yigirma', 'o‘ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to‘qson'];

/** 0 … 999 999 999 999 oralig‘idagi sonni o‘zbekcha so‘zlar bilan yozadi. */
export function numberToUzbek(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 10) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 ? ONES[n % 10] : ''].filter(Boolean).join(' ');
  if (n < 1000) {
    const rest = n % 100;
    return [ONES[Math.floor(n / 100)], 'yuz', rest ? numberToUzbek(rest) : ''].filter(Boolean).join(' ');
  }
  for (const [size, name] of [[1e9, 'milliard'], [1e6, 'million'], [1e3, 'ming']] as const) {
    if (n >= size) {
      const rest = n % size;
      return [numberToUzbek(Math.floor(n / size)), name, rest ? numberToUzbek(rest) : ''].filter(Boolean).join(' ');
    }
  }
  return '';
}

/** Bitta so‘z (apostroflar U+2018 ga keltirilgan, kichik harflarda) → tovushlar. */
export function wordToPhones(word: string): PhoneSpec[] {
  const s = word.toLowerCase().replace(APOSTROPHES, '‘');
  const out: PhoneSpec[] = [];
  const push = (ch: string) => out.push({ ch, ...PHONES[ch] });
  for (let i = 0; i < s.length; ) {
    const two = s.slice(i, i + 2);
    if (two === 'o‘' || two === 'g‘' || two === 'sh' || two === 'ch') {
      push(two);
      i += 2;
    } else if (two === 'ng' && s[i + 2] !== '‘') {
      // "ng‘" bo‘lsa — bu n + g‘
      push('ng');
      i += 2;
    } else {
      const c = s[i];
      if (PHONES[c]) push(c);
      else if (c === 'c') push('s');
      else if (c === 'w') push('v');
      // qolgani (tutuq belgisi, defis) tovush bermaydi
      i++;
    }
  }
  return out;
}

export function parseText(text: string): Word[] {
  const prepared = text
    .replace(APOSTROPHES, '‘')
    .replace(/(\d)[\s ](?=\d{3}\b)/g, '$1');

  const words: Word[] = [];
  // so‘z yoki tinish belgisi
  const tokens = prepared.match(/\*?\d+%?\*?|%|\*?[\p{L}‘]+(?:-[\p{L}‘]+)*\*?|[.!?…,;:—–\n]+|\s-\s/gu) ?? [];
  for (const token of tokens) {
    if (/\d|%/.test(token)) {
      // son so‘z bilan o‘qiladi, subtitrda esa raqam ko‘rinadi
      const digits = token.replace(/\D/g, '');
      const said = !digits ? [] : digits.length > 12 ? [...digits].map((c) => ONES[Number(c)]) : numberToUzbek(Number(digits)).split(' ');
      if (token.includes('%')) said.push('foiz');
      said.forEach((text, i) => words.push({
        text, phones: wordToPhones(text), punct: '', emphatic: token.includes('*'),
        show: i ? '' : token.replace(/\*/g, ''),
      }));
      continue;
    }
    if (!/\p{L}/u.test(token)) {
      const last = words[words.length - 1];
      if (!last) continue;
      if (/[.!?…\n]/.test(token)) last.punct = '.';
      else if (!last.punct) last.punct = ',';
      if (token.includes('!')) last.emphatic = true;
      continue;
    }
    const starred = token.startsWith('*') || token.endsWith('*');
    const clean = token.replace(/\*/g, '');
    const letters = clean.replace(/[^\p{L}]/gu, '');
    const caps = letters.length > 1 && letters === letters.toUpperCase();
    const phones = wordToPhones(clean);
    if (!phones.length) continue;
    words.push({ text: clean, phones, punct: '', emphatic: starred || caps });
  }
  return words;
}
