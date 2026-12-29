/** Ovozni tahlil qilish: balandlik konverti, pauzalar va to‘lqin cho‘qqilari. */

export const HOP = 0.01; // 10 ms

export interface Analysis {
  duration: number;
  /** har 10 ms uchun normallashtirilgan balandlik, 0..1 */
  energy: Float32Array;
  /** ovoz bor oraliqlar, soniyada */
  segments: [number, number][];
  /** to‘lqin shakli: har 2.5 ms uchun eng katta amplituda (0..1) */
  peaks: Float32Array;
  peakStep: number;
}

export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

export function analyze(samples: Float32Array, sampleRate: number): Analysis {
  const duration = samples.length / sampleRate;
  const hop = sampleRate * HOP;
  const win = Math.round(sampleRate * 0.02);
  const n = Math.max(1, Math.ceil(duration / HOP));
  const db = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const start = Math.max(0, Math.round((f + 0.5) * hop - win / 2));
    const end = Math.min(samples.length, start + win);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    db[f] = 10 * Math.log10(sum / Math.max(1, end - start) + 1e-10);
  }

  const sorted = Float32Array.from(db).sort();
  const q = (x: number) => sorted[Math.min(n - 1, Math.floor(x * n))];
  const peak = q(0.97);
  // shovqin sathi: juda jim yozuvda ham cho‘qqidan 55 dB pastdan past emas
  const floor = Math.max(q(0.08), peak - 55);
  const range = Math.max(8, peak - floor);
  const threshold = Math.max(floor + range * 0.22, peak - 36);

  const energy = new Float32Array(n);
  for (let f = 0; f < n; f++) energy[f] = Math.min(1, Math.max(0, (db[f] - floor) / range));

  // Ovozli bo‘laklar: qisqa uzilishlar (portlovchi undoshlar) pauza emas
  const raw: [number, number][] = [];
  if (peak > -65) {
    for (let f = 0; f < n; f++) {
      if (db[f] <= threshold) continue;
      const last = raw[raw.length - 1];
      if (last && f - last[1] < 16) last[1] = f + 1;
      else raw.push([f, f + 1]);
    }
  }
  const segments = raw
    .filter(([a, b]) => b - a >= 6)
    .map(([a, b]): [number, number] => [a * HOP, Math.min(duration, b * HOP)]);

  const peakStep = 0.0025;
  const peaks = new Float32Array(Math.max(1, Math.ceil(duration / peakStep)));
  let top = 1e-6;
  for (let i = 0; i < samples.length; i++) {
    const k = Math.floor(i / sampleRate / peakStep);
    const v = Math.abs(samples[i]);
    if (v > peaks[k]) peaks[k] = v;
    if (v > top) top = v;
  }
  for (let i = 0; i < peaks.length; i++) peaks[i] /= top;

  return { duration, energy, segments, peaks, peakStep };
}

export function energyAt(a: Analysis, t: number): number {
  const x = Math.min(a.energy.length - 1, Math.max(0, t / HOP - 0.5));
  const i = Math.floor(x);
  const j = Math.min(a.energy.length - 1, i + 1);
  return a.energy[i] + (a.energy[j] - a.energy[i]) * (x - i);
}
