/**
 * kNN-VC (MIT): nutqning har 20 ms bo‘lagi foydalanuvchi yozuvidagi eng o‘xshash
 * tovushlar bilan almashtiriladi. So‘zlar, ohang va tezlik asl nutqdan qoladi.
 */
import type { InferenceSession } from 'onnxruntime-web';
import { cachedFetch, download, type ModelFile } from '../ai/models';
import { ort } from '../ai/ort';
import { megabytes, type WorkerMessage } from '../ai/protocol';
import { chunks } from './audio';
import type { VoiceRequest, VoiceResult } from './client';

/** versiya qotirilgan: saqlangan ovozlar boshqa versiya bilan mos kelmasligi mumkin */
const BASE = 'https://huggingface.co/Failing9617/knn-vc-wavlm6-onnx/resolve/8643479f1d8cd421128a17d7a9a727c39aaca098/';
const ENCODER: ModelFile = { url: `${BASE}wavlm6_int8.onnx`, size: 127_164_734 };
const MATCHER: ModelFile = { url: `${BASE}knn.onnx`, size: 873 };
const VOCODER: ModelFile = { url: `${BASE}vocoder.onnx`, size: 66_135_606 };

const SIZE = 1024;
/** kodlovchi bitta kadr chiqarishi uchun kerak bo‘lgan eng kam namuna */
const SHORTEST = 400;

let current = 0;
const sessions = new Map<string, Promise<InferenceSession>>();

const post = (message: WorkerMessage<VoiceResult>, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
const progress = (ratio: number | null, text: string) => post({ type: 'progress', id: current, ratio, text });

function open({ url }: ModelFile): Promise<InferenceSession> {
  let session = sessions.get(url);
  if (!session) {
    session = cachedFetch(url).then(async (r) => ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    }));
    sessions.set(url, session);
    // ishga tushmasa, keyingi urinishda qaytadan ochiladi
    session.catch(() => sessions.delete(url));
  }
  return session;
}

async function features(audio: Float32Array): Promise<Float32Array> {
  const session = await open(ENCODER);
  const { feats } = await session.run({ wav: new ort.Tensor('float32', audio, [1, audio.length]) });
  return feats.data as Float32Array;
}

async function learn(parts: Float32Array[]): Promise<Float32Array> {
  const found: Float32Array[] = [];
  for (const [i, part] of parts.entries()) {
    progress(i / parts.length, 'Ovozingiz o‘rganilmoqda…');
    if (part.length >= SHORTEST) found.push(await features(part));
  }
  const out = new Float32Array(found.reduce((n, f) => n + f.length, 0));
  let at = 0;
  for (const f of found) {
    out.set(f, at);
    at += f.length;
  }
  return out;
}

/** Uzunlik o‘zgarmaydi: subtitr va og‘iz harakati vaqti saqlanadi. */
async function convert(audio: Float32Array, sounds: Float32Array): Promise<Float32Array> {
  const [matcher, vocoder] = await Promise.all([open(MATCHER), open(VOCODER)]);
  const out = new Float32Array(audio.length);
  let at = 0;
  for (const part of chunks(audio)) {
    if (part.length >= SHORTEST) {
      const query = await features(part);
      const frames = query.length / SIZE;
      const matched = await matcher.run({
        q: new ort.Tensor('float32', query, [frames, SIZE]),
        m: new ort.Tensor('float32', sounds, [sounds.length / SIZE, SIZE]),
      });
      const { wav } = await vocoder.run({ feats: new ort.Tensor('float32', matched.out.data as Float32Array, [1, frames, SIZE]) });
      out.set((wav.data as Float32Array).subarray(0, part.length), at);
    }
    at += part.length;
  }
  return out;
}

async function handle(request: VoiceRequest): Promise<VoiceResult> {
  await download([ENCODER, MATCHER, VOCODER], (loaded, total) =>
    progress(loaded / total, `Ovozni o‘rganish modeli yuklanmoqda (faqat birinchi safar): ${megabytes(loaded, total)}`));
  progress(null, 'Ovoz modeli ishga tushirilmoqda…');
  if (request.op === 'learn') return [await learn(request.parts)];
  const out: VoiceResult = [];
  for (const [i, part] of request.parts.entries()) {
    progress(i / request.parts.length, `Sizning ovozingizga o‘tkazilmoqda… ${i + 1} / ${request.parts.length}`);
    out.push(await convert(part, request.sounds));
  }
  return out;
}

self.onmessage = async (e: MessageEvent<VoiceRequest & { id: number }>) => {
  current = e.data.id;
  try {
    const result = await handle(e.data);
    post({ type: 'result', id: e.data.id, result }, result.map((r) => r.buffer));
  } catch (error) {
    console.error(error);
    post({ type: 'error', id: e.data.id, message: error instanceof Error ? error.message : String(error) });
  }
};
