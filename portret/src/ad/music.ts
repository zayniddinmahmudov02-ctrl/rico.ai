/** Fon musiqasi: nutq paytida pasayadi. Hammasi brauzerda, qurilmadan chiqmaydi. */
import { smooth } from '../anim/pose';
import type { AdSettings } from './settings';

export const CURVE_STEP = 0.02;
const ATTACK = 0.2;
const RELEASE = 0.5;

/** Qisqa uzilishlar birlashtiriladi — musiqa so‘zlar orasida "sakramaydi". */
export function speechRanges(segments: [number, number][], join = 0.6): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of segments) {
    const last = out[out.length - 1];
    if (last && a - last[1] < join) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Har 20 ms uchun musiqa balandligi (0..1). */
export function musicCurve(segments: [number, number][], duration: number, set: AdSettings['music']): Float32Array {
  const ranges = speechRanges(segments);
  const out = new Float32Array(Math.max(2, Math.floor(duration / CURVE_STEP) + 1));
  for (let i = 0; i < out.length; i++) {
    const t = i * CURVE_STEP;
    let speech = 0;
    for (const [a, b] of ranges) {
      const k = t < a ? smooth(1 - (a - t) / ATTACK) : t > b ? smooth(1 - (t - b) / RELEASE) : 1;
      if (k > speech) speech = k;
    }
    const fade = smooth(t / 0.3) * smooth((duration - t) / 0.8);
    out[i] = set.volume * (1 - (1 - set.duck) * speech) * fade;
  }
  return out;
}

/** Nutq va musiqani eksport uchun bitta yo‘lga qo‘shadi. */
export async function mixAudio(speech: AudioBuffer, music: AudioBuffer, curve: Float32Array): Promise<AudioBuffer> {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(speech.duration * rate), rate);
  const voice = ctx.createBufferSource();
  voice.buffer = speech;
  voice.connect(ctx.destination);
  voice.start();
  const back = ctx.createBufferSource();
  back.buffer = music;
  back.loop = true; // qisqa musiqa takrorlanadi
  const gain = ctx.createGain();
  gain.gain.setValueCurveAtTime(curve, 0, speech.duration);
  back.connect(gain).connect(ctx.destination);
  back.start();
  const mixed = await ctx.startRendering();
  // qo‘shilganda chegaradan chiqsa, butun yo‘l birga pasaytiriladi
  let peak = 0;
  for (let c = 0; c < mixed.numberOfChannels; c++) for (const v of mixed.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.99) {
    for (let c = 0; c < mixed.numberOfChannels; c++) {
      const data = mixed.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] *= 0.99 / peak;
    }
  }
  return mixed;
}
