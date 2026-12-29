/** O‘qishdan oldin raqam, sana, vaqt, pul va belgilarni so‘zga aylantirish. */

const ONES = ['nol', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz'];
const TENS = ['', 'o‘n', 'yigirma', 'o‘ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to‘qson'];
const SCALES = ['', 'ming', 'million', 'milliard', 'trillion'];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

function group(n: number): string[] {
  const out: string[] = [];
  if (n >= 100) out.push(ONES[Math.floor(n / 100)], 'yuz');
  if (n % 100 >= 10) out.push(TENS[Math.floor((n % 100) / 10)]);
  if (n % 10) out.push(ONES[n % 10]);
  return out;
}

const digits = (s: string) => [...s].map((d) => ONES[Number(d)]).join(' ');

/** Butun son. Juda uzun yoki noldan boshlangan qator raqamma-raqam o‘qiladi. */
export function numberToWords(value: string | number): string {
  const s = String(value);
  if (s.length > 15 || (s.length > 1 && s.startsWith('0'))) return digits(s);
  let n = Number(s);
  if (n === 0) return ONES[0];
  const parts: string[] = [];
  for (let scale = 0; n > 0; scale++, n = Math.floor(n / 1000)) {
    const g = n % 1000;
    if (g) parts.unshift(...group(g), ...(scale ? [SCALES[scale]] : []));
  }
  return parts.join(' ');
}

export function ordinal(value: string | number): string {
  const words = numberToWords(value);
  return words + (/[aeiou]$/.test(words) ? 'nchi' : 'inchi');
}

function decimal(whole: string, fraction: string): string {
  const unit = ['o‘ndan', 'yuzdan', 'mingdan'][fraction.length - 1];
  if (!unit) return `${numberToWords(whole)} nuqta ${digits(fraction)}`;
  return `${numberToWords(whole)} butun ${unit} ${numberToWords(Number(fraction))}`;
}

const amount = (s: string) => {
  const [whole, fraction] = s.replace(/[\s\u00a0]/g, '').split(/[.,]/);
  return fraction ? decimal(whole, fraction) : numberToWords(whole);
};

const counted = (s: string) => {
  const words = numberToWords(s);
  return words === 'bir' ? 'bitta' : `${words}ta`;
};

const roman = (s: string) => {
  const value: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  return [...s].reduce((n, c, i) => n + (value[c] < (value[s[i + 1]] ?? 0) ? -value[c] : value[c]), 0);
};

const CURRENCY: Record<string, string> = { $: 'dollar', '€': 'yevro', '₽': 'rubl', '£': 'funt' };
const UNITS: Record<string, string> = {
  km: 'kilometr', kg: 'kilogramm', sm: 'santimetr', mm: 'millimetr', gr: 'gramm', m: 'metr', l: 'litr', GB: 'gigabayt', MB: 'megabayt',
};

const NUMBER = String.raw`\d+(?:[  ]\d{3})*(?:[.,]\d+)?`;

export function normalizeForSpeech(text: string): string {
  let t = text.replace(/[\p{Extended_Pictographic}️]/gu, '');

  // telefon: +998 90 123 45 67
  t = t.replace(/\+(\d{3})[\s-]?\(?(\d{2})\)?[\s-]?(\d{3})[\s-]?(\d{2})[\s-]?(\d{2})(?!\d)/g,
    (_, ...g: string[]) => `plyus ${g.slice(0, 5).map((p) => numberToWords(p)).join(', ')}`);
  // sana: 25.11.2026
  t = t.replace(/(?<![\d.])(\d{1,2})[./](\d{1,2})[./](\d{4})(?![\d])/g, (all, d, m, y) =>
    Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31
      ? `${ordinal(Number(d))} ${MONTHS[Number(m) - 1]} ${ordinal(y)} yil` : all);
  // vaqt: 14:30
  t = t.replace(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g, (_, h, m) =>
    Number(m) ? `${numberToWords(Number(h))} ${m.startsWith('0') ? 'nol ' : ''}${numberToWords(Number(m))}` : numberToWords(Number(h)));
  // rim raqami + asr
  t = t.replace(/\b([IVXLC]+)([\s-]+)(?=asr)/g, (_, r) => `${ordinal(roman(r))} `);
  // pul belgilari
  t = t.replace(new RegExp(`([$€₽£])\\s?(${NUMBER})`, 'g'), (_, c, n) => `${amount(n)} ${CURRENCY[c]}`);
  t = t.replace(new RegExp(`(${NUMBER})\\s?([$€₽£])`, 'g'), (_, n, c) => `${amount(n)} ${CURRENCY[c]}`);
  t = t.replace(new RegExp(`(${NUMBER})\\s?%`, 'g'), (_, n) => `${amount(n)} foiz`);
  t = t.replace(new RegExp(`(${NUMBER})\\s?°\\s?C?`, 'g'), (_, n) => `${amount(n)} daraja`);
  // oraliq: 3-5 kun
  t = t.replace(/(?<![\d.,])(\d+)\s?[–—-]\s?(\d+)(?![\d.,])/g, (_, a, b) => `${numberToWords(a)}-${numberToWords(b)}`);
  // tartib son: 5-bosqich, 2026-yil
  t = t.replace(/(?<![\d.,])(\d+)-(?=\p{L})/gu, (_, n) => `${ordinal(n)} `);
  // sanoq: 3 ta → uchta
  t = t.replace(/(?<![\d.,])(\d+)\s?ta(?![\p{L}’ʻ'])/gu, (_, n) => counted(n));
  // o‘lchov birliklari
  t = t.replace(new RegExp(`(${NUMBER})\\s?(km|kg|sm|mm|gr|GB|MB|m|l)(?![\\p{L}’ʻ'])`, 'gu'), (_, n, u) => `${amount(n)} ${UNITS[u]}`);
  t = t.replace(/№\s?(\d+)/g, (_, n) => `raqam ${numberToWords(n)}`);
  // qolgan sonlar; harfga yopishganlari ajratiladi (MP4 → MP to‘rt)
  t = t.replace(new RegExp(`(\\p{L})?(${NUMBER})`, 'gu'), (_, letter: string | undefined, n) => `${letter ? `${letter} ` : ''}${amount(n)}`);
  t = t.replace(/&/g, ' va ').replace(/\s*=\s*/g, ' teng ').replace(/[#*_~^|<>{}]/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}
