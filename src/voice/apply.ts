/** Yozuvdan ovozni o‘rganish va matnni shu ovozda o‘qish. */
import { tts } from '../ai/client';
import type { TtsRequest } from '../ai/protocol';
import { voiceProfile } from '../characters/catalog';
import { uid } from '../core/types';
import { VOICE_RATE } from '../features/script';
import { decodeAudio, resample, SR } from '../media/decode';
import type { Report } from '../ui/context';
import { baseFor, checkRecording, chunks, hush, leveled, loudness, MAX_SPEECH, medianPitch, speechOnly, VC_RATE } from './audio';
import { converter } from './client';
import { getSounds, getVoice, isMyVoice, saveVoice, type MyVoice } from './profiles';

const change = async (audio: Float32Array, from: number, to: number) => (await resample([audio], from, to))[0];

/** Mikrofon yozuvi yoki fayl → 16 kHz mono. */
export async function readRecording(blob: Blob): Promise<Float32Array> {
  const pcm = await decodeAudio(blob).catch((e) => {
    console.warn(e);
    throw new Error('Bu faylni o‘qib bo‘lmadi. Ovoz yozuvini tanlang (MP3, WAV, M4A, OGG).');
  });
  if (!pcm) throw new Error('Bu faylda ovoz yo‘q.');
  return change(pcm.left.map((v, i) => (v + pcm.right[i]) / 2), SR, VC_RATE);
}

/** `audio` — readRecording natijasi. O‘rganilgan ovoz saqlanadi. */
export async function learnVoice(name: string, audio: Float32Array, report: Report, signal: AbortSignal): Promise<MyVoice> {
  const { error } = checkRecording(audio);
  if (error) throw new Error(error);
  const speech = speechOnly(audio).slice(0, MAX_SPEECH * VC_RATE);
  const [sounds] = await converter.call({ op: 'learn', parts: chunks(leveled(speech)) }, report, signal);
  const voice: MyVoice = { id: `my-${uid()}`, name, base: baseFor(medianPitch(speech)), created: Date.now() };
  await saveVoice(voice, sounds);
  return voice;
}

/** Gaplarni tanlangan ovozda o‘qiydi: personaj, oddiy AI ovoz yoki foydalanuvchining o‘z ovozi. */
export async function speak(items: TtsRequest['items'], voiceId: string, report: Report, signal: AbortSignal): Promise<Float32Array[]> {
  if (!isMyVoice(voiceId)) return tts.call({ items, voice: voiceProfile(voiceId) }, report, signal);
  const [voice, sounds] = await Promise.all([getVoice(voiceId), getSounds(voiceId)]);
  if (!voice || !sounds) {
    throw new Error('Tanlangan ovoz bu kompyuterda yo‘q. «Ovoz» ro‘yxatidan boshqasini tanlang yoki ovozingizni qayta yozing.');
  }
  const audio = await tts.call({ items, voice: voiceProfile(voice.base) }, report, signal);
  const parts = await Promise.all(audio.map(async (a) => leveled(await change(a, VOICE_RATE, VC_RATE))));
  const mine = await converter.call({ op: 'convert', parts, sounds }, report, signal);
  // jimlik va balandlik asl AI ovozidagidek qoladi: tekislash o‘chirilgan bo‘lsa ham video past chiqmasin
  return Promise.all(mine.map(async (a, i) => {
    const quiet = hush(await change(a, VC_RATE, VOICE_RATE), audio[i], VOICE_RATE);
    return leveled(quiet, VOICE_RATE, loudness(audio[i], VOICE_RATE));
  }));
}
