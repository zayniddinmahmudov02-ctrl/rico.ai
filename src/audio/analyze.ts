/** Jimlik va nutq oraliqlari, to‘lqin shakli. Toza funksiyalar. */

/** Har `win` soniyalik bo‘lak balandligi, dBFS. */
export function envelope(data: Float32Array, sampleRate: number, win = 0.02): Float32Array {
  const size = Math.max(1, Math.round(sampleRate * win));
  const out = new Float32Array(Math.ceil(data.length / size));
  for (let w = 0; w < out.length; w++) {
    const from = w * size;
    const to = Math.min(data.length, from + size);
    let e = 0;
    for (let i = from; i < to; i++) e += data[i] * data[i];
    out[w] = 10 * Math.log10(e / Math.max(1, to - from) + 1e-10);
  }
  return out;
}

/** Yozuv shovqiniga moslashgan jimlik chegarasi, dBFS. */
export function autoThreshold(env: Float32Array): number {
  if (!env.length) return -40;
  const sorted = [...env].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const loud = sorted[Math.floor(sorted.length * 0.95)];
  // shovqin sathidan yuqori, lekin baland nutqdan kamida 12 dB past
  return Math.max(-55, Math.min(-30, Math.min(floor + 10, loud - 12)));
}

export interface SilenceOptions {
  /** null — avtomatik */
  thresholdDb: number | null;
  /** shundan qisqa jimlik kesilmaydi, soniya */
  minSilence: number;
  /** nutq atrofida qoldiriladigan zaxira, soniya */
  padding: number;
}

/** [from, to] ichidagi saqlanadigan (nutqli) oraliqlar, `from`ga nisbatan soniyada. */
export function speechRanges(data: Float32Array, sampleRate: number, from: number, to: number, o: SilenceOptions): [number, number][] {
  const win = 0.02;
  const part = data.subarray(Math.max(0, Math.round(from * sampleRate)), Math.min(data.length, Math.round(to * sampleRate)));
  const env = envelope(part, sampleRate, win);
  const threshold = o.thresholdDb ?? autoThreshold(envelope(data, sampleRate, win));
  const length = to - from;

  const bursts: [number, number][] = [];
  for (let i = 0; i < env.length; i++) {
    if (env[i] <= threshold) continue;
    const start = i;
    while (i + 1 < env.length && env[i + 1] > threshold) i++;
    bursts.push([start * win, (i + 1) * win]);
  }
  const merged: [number, number][] = [];
  for (const [a, b] of bursts) {
    const last = merged.at(-1);
    if (last && a - last[1] < o.minSilence) last[1] = b;
    else merged.push([a, b]);
  }
  const out: [number, number][] = [];
  for (const [a, b] of merged) {
    if (b - a < 0.08) continue; // yakka shiqillash
    const range: [number, number] = [Math.max(0, a - o.padding), Math.min(length, b + o.padding)];
    const last = out.at(-1);
    if (last && range[0] <= last[1]) last[1] = range[1];
    else out.push(range);
  }
  return out;
}

/** Vaqt chizig‘i uchun cho‘qqilar: soniyasiga `rate` qiymat, 0…1. */
export function peaks(data: Float32Array, sampleRate: number, rate = 50): Float32Array {
  const size = sampleRate / rate;
  const out = new Float32Array(Math.ceil(data.length / size));
  for (let w = 0; w < out.length; w++) {
    let max = 0;
    const to = Math.min(data.length, Math.round((w + 1) * size));
    for (let i = Math.round(w * size); i < to; i += 2) max = Math.max(max, Math.abs(data[i]));
    out[w] = Math.min(1, max);
  }
  return out;
}
