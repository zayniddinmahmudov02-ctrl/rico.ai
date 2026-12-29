/** O‘zbekcha nutqni matnga aylantirish (FastConformer CTC, int8). */
import type { InferenceSession } from 'onnxruntime-web';
import type { Word } from '../core/types';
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

async function transcribe({ parts }: AsrRequest): Promise<AsrResult> {
  model ??= load().catch((e) => {
    model = null;
    throw e;
  });
  const { session, vocab, filterbank } = await model;
  const jobs = parts.flatMap((audio, part) => splitSpeech(audio, SAMPLE_RATE).map(([from, to]) => ({ part, from, to })));
  const total = jobs.reduce((s, j) => s + j.to - j.from, 0);
  const out: Word[][] = parts.map(() => []);
  let done = 0;
  for (const job of jobs) {
    progress(done / total, `Nutq yozilmoqda… ${Math.round((100 * done) / total)}%`);
    const { data, frames } = melFeatures(parts[job.part].subarray(job.from, job.to), filterbank);
    const result = await session.run({
      features: new ort.Tensor('float32', data, [1, MELS, frames]),
      lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
    });
    const outFrames = Number(result.out_lengths.data[0]);
    const seconds = (job.to - job.from) / SAMPLE_RATE;
    out[job.part].push(...decodeCtc(
      result.log_probs.data as Float32Array, outFrames, vocab,
      seconds / result.log_probs.dims[1], job.from / SAMPLE_RATE,
    ));
    done += job.to - job.from;
  }
  return out;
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
