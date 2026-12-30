/** Worker va asosiy oqim orasidagi xabarlar. */
import type { LetterTime, Word } from '../core/types';

export type WorkerMessage<T> =
  | { type: 'progress'; id: number; ratio: number | null; text: string }
  | { type: 'result'; id: number; result: T }
  | { type: 'error'; id: number; message: string };

export interface AsrRequest {
  /** 16 kHz mono bo‘laklar */
  parts: Float32Array[];
  /** berilsa, matn yozilmaydi: har bo‘lakda shu matn harflarining vaqti topiladi (forced alignment) */
  texts?: string[];
}
export interface AsrResult {
  /** har bo‘lak uchun so‘zlar, vaqtlar bo‘lak boshidan (`texts` berilganda bo‘sh) */
  words: Word[][];
  /** har bo‘lak uchun harf vaqtlari (probel — so‘z chegarasi); moslab bo‘lmasa bo‘sh */
  letters: LetterTime[][];
}

export interface TtsRequest {
  /** har gap o‘z ohangida: rol va uslub */
  items: { text: string; role: string; manner: string }[];
  /** asosiy ovoz va undan yasaladigan ovoz shakli */
  voice: import('../characters/catalog').VoiceProfile;
}
/** har matn uchun 24 kHz mono namunalar */
export type TtsResult = Float32Array[];

export const megabytes = (loaded: number, total: number) => `${(loaded / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`;
