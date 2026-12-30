/** O‘zbekcha so‘z va harf vaqtlari → og‘iz shakllari. */
import type { LetterTime } from '../core/types';
import { normalizeForSpeech } from '../features/uznum';
import type { Segment, Viseme } from './visemes';

/** o‘ va g‘ dagi tutuq belgisining barcha ko‘rinishlari */
const APOSTROPHES = /[‘’ʻʼʹ′`´']/g;

const SOUNDS: Record<string, Viseme> = {
  a: 'a', e: 'e', i: 'i', y: 'i', o: 'o', 'o‘': 'oo', u: 'u',
  b: 'bmp', p: 'bmp', m: 'bmp', f: 'fv', v: 'fv', l: 'l', r: 'r',
  t: 'tdn', d: 'tdn', n: 'tdn',
  s: 'sz', z: 'sz', sh: 'sh', ch: 'sh', j: 'sh',
  k: 'kg', g: 'kg', q: 'kg', x: 'kg', h: 'h', 'g‘': 'kg', ng: 'kg',
  c: 'sz', w: 'fv',
};

/** birikmalar bitta tovush; «ng‘» bo‘lsa — bu n + g‘ */
const UNITS = /[og]‘|sh|ch|ng(?!‘)|\p{L}/gu;
const spell = (s: string) => s.toLowerCase().replace(APOSTROPHES, '‘');

/** Raqam va belgilar ovoz modeli o‘qiganidek so‘zga aylantiriladi: «A1» → «a bir». */
export function wordSounds(word: string): Viseme[] {
  return [...spell(normalizeForSpeech(word)).matchAll(UNITS)].flatMap((m) => SOUNDS[m[0]] ?? []);
}

/** harflar orasi shundan uzun bo‘lsa — pauza, soniya */
const PAUSE = 0.2;
/** pauza oldidagi tovush shuncha cho‘ziladi */
const TAIL = 0.1;
const LONGEST = 0.35;

/** Forced alignment natijasidan og‘iz bo‘laklari, fayl vaqtida. */
export function letterSegments(letters: readonly LetterTime[]): Segment[] {
  // har belgi bitta belgi bo‘lib qoladi: matndagi o‘rin — harf raqami
  const text = letters.map(([c]) => spell(c)).join('');
  const units = [...text.matchAll(UNITS)].flatMap((m) => {
    const v = SOUNDS[m[0]];
    return v ? [{ v, start: letters[m.index][1], end: letters[m.index + m[0].length - 1][2] }] : [];
  });
  return units.map((u, i) => {
    const next = units[i + 1];
    // CTC harfni qisqa «chaqnash» bilan belgilaydi: tovush keyingi harfgacha davom etadi
    const end = next && next.start - u.end <= PAUSE ? next.start : u.end + TAIL;
    return { v: u.v, start: u.start, end: Math.max(u.start + 0.02, Math.min(end, u.start + LONGEST)) };
  });
}
