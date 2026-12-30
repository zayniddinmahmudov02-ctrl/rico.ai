/** O‘zbekcha ovoz sintezi (Gapiring Edge v2). */
import { reshapeVoice } from '../audio/voice';
import { cachedFetch, download, TTS_BASE, TTS_FILES } from './models';
import { megabytes, type TtsRequest, type TtsResult, type WorkerMessage } from './protocol';
import { PocketTTS } from './vendor/pocket_tts.js';

let model: Promise<PocketTTS> | null = null;
let current = 0;

const post = (message: WorkerMessage<TtsResult>, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
const progress = (ratio: number | null, text: string) => post({ type: 'progress', id: current, ratio, text });

async function load(): Promise<PocketTTS> {
  await download(TTS_FILES, (loaded, total) => progress(loaded / total, `Ovoz modeli yuklanmoqda (faqat birinchi safar): ${megabytes(loaded, total)}`));
  progress(null, 'Ovoz modeli ishga tushirilmoqda…');
  return new PocketTTS().load(TTS_BASE, () => {}, (url) => cachedFetch(url));
}

async function speak({ items, voice }: TtsRequest): Promise<TtsResult> {
  model ??= load().catch((e) => {
    model = null;
    throw e;
  });
  const tts = await model;
  const out: TtsResult = [];
  for (const [i, { text, role, manner }] of items.entries()) {
    progress(i / items.length, `Ovoz yozilmoqda… ${i + 1} / ${items.length}`);
    const chunks: Float32Array[] = [];
    await tts.say(text, (audio) => chunks.push(audio), { voice: voice.base, role, manner });
    const whole = new Float32Array(chunks.reduce((s, c) => s + c.length, 0));
    let at = 0;
    for (const chunk of chunks) {
      whole.set(chunk, at);
      at += chunk.length;
    }
    out.push(reshapeVoice(whole, tts.meta.sample_rate, voice));
  }
  return out;
}

self.onmessage = async (e: MessageEvent<TtsRequest & { id: number }>) => {
  current = e.data.id;
  try {
    const result = await speak(e.data);
    post({ type: 'result', id: e.data.id, result }, result.map((r) => r.buffer));
  } catch (error) {
    console.error(error);
    post({ type: 'error', id: e.data.id, message: error instanceof Error ? error.message : String(error) });
  }
};
