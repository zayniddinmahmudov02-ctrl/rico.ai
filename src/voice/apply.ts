/** Yozuvdan ovozni o‘rganish va AI o‘qigan gaplarni shu ovozga o‘tkazish. */
import { uid } from '../core/types';
import { VOICE_RATE } from '../features/script';
import { decodeAudio, resample, SR } from '../media/decode';
import type { Report } from '../ui/context';
import { baseFor, checkRecording, chunks, medianPitch, speechOnly, VC_RATE } from './audio';
import { converter } from './client';
import { saveVoice, type MyVoice } from './profiles';

const change = async (audio: Float32Array, from: number, to: number) => (await resample([audio], from, to))[0];

/** Fayl yoki mikrofon yozuvi → 22,05 kHz mono. */
export async function readRecording(blob: Blob): Promise<Float32Array> {
  const pcm = await decodeAudio(blob).catch(() => {
    throw new Error('Bu faylni o‘qib bo‘lmadi. Ovoz yozuvi (MP3, WAV, M4A, OGG) tanlang.');
  });
  if (!pcm) throw new Error('Faylda ovoz yo‘q.');
  const mono = pcm.left.map((v, i) => (v + pcm.right[i]) / 2);
  return change(mono, SR, VC_RATE);
}

const embed = async (audio: Float32Array, report: Report, signal: AbortSignal) =>
  (await converter.call({ op: 'embed', parts: chunks(audio, VC_RATE, 10) }, report, signal))[0];

/** `audio` — readRecording natijasi. Ovoz saqlanadi va qaytariladi. */
export async function learnVoice(name: string, audio: Float32Array, report: Report, signal: AbortSignal): Promise<MyVoice> {
  const { error } = checkRecording(audio, VC_RATE);
  if (error) throw new Error(error);
  report(null, 'Yozuv tahlil qilinmoqda…');
  const speech = speechOnly(audio, VC_RATE);
  const target = await embed(speech, report, signal);
  signal.throwIfAborted();
  const voice: MyVoice = { id: `my-${uid()}`, name, base: baseFor(medianPitch(speech, VC_RATE)), target, created: Date.now() };
  await saveVoice(voice);
  return voice;
}

/** asosiy ovoz tembrini aniqlash uchun yetarli namuna, soniya */
const SOURCE_SECONDS = 40;

/** AI o‘qigan gaplar (24 kHz) → xuddi shu gaplar foydalanuvchi ovozida, o‘sha uzunlikda. */
export async function toMyVoice(voice: MyVoice, sentences: Float32Array[], report: Report, signal: AbortSignal): Promise<Float32Array[]> {
  report(null, 'Ovoz sizning ovozingizga o‘tkazilmoqda…');
  const parts = await Promise.all(sentences.map((s) => change(s, VOICE_RATE, VC_RATE)));

  // asl tembr aynan shu ishda aytilgan gaplardan olinadi: o‘qish uslubiga mos keladi
  const sample = new Float32Array(Math.min(SOURCE_SECONDS * VC_RATE, parts.reduce((n, p) => n + p.length, 0)));
  let at = 0;
  for (const part of parts) {
    sample.set(part.subarray(0, sample.length - at), at);
    at += part.length;
    if (at >= sample.length) break;
  }
  const source = await embed(speechOnly(sample, VC_RATE), report, signal);

  const converted = await converter.call({ op: 'convert', parts, source, target: voice.target }, report, signal);
  return Promise.all(converted.map((a) => change(a, VC_RATE, VOICE_RATE)));
}
