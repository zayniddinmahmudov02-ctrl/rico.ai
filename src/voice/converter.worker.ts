/**
 * OpenVoice V2 (MIT): ovoz tembrini o‘rganish va nutqni shu tembrga o‘tkazish.
 * Talaffuz va ohang asl ovozdan qoladi, faqat tembr almashadi — shuning uchun tilga bog‘liq emas.
 */
import type { InferenceSession } from 'onnxruntime-web';
import { cachedFetch, download, type ModelFile } from '../ai/models';
import { ort } from '../ai/ort';
import { megabytes, type WorkerMessage } from '../ai/protocol';
import { BINS, chunks, spectrogram, VC_RATE } from './audio';
import type { VoiceRequest, VoiceResult } from './client';

/** versiya qotirilgan: muallif faylni o‘zgartirsa ham saqlangan ovozlar buzilmaydi */
const BASE = 'https://huggingface.co/Hinotsuba/OpenVoice-ONNX-v2/resolve/74104c72661cc678d7ef1b743f05321d1756a5b4/';
const EXTRACT: ModelFile = { url: `${BASE}tone_extract.onnx`, size: 3_364_792 };
const CONVERT: ModelFile = { url: `${BASE}tone_color.onnx`, size: 157_196_170 };

/** tasodifiylik kuchi (OpenVoice’ning tavsiya qilingan qiymati) */
const TAU = 0.3;
const EMBEDDING = 256;

let current = 0;
let extractor: Promise<InferenceSession> | null = null;
let converter: Promise<InferenceSession> | null = null;

const post = (message: WorkerMessage<VoiceResult>, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
const progress = (ratio: number | null, text: string) => post({ type: 'progress', id: current, ratio, text });

async function session(file: ModelFile): Promise<InferenceSession> {
  const graph = await cachedFetch(file.url);
  return ort.InferenceSession.create(new Uint8Array(await graph.arrayBuffer()), {
    executionProviders: ['wasm'], graphOptimizationLevel: 'all',
  });
}

/** ishga tushmasa keyingi urinishda qaytadan yuklanadi */
function once(file: ModelFile, saved: Promise<InferenceSession> | null, keep: (s: Promise<InferenceSession> | null) => void) {
  if (saved) return saved;
  const loading = session(file).catch((e) => {
    keep(null);
    throw e;
  });
  keep(loading);
  return loading;
}

async function embed(parts: Float32Array[]): Promise<Float32Array> {
  const run = await once(EXTRACT, extractor, (s) => (extractor = s));
  const sum = new Float32Array(EMBEDDING);
  let total = 0;
  for (const part of parts) {
    // juda qisqa qoldiqdan tembr aniqlanmaydi
    if (part.length < VC_RATE && total) continue;
    const { data, frames } = spectrogram(part);
    const out = await run.run({ input: new ort.Tensor('float32', data, [1, frames, BINS]) });
    const vector = out.tone_embedding.data as Float32Array;
    for (let i = 0; i < EMBEDDING; i++) sum[i] += vector[i] * frames;
    total += frames;
  }
  if (!total) throw new Error('Ovoz namunasi bo‘sh.');
  return sum.map((v) => v / total);
}

async function convert(audio: Float32Array, source: Float32Array, target: Float32Array): Promise<Float32Array> {
  const run = await once(CONVERT, converter, (s) => (converter = s));
  const { data, frames } = spectrogram(audio);
  // konvertor chastota bo‘yicha qatorlarni kutadi
  const spec = new Float32Array(data.length);
  for (let t = 0; t < frames; t++) for (let k = 0; k < BINS; k++) spec[k * frames + t] = data[t * BINS + k];
  const tone = (v: Float32Array) => new ort.Tensor('float32', v.slice(), [1, EMBEDDING, 1]);
  const out = await run.run({
    audio: new ort.Tensor('float32', spec, [1, BINS, frames]),
    audio_length: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
    src_tone: tone(source),
    dest_tone: tone(target),
    tau: new ort.Tensor('float32', Float32Array.of(TAU), [1]),
  });
  return out.converted_audio.data as Float32Array;
}

/** Uzun ovoz bo‘lib-bo‘lib o‘tkaziladi; uzunlik o‘zgarmaydi (subtitr vaqti saqlanadi). */
async function convertAll(audio: Float32Array, source: Float32Array, target: Float32Array): Promise<Float32Array> {
  const out = new Float32Array(audio.length);
  let at = 0;
  for (const part of chunks(audio, VC_RATE)) {
    // spektrogramma uchun eng kam uzunlikdan qisqasi jimlik bo‘lib qoladi
    if (part.length >= BINS) {
      const converted = await convert(part, source, target);
      out.set(converted.subarray(0, part.length), at);
    }
    at += part.length;
  }
  return out;
}

async function handle(request: VoiceRequest): Promise<VoiceResult> {
  await download([EXTRACT, CONVERT], (loaded, total) =>
    progress(loaded / total, `Ovoz o‘xshatish modeli yuklanmoqda (faqat birinchi safar): ${megabytes(loaded, total)}`));
  if (request.op === 'embed') {
    progress(null, 'Ovoz o‘rganilmoqda…');
    return [await embed(request.parts)];
  }
  const out: VoiceResult = [];
  for (const [i, part] of request.parts.entries()) {
    progress(i / request.parts.length, `Ovoz sizning ovozingizga o‘tkazilmoqda… ${i + 1} / ${request.parts.length}`);
    out.push(await convertAll(part, request.source, request.target));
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
