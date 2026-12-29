/**
 * NeMo AudioToMelSpectrogramPreprocessor bilan bir xil belgilar:
 * 16 kHz, preemphasis 0.97, Hann 25 ms, qadam 10 ms, n_fft 512, 80 mel,
 * log(x + 2^-24), per_feature normallashtirish.
 */
export const SAMPLE_RATE = 16000;
export const HOP = 160;
export const MELS = 80;
const WINDOW = 400;
const FFT = 512;
const BINS = FFT / 2 + 1;

const hann = Float64Array.from({ length: WINDOW }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (WINDOW - 1)));

const reverse = Uint16Array.from({ length: FFT }, (_, i) => {
  let r = 0;
  for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b);
  return r;
});
const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / FFT));
const sin = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / FFT));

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

/** `filterbank` — fb.bin: 80 × 257. Natija: [80, frames] (qatorma-qator). */
export function melFeatures(audio: Float32Array, filterbank: Float32Array): { data: Float32Array; frames: number } {
  if (filterbank.length !== MELS * BINS) throw new Error('Mel filtrlari fayli buzilgan (fb.bin).');
  const frames = Math.max(1, Math.floor(audio.length / HOP));
  const emphasized = new Float64Array(audio.length);
  for (let i = 0; i < audio.length; i++) emphasized[i] = audio[i] - (i ? 0.97 * audio[i - 1] : 0);

  // har mel filtri faqat o‘z chastota oralig‘ida nol emas
  const spans = Array.from({ length: MELS }, (_, m) => {
    let from = BINS, to = 0;
    for (let k = 0; k < BINS; k++) {
      if (filterbank[m * BINS + k]) {
        from = Math.min(from, k);
        to = k + 1;
      }
    }
    return [from, to];
  });

  const data = new Float32Array(MELS * frames);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const power = new Float64Array(BINS);
  // torch.stft(center=True): har kadr markazi t·HOP, 400 lik oyna 512 ichida o‘rtada
  const offset = (FFT - WINDOW) / 2 - FFT / 2;
  for (let t = 0; t < frames; t++) {
    re.fill(0);
    im.fill(0);
    for (let n = 0; n < WINDOW; n++) {
      const at = t * HOP + offset + n;
      if (at >= 0 && at < emphasized.length) re[reverse[n + (FFT - WINDOW) / 2]] = emphasized[at] * hann[n];
    }
    fft(re, im);
    for (let k = 0; k < BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MELS; m++) {
      let v = 0;
      for (let k = spans[m][0]; k < spans[m][1]; k++) v += filterbank[m * BINS + k] * power[k];
      data[m * frames + t] = Math.log(v + 2 ** -24);
    }
  }

  for (let m = 0; m < MELS; m++) {
    const row = data.subarray(m * frames, (m + 1) * frames);
    let mean = 0;
    for (const v of row) mean += v;
    mean /= frames;
    let variance = 0;
    for (const v of row) variance += (v - mean) ** 2;
    const std = Math.sqrt(variance / Math.max(1, frames - 1)) + 1e-5;
    for (let t = 0; t < frames; t++) row[t] = (row[t] - mean) / std;
  }
  return { data, frames };
}
