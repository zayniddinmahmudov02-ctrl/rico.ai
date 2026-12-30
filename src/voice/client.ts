/** Ovoz almashtirish worker’i bilan bog‘lanish. Hamma ovozlar 16 kHz mono. */
import { AiWorker } from '../ai/client';

export type VoiceRequest =
  /** yozuv → tovush namunalari (kadr × 1024), bitta massivda */
  | { op: 'learn'; parts: Float32Array[] }
  /** har bo‘lak shu namunalar ovozida, o‘sha uzunlikda */
  | { op: 'convert'; parts: Float32Array[]; sounds: Float32Array };

export type VoiceResult = Float32Array[];

export const converter = new AiWorker<VoiceRequest, VoiceResult>(
  () => new Worker(new URL('./converter.worker.ts', import.meta.url), { type: 'module' }),
);
