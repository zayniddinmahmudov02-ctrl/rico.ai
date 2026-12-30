/**
 * Ovozni o‘rganish va almashtirish uchun toza hisoblar: OpenVoice spektrogrammasi,
 * yozuv sifatini tekshirish, jimlikni olib tashlash va uzun ovozni bo‘laklash.
 */
import { periods } from '../audio/voice';

/** OpenVoice V2 konvertori ishlaydigan chastota */
export const VC_RATE = 22050;
export const FFT = 1024;
export const HOP = 256;
export const BINS = FFT / 2 + 1;
const PAD = (FFT - HOP) / 2;

const hann = Float64Array.from({ length: FFT }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / FFT));
const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT));
const sin = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT));
const reverse = Uint16Array.from({ length: FFT }, (_, i) => {
  let r = 0;
  for (let b = 0; b < Math.log2(FFT); b++) r |= ((i >> b) & 1) << (Math.log2(FFT) - 1 - b);
  return r;
});

/** o‘rnida hisoblanadigan radix-2 FFT (kirish bit-teskari tartibda) */
function fft(re: Float64Array, im: Float64Array) {
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    const step = FFT / size;
    for (let start = 0; start < FFT; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const wr = cos[k * step], wi = sin[k * step];
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/**
 * OpenVoice `spectrogram_torch` bilan bir xil chiziqli amplituda spektri.
 * Natija kadrma-kadr: data[t * BINS + k].
 */
export function spectrogram(audio: Float32Array): { data: Float32Array; frames: number } {
  if (audio.length <= PAD) throw new Error('Ovoz juda qisqa.');
  const padded = new Float32Array(audio.length + 2 * PAD);
  padded.set(audio, PAD);
  for (let i = 0; i < PAD; i++) {
    padded[PAD - 1 - i] = audio[i + 1];
    padded[PAD + audio.length + i] = audio[audio.length - 2 - i];
  }
  const frames = Math.max(1, 1 + Math.floor((padded.length - FFT) / HOP));
  const data = new Float32Array(frames * BINS);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let t = 0; t < frames; t++) {
    im.fill(0);
    for (let n = 0; n < FFT; n++) re[reverse[n]] = (padded[t * HOP + n] ?? 0) * hann[n];
    fft(re, im);
    for (let k = 0; k < BINS; k++) data[t * BINS + k] = Math.sqrt(re[k] * re[k] + im[k] * im[k] + 1e-6);
  }
  return { data, frames };
}

const FRAME = 0.02;

function levels(audio: Float32Array, rate: number): number[] {
  const size = Math.round(rate * FRAME);
  const out: number[] = [];
  for (let at = 0; at + size <= audio.length; at += size) {
    let energy = 0;
    for (let i = at; i < at + size; i++) energy += audio[i] * audio[i];
    out.push(10 * Math.log10(energy / size + 1e-10));
  }
  return out;
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? -100;
};

/** Faqat gapirilgan qismlar, pauzalarsiz. */
export function speechOnly(audio: Float32Array, rate: number): Float32Array {
  const size = Math.round(rate * FRAME);
  const db = levels(audio, rate);
  const threshold = Math.max(-50, percentile(db, 0.95) - 30);
  const loud = db.map((v) => v > threshold);
  // so‘z boshi va oxiri kesilib qolmasin
  const keep = loud.map((_, i) => loud.slice(Math.max(0, i - 4), i + 5).some(Boolean));
  const out = new Float32Array(keep.filter(Boolean).length * size);
  let at = 0;
  keep.forEach((use, i) => {
    if (!use) return;
    out.set(audio.subarray(i * size, (i + 1) * size), at);
    at += size;
  });
  return out;
}

/** yozuvdagi eng kam nutq, soniya */
export const MIN_SPEECH = 12;

export interface Quality {
  /** pauzalarsiz nutq uzunligi */
  speech: number;
  /** saqlashga to‘sqinlik qiladigan kamchilik */
  error: string | null;
  warnings: string[];
}

export function checkRecording(audio: Float32Array, rate: number): Quality {
  const db = levels(audio, rate);
  const loud = percentile(db, 0.95);
  const speech = speechOnly(audio, rate).length / rate;
  const warnings: string[] = [];
  let error: string | null = null;
  if (loud < -45) error = 'Ovoz deyarli eshitilmayapti. Mikrofonni tekshiring va qayta yozing.';
  else if (speech < MIN_SPEECH) {
    error = `Nutq ${speech.toFixed(0)} s — kamida ${MIN_SPEECH} s kerak. Matnni oxirigacha o‘qing.`;
  }
  let clipped = 0;
  for (const v of audio) if (Math.abs(v) > 0.99) clipped++;
  if (clipped > audio.length * 0.001) warnings.push('Ovoz juda baland yozilgan va buzilgan joylari bor. Mikrofondan sal uzoqroq gapiring.');
  if (!error && loud < -32) warnings.push('Ovoz past yozilgan. Mikrofonga yaqinroq gapirsangiz, natija yaxshiroq bo‘ladi.');
  if (!error && loud - percentile(db, 0.05) < 25) warnings.push('Shovqin ko‘p. Tinchroq xonada yozsangiz, ovoz aniqroq o‘xshaydi.');
  return { speech, error, warnings };
}

/** O‘rtacha (median) asosiy ton, Hz; ovozli joy bo‘lmasa 0. */
export function medianPitch(audio: Float32Array, rate: number): number {
  const found = [...periods(audio, rate)].filter(Boolean).sort((a, b) => a - b);
  return found.length ? rate / found[Math.floor(found.length / 2)] : 0;
}

/** shu balandlikdan yuqori ovozga ayol asosiy ovozi mos keladi, Hz */
export const PITCH_SPLIT = 165;

export const baseFor = (pitch: number): 'f1' | 'm1' => (pitch >= PITCH_SPLIT ? 'f1' : 'm1');

/**
 * Uzun ovozni `max` soniyadan oshmaydigan bo‘laklarga bo‘ladi, kesish joyi —
 * bo‘lak oxiridagi eng sokin nuqta.
 */
export function chunks(audio: Float32Array, rate: number, max = 12): Float32Array[] {
  const limit = Math.round(max * rate);
  const size = Math.round(rate * FRAME);
  const out: Float32Array[] = [];
  let from = 0;
  while (audio.length - from > limit) {
    let best = from + limit;
    let quiet = Infinity;
    for (let at = from + Math.round(limit * 0.6); at + size <= from + limit; at += size) {
      let energy = 0;
      for (let i = at; i < at + size; i++) energy += audio[i] * audio[i];
      if (energy < quiet) {
        quiet = energy;
        best = at + (size >> 1);
      }
    }
    out.push(audio.subarray(from, best));
    from = best;
  }
  out.push(audio.subarray(from));
  return out;
}
