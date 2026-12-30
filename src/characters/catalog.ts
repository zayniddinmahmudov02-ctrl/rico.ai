/**
 * Tayyor personajlar: ism, yosh, ovoz va ikki kiyimdagi rasm. Rasmlar uydirma
 * odamlarniki, shu kompyuterda rasm modeli bilan yaratilgan (public/characters/).
 * Toza ma’lumot — ilova ham, ovoz worker’i ham o‘qiydi.
 */
import type { Dress } from '../core/types';

export interface VoiceProfile {
  /** modeldagi asosiy ovoz */
  base: 'f1' | 'm1';
  /** asosiy ovozga nisbatan: tovush balandligi, tembr (tovush yo‘li) va tezlik */
  pitch: number;
  formant: number;
  pace: number;
}

export interface Character {
  id: string;
  name: string;
  gender: 'ayol' | 'erkak';
  age: 16 | 20 | 25 | 35 | 50;
  voice: VoiceProfile;
}

const person = (
  id: string, name: string, gender: Character['gender'], age: Character['age'], pitch: number, formant: number, pace: number,
): Character => ({ id, name, gender, age, voice: { base: gender === 'ayol' ? 'f1' : 'm1', pitch, formant, pace } });

export const CHARACTERS: readonly Character[] = [
  person('madina', 'Madina', 'ayol', 16, 1.16, 1.09, 1.05),
  person('amara', 'Amara', 'ayol', 20, 1.09, 0.94, 1.02),
  person('dilnoza', 'Dilnoza', 'ayol', 25, 1, 1, 1),
  person('nigora', 'Nigora', 'ayol', 35, 0.9, 0.97, 0.97),
  person('gulchehra', 'Gulchehra', 'ayol', 50, 0.82, 0.93, 0.92),
  person('jasur', 'Jasur', 'erkak', 16, 1.3, 1.1, 1.05),
  person('malik', 'Malik', 'erkak', 20, 1.12, 0.93, 1.03),
  person('sardor', 'Sardor', 'erkak', 25, 0.99, 1.02, 1),
  person('bekzod', 'Bekzod', 'erkak', 35, 0.9, 0.96, 0.96),
  person('rustam', 'Rustam', 'erkak', 50, 0.82, 0.91, 0.9),
];

export const DRESS: readonly (readonly [Dress, string])[] = [['norasmiy', 'Norasmiy'], ['rasmiy', 'Rasmiy']];

export const character = (id: string): Character | null => CHARACTERS.find((c) => c.id === id) ?? null;

/** `script.voice` qiymati: personaj id si yoki oddiy ovoz («f1», «m1») */
export function voiceProfile(id: string): VoiceProfile {
  return character(id)?.voice ?? { base: id === 'm1' ? 'm1' : 'f1', pitch: 1, formant: 1, pace: 1 };
}

export const portraitUrl = (c: Character, dress: Dress, base: string) => `${base}characters/${c.id}-${dress}.jpg`;
