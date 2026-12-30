/** Ovoz o‘xshatish worker’i bilan bog‘lanish. */
import { AiWorker } from '../ai/client';

/** `parts` — 22,05 kHz mono; `source`/`target` — 256 o‘lchamli tembr vektorlari */
export type VoiceRequest =
  | { op: 'embed'; parts: Float32Array[] }
  | { op: 'convert'; parts: Float32Array[]; source: Float32Array; target: Float32Array };

/** embed: bitta vektor; convert: har bo‘lak uchun 22,05 kHz ovoz */
export type VoiceResult = Float32Array[];

export const converter = new AiWorker<VoiceRequest, VoiceResult>(
  () => new Worker(new URL('./converter.worker.ts', import.meta.url), { type: 'module' }),
);
