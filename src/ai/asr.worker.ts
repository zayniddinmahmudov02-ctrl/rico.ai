/** O‘zbekcha nutqni matnga aylantirish va matnni ovozga moslashtirish (FastConformer CTC, int8). */
import type { InferenceSession } from 'onnxruntime-web';
import type { LetterTime, Word } from '../core/types';
import { alignLetters } from '../talk/align';
import { decodeCtc } from './ctc';
import { melFeatures, MELS, SAMPLE_RATE } from './mel';
import { ASR_FILES, cachedFetch, download } from './models';
import { ort } from './ort';
import { megabytes, type AsrRequest, type AsrResult, type WorkerMessage } from './protocol';
import { splitSpeech } from './segment';

interface Model {
  session: InferenceSession;
  vocab: string[];
  filterbank: Float32Array;
}

let model: Promise<Model> | null = null;
let current = 0;

const post = (message: WorkerMessage<AsrResult>) => self.postMessage(message);
const progress = (ratio: number | null, text: string) => post({ type: 'progress', id: current, ratio, text });

async function load(): Promise<Model> {
  await download(ASR_FILES, (loaded, total) => progress(loaded / total, `Subtitr modeli yuklanmoqda (faqat birinchi safar): ${megabytes(loaded, total)}`));
  progress(null, 'Model ishga tushirilmoqda…');
  const [vocab, fb, graph] = await Promise.all(ASR_FILES.map((f) => cachedFetch(f.url)));
  const session = await ort.InferenceSession.create(new Uint8Array(await graph.arrayBuffer()), {
    executionProviders: ['wasm'], graphOptimizationLevel: 'all',
  });
  return { session, vocab: await vocab.json(), filterbank: new Float32Array(await fb.arrayBuffer()) };
}

/** Bo‘lak → CTC ehtimollari va bitta chiqish kadrining uzunligi. */
async function recognize({ session, filterbank }: Model, audio: Float32Array) {
  const { data, frames } = melFeatures(audio, filterbank);
  const result = await session.run({
    features: new ort.Tensor('float32', data, [1, MELS, frames]),
    lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
  });
  return {
    logProbs: result.log_probs.data as Float32Array,
    frames: Number(result.out_lengths.data[0]),
    frameSeconds: audio.length / SAMPLE_RATE / result.log_probs.dims[1],
  };
}

async function transcribe({ parts, texts }: AsrRequest): Promise<AsrResult> {
  model ??= load().catch((e) => {
    model = null;
    throw e;
  });
  const loaded = await model;
  const { vocab } = loaded;
  if (texts) {
    // har bo‘lak — bitta gap: butunligicha beriladi, matni ma’lum
    const letters: LetterTime[][] = [];
    for (const [i, audio] of parts.entries()) {
      progress(i / parts.length, `Og‘iz harakati tovushga moslanmoqda… ${i + 1}/${parts.length}`);
      const { logProbs, frames, frameSeconds } = await recognize(loaded, audio);
      letters.push(alignLetters(logProbs, frames, vocab, texts[i], frameSeconds) ?? []);
    }
    return { words: [], letters };
  }
  const jobs = parts.flatMap((audio, part) => splitSpeech(audio, SAMPLE_RATE).map(([from, to]) => ({ part, from, to })));
  const total = jobs.reduce((s, j) => s + j.to - j.from, 0);
  const out: Word[][] = parts.map(() => []);
  const letters: LetterTime[][] = parts.map(() => []);
  let done = 0;
  for (const job of jobs) {
    progress(done / total, `Nutq yozilmoqda… ${Math.round((100 * done) / total)}%`);
    const { logProbs, frames, frameSeconds } = await recognize(loaded, parts[job.part].subarray(job.from, job.to));
    const offset = job.from / SAMPLE_RATE;
    const words = decodeCtc(logProbs, frames, vocab, frameSeconds, offset);
    out[job.part].push(...words);
    // yozilgan matnning o‘zi ham ovozga moslanadi: og‘iz har harfga qarab qimirlaydi
    const found = alignLetters(logProbs, frames, vocab, words.map((w) => w.text).join(' '), frameSeconds, offset);
    if (found?.length) {
      const last = letters[job.part].at(-1);
      if (last) letters[job.part].push([' ', last[2], found[0][1]]);
      letters[job.part].push(...found);
    }
    done += job.to - job.from;
  }
  return { words: out, letters };
}

self.onmessage = async (e: MessageEvent<AsrRequest & { id: number }>) => {
  current = e.data.id;
  try {
    post({ type: 'result', id: e.data.id, result: await transcribe(e.data) });
  } catch (error) {
    console.error(error);
    post({ type: 'error', id: e.data.id, message: error instanceof Error ? error.message : String(error) });
  }
};
