/** O‘zbekcha so‘z → og‘iz shakllari (Mimika tovushlari). */
import type { MimikaSound } from '../../portret/src/mouth/mimika.js';
import { normalizeForSpeech } from '../features/uznum';

/** o‘ va g‘ dagi tutuq belgisining barcha ko‘rinishlari */
const APOSTROPHES = /[‘’ʻʼʹ′`´']/g;

const SOUNDS: Record<string, MimikaSound> = {
  a: 'a', e: 'e', i: 'i', y: 'i', o: 'o', 'o‘': 'o', u: 'u',
  b: 'bmp', p: 'bmp', m: 'bmp', f: 'fv', v: 'fv', l: 'l',
  t: 'tdn', d: 'tdn', n: 'tdn', r: 'tdn',
  s: 'sz', z: 'sz', sh: 'sz', ch: 'sz', j: 'sz',
  k: 'kg', g: 'kg', q: 'kg', x: 'kg', h: 'kg', 'g‘': 'kg', ng: 'kg',
  c: 'sz', w: 'fv',
};

/** Raqam va belgilar ovoz modeli o‘qiganidek so‘zga aylantiriladi: «A1» → «a bir». */
export function wordSounds(word: string): MimikaSound[] {
  const s = normalizeForSpeech(word).toLowerCase().replace(APOSTROPHES, '‘');
  // "ng‘" bo‘lsa — bu n + g‘
  return [...s.matchAll(/[og]‘|sh|ch|ng(?!‘)|\p{L}/gu)].flatMap((m) => SOUNDS[m[0]] ?? []);
}
