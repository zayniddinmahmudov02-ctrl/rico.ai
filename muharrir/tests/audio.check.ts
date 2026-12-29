import { describe, expect, it } from 'vitest';
import { decodeCtc } from '../src/ai/ctc';
import { melFeatures, MELS, SAMPLE_RATE } from '../src/ai/mel';
import { splitSpeech } from '../src/ai/segment';
import { speechRanges } from '../src/audio/analyze';
import { buildDuck, HOP, limit, normalizeGain, renderMix, type MixItem } from '../src/audio/mix';

/** berilgan oraliqlarda ton, qolgan joyda deyarli jimlik */
function speech(seconds: number, ranges: [number, number][], rate: number, level = 0.3): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const loud = ranges.some(([a, b]) => t >= a && t < b);
    out[i] = (loud ? level : 0.0005) * Math.sin(2 * Math.PI * 220 * t);
  }
  return out;
}

describe('jimlikni topish', () => {
  it('nutq oraliqlari zaxira bilan qaytadi, qisqa pauza kesilmaydi', () => {
    const data = speech(8, [[0.5, 2], [2.2, 3], [5, 7]], 16000);
    const ranges = speechRanges(data, 16000, 0, 8, { thresholdDb: null, minSilence: 0.5, padding: 0.1 });
    expect(ranges).toHaveLength(2);
    expect(ranges[0][0]).toBeCloseTo(0.4, 1);
    expect(ranges[0][1]).toBeCloseTo(3.1, 1);
    expect(ranges[1][0]).toBeCloseTo(4.9, 1);
  });

  it('uzun yozuv jimlikdan 15 s dan qisqa bo‘laklarga bo‘linadi', () => {
    const data = speech(40, [[0, 9], [9.6, 21], [22, 33], [34, 40]], SAMPLE_RATE);
    const parts = splitSpeech(data, SAMPLE_RATE);
    for (const [a, b] of parts) expect((b - a) / SAMPLE_RATE).toBeLessThanOrEqual(15);
    for (let i = 1; i < parts.length; i++) expect(parts[i][0]).toBeGreaterThanOrEqual(parts[i - 1][1]);
    // nutqning hech bir joyi tushib qolmaydi
    for (const t of [1, 8.9, 10, 20.9, 23, 32, 35, 39.5]) {
      expect(parts.some(([a, b]) => t * SAMPLE_RATE >= a && t * SAMPLE_RATE < b)).toBe(true);
    }
  });

  it('butunlay jim yozuvdan bo‘lak chiqmaydi', () => {
    expect(splitSpeech(new Float32Array(SAMPLE_RATE * 5), SAMPLE_RATE)).toEqual([]);
  });
});

describe('model kirishi va chiqishi', () => {
  it('mel: 80 qator, 10 ms qadam, har qator normallashtirilgan', () => {
    const bins = 257;
    const filterbank = new Float32Array(MELS * bins);
    for (let m = 0; m < MELS; m++) filterbank.fill(1, m * bins + m * 3, m * bins + m * 3 + 4);
    let seed = 1;
    const noise = Float32Array.from({ length: SAMPLE_RATE }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5);
    const { data, frames } = melFeatures(noise, filterbank);
    expect(frames).toBe(100);
    const row = data.subarray(10 * frames, 11 * frames);
    const mean = row.reduce((s, v) => s + v, 0) / frames;
    expect(mean).toBeCloseTo(0, 4);
    expect(Math.sqrt(row.reduce((s, v) => s + (v - mean) ** 2, 0) / (frames - 1))).toBeCloseTo(1, 2);
  });

  it('CTC: takror va bo‘sh belgi birlashadi, so‘z vaqtlari chiqadi', () => {
    const vocab = [' ', 'a', 'b', '!'];
    const blank = vocab.length;
    const path = [blank, 2, 2, 1, blank, 1, 0, 0, blank, 2, 3, blank];
    const logits = new Float32Array(path.length * 5).fill(-10);
    path.forEach((c, t) => (logits[t * 5 + c] = 0));
    const words = decodeCtc(logits, path.length, vocab, 0.1, 2);
    expect(words.map((w) => w.text)).toEqual(['baa', 'b!']);
    expect(words[0].start).toBeCloseTo(2.1);
    expect(words[0].end).toBeCloseTo(2.6);
  });
});

describe('miks', () => {
  const item = (data: Float32Array, music: boolean): MixItem => ({
    left: data, right: data, start: 0, length: data.length, offset: 0, gain: 1, fadeIn: 1, fadeOut: 1, loop: false, music,
  });

  it('nutq paytida musiqa pasayadi va keyin qaytadi', () => {
    const talk = speech(6, [[1, 2]], 48000);
    const duck = buildDuck([item(talk, false)], talk.length, 14);
    const at = (t: number) => duck[Math.round((t * 48000) / HOP)];
    expect(at(0.2)).toBeCloseTo(1, 2);
    expect(at(1.5)).toBeCloseTo(10 ** (-14 / 20), 2);
    expect(at(4)).toBeGreaterThan(0.95);
  });

  it('ovoz hech qachon qirqilmaydi', () => {
    const loud = new Float32Array(4800).fill(0.9);
    const [left] = renderMix({ items: [item(loud, false), item(loud, false)], duck: null, length: 4800 }, 0, 4800);
    expect(Math.max(...left)).toBeLessThan(1);
    expect(limit(0.5)).toBe(0.5);
  });

  it('balandlikni tekislash chegaralangan', () => {
    expect(normalizeGain(0.05, -18)).toBeCloseTo(2.52, 2);
    expect(normalizeGain(0.0001, -18)).toBe(6);
    expect(normalizeGain(0, -18)).toBe(1);
  });
});
