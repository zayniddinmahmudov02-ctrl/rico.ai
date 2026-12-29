/**
 * Sinov ovozi: matndan sun’iy, "nutqqa o‘xshash" signal (formant sintezi).
 * Tushunarli nutq emas — vaqt taqsimotini aniq ma’lum chegaralar bilan
 * tekshirish va namuna ko‘rsatish uchun.
 */
import { parseText, VOWELS } from './uzbek';

export interface TestVoice {
  samples: Float32Array;
  sampleRate: number;
  truth: { ch: string; start: number; end: number; word: number }[];
}

const FORMANTS: Record<string, [number, number]> = {
  a: [750, 1250], e: [520, 1850], i: [300, 2300], o: [550, 900], 'o‘': [450, 1100], u: [320, 750],
};

const UNVOICED = new Set(['p', 't', 'k', 'q', 'f', 's', 'sh', 'ch', 'x', 'h']);
const STOPS = new Set(['p', 't', 'k', 'q', 'b', 'd', 'g']);
const NOISY: Record<string, number> = { s: 6000, z: 5500, sh: 3000, ch: 3200, j: 2800, f: 4500, x: 1600, h: 1200 };

function resonator(freq: number, bandwidth: number, sampleRate: number) {
  const r = Math.exp((-Math.PI * bandwidth) / sampleRate);
  const c = 2 * r * Math.cos((2 * Math.PI * freq) / sampleRate);
  const gain = (1 - r) * Math.sqrt(1 - 2 * r * Math.cos((4 * Math.PI * freq) / sampleRate) + r * r);
  let y1 = 0;
  let y2 = 0;
  return (x: number) => {
    const y = gain * x + c * y1 - r * r * y2;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function synthesize(text: string, seed = 7): TestVoice {
  const sampleRate = 22050;
  const words = parseText(text);
  let state = seed >>> 0 || 1;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);

  const truth: TestVoice['truth'] = [];
  let t = 0.25;
  words.forEach((w, wi) => {
    const lastVowel = w.phones.map((p) => VOWELS.has(p.ch)).lastIndexOf(true);
    w.phones.forEach((p, i) => {
      const dur = p.weight * 0.092 * (i === lastVowel ? 1.2 : 1) * (0.85 + random() * 0.3);
      truth.push({ ch: p.ch, start: t, end: t + dur, word: wi });
      t += dur;
    });
    t += w.punct === '.' ? 0.55 : w.punct === ',' ? 0.3 : 0.02;
  });
  const samples = new Float32Array(Math.ceil((t + 0.25) * sampleRate));

  let phase = 0;
  for (const seg of truth) {
    const word = words[seg.word];
    const loud = word.emphatic ? 1 : 0.62;
    const from = Math.round(seg.start * sampleRate);
    const to = Math.round(seg.end * sampleRate);
    const vowel = FORMANTS[seg.ch];
    const [f1, f2] = vowel ?? [280, 1400];
    const r1 = resonator(f1, 90, sampleRate);
    const r2 = resonator(f2, 140, sampleRate);
    const noise = resonator(NOISY[seg.ch] ?? 2000, 900, sampleRate);
    const amp = vowel ? 1 : ['m', 'n', 'ng', 'l', 'r', 'y', 'v'].includes(seg.ch) ? 0.3 : 0.14;
    for (let i = from; i < to; i++) {
      const x = (i - from) / Math.max(1, to - from);
      phase += (135 + 25 * Math.sin(i / sampleRate * 3)) / sampleRate;
      const pulse = phase % 1 < 0.08 ? 1 : -0.087;
      let v = 0;
      if (!UNVOICED.has(seg.ch)) v += (r1(pulse) + 0.6 * r2(pulse)) * 5 * amp;
      if (NOISY[seg.ch]) v += noise(random() * 2 - 1) * (seg.ch === 'h' ? 0.35 : 0.6);
      // portlovchi undosh: avval jimlik, oxirida qisqa portlash
      if (STOPS.has(seg.ch)) v = x < 0.65 ? v * 0.12 : v * 0.5 + noise(random() * 2 - 1) * 0.35;
      const edge = Math.min(1, (i - from) / (sampleRate * 0.008), (to - i) / (sampleRate * 0.008));
      samples[i] = v * edge * loud;
    }
  }
  let peak = 1e-6;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] / peak) * 0.8 + (random() - 0.5) * 0.0008;
  return { samples, sampleRate, truth };
}

export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return new Uint8Array(buffer);
}
