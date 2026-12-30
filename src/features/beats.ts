/** Musiqaning ritmini topish: zarbalar kuchi → sur’at → zarbalar to‘ri. Toza funksiyalar. */

const HOP = 512;

/** har bo‘lakdagi yangi zarba kuchi */
function onsets(data: Float32Array, sampleRate: number): Float32Array {
  const count = Math.floor(data.length / HOP);
  const low = new Float32Array(count);
  const all = new Float32Array(count);
  const k = 1 - Math.exp((-2 * Math.PI * 180) / sampleRate);
  let y = 0;
  let prev = 0;
  for (let i = 0; i < count; i++) {
    for (let j = i * HOP; j < (i + 1) * HOP; j++) {
      y += k * (data[j] - y);
      low[i] += y * y;
      // farq signali — yuqori chastotalar (cymbal, urma)
      all[i] += (data[j] - prev) ** 2;
      prev = data[j];
    }
  }
  const out = new Float32Array(count);
  const rise = (e: Float32Array, i: number) => Math.max(0, Math.log10(e[i] + 1e-4) - Math.log10(e[i - 1] + 1e-4));
  for (let i = 1; i < count; i++) out[i] = rise(low, i) + 0.6 * rise(all, i);
  // atrofdagi o‘rtacha ayiriladi: faqat ajralib turgan zarbalar qoladi
  const around = Math.round((0.4 * sampleRate) / HOP);
  return out.map((v, i) => {
    let sum = 0;
    const from = Math.max(0, i - around);
    const to = Math.min(count, i + around + 1);
    for (let j = from; j < to; j++) sum += out[j];
    return Math.max(0, v - sum / (to - from));
  });
}

export interface Beats {
  bpm: number;
  /** zarba vaqtlari, soniya */
  beats: number[];
}

/** Ritm topilmasa (juda qisqa yoki zarbasiz ovoz) null. */
export function detectBeats(data: Float32Array, sampleRate: number): Beats | null {
  const env = onsets(data, sampleRate);
  const rate = sampleRate / HOP;
  if (env.length < rate * 4 || env.every((v) => v < 1e-3)) return null;
  const correlation = (lag: number) => {
    let sum = 0;
    for (let i = lag; i < env.length; i++) sum += env[i] * env[i - lag];
    return sum / (env.length - lag);
  };
  /** davr butun sonda emas: `times` barobarida xato ham shuncha kattalashadi — yonidagilarning eng kattasi */
  const around = (lag: number, times: number) => {
    let top = 0;
    for (let d = -Math.ceil(times / 2); d <= Math.ceil(times / 2); d++) top = Math.max(top, correlation(lag * times + d));
    return top;
  };
  let best = 0;
  let score = 0;
  for (let lag = Math.floor((rate * 60) / 180); lag <= Math.ceil((rate * 60) / 60); lag++) {
    // odamga tabiiy sur’at (≈115) ustun
    const weight = Math.exp(-0.5 * (Math.log2((60 * rate) / lag / 115) / 0.9) ** 2);
    // haqiqiy zarba ikki va to‘rt barobarida (yarim va butun takt) ham takrorlanadi:
    // sinkopali bass 1,5 zarbalik davrni kuchli ko‘rsatib aldamasin
    const s = (around(lag, 1) + 0.5 * (around(lag, 2) + around(lag, 4))) * weight;
    if (s > score) [best, score] = [lag, s];
  }
  if (!best || score < 1e-6) return null;
  // aniq qadam va boshlanish: to‘rdagi zarbalar yig‘indisi eng katta bo‘lsin
  let period = best;
  let offset = 0;
  let top = -1;
  for (let p = best - 1; p <= best + 1; p += 0.02) {
    for (let o = 0; o < p; o += 1) {
      let sum = 0;
      let n = 0;
      for (let t = o; t < env.length - 1; t += p, n++) {
        const i = Math.round(t);
        sum += Math.max(env[i], env[i - 1] ?? 0, env[i + 1] ?? 0);
      }
      const s = sum / Math.max(1, n);
      if (s > top) [top, period, offset] = [s, p, o];
    }
  }
  const beats: number[] = [];
  for (let t = offset; t < env.length; t += period) beats.push(Math.round((t / rate) * 1000) / 1000);
  return { bpm: Math.round((60 * rate) / period), beats };
}

/**
 * Fayldagi zarbalar → vaqt chizig‘i. `start`–`end` — ovoz elementining o‘rni,
 * `offset` — manbadagi boshlanishi, `length` — manba uzunligi (takrorlansa).
 */
export function timelineBeats(beats: number[], start: number, end: number, offset: number, length: number, loop: boolean): number[] {
  const span = Math.max(0.05, length - offset);
  const own = beats.map((b) => b - offset).filter((b) => b >= 0 && b < span);
  const out: number[] = [];
  for (let base = start; base < end; base += span) {
    for (const b of own) if (base + b < end) out.push(Math.round((base + b) * 1000) / 1000);
    if (!loop || !own.length) break;
  }
  return out;
}
