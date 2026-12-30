/**
 * Bitta ovozdan boshqa ovoz: tovush balandligi, tembr (formantlar) va tezlik
 * alohida o‘zgartiriladi. TD-PSOLA — balandlik davrlarni siljitib o‘zgaradi,
 * formantlar joyida qoladi; tembr esa qayta namunalash bilan suriladi.
 * Faqat toza funksiyalar.
 */

/** balandlikni baholash oralig‘i, Hz */
const MIN_F0 = 60;
const MAX_F0 = 450;
/** tahlil qadami, soniya */
const HOP = 0.01;

/** kubik (Catmull-Rom) qayta namunalash: chiqish uzunligi n / ratio */
export function resample(x: Float32Array, ratio: number): Float32Array {
  if (ratio === 1) return x;
  const out = new Float32Array(Math.floor(x.length / ratio));
  const at = (i: number) => x[Math.max(0, Math.min(x.length - 1, i))];
  for (let n = 0; n < out.length; n++) {
    const t = n * ratio;
    const i = Math.floor(t);
    const f = t - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out[n] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }
  return out;
}

/** Har qadamda davr uzunligi (namunalarda); ovozsiz joyda 0. */
export function periods(x: Float32Array, rate: number): Float32Array {
  const hop = Math.round(rate * HOP);
  const [shortest, longest] = [Math.floor(rate / MAX_F0), Math.ceil(rate / MIN_F0)];
  const window = longest;
  const out = new Float32Array(Math.ceil(x.length / hop));
  const score = new Float32Array(longest + 2);
  for (let f = 0; f < out.length; f++) {
    const start = Math.max(0, Math.min(x.length - window - longest - 2, f * hop - (window >> 1)));
    let energy = 0;
    for (let i = 0; i < window; i++) energy += (x[start + i] ?? 0) ** 2;
    if (energy / window < 1e-5) continue;
    let best = 0;
    for (let lag = shortest; lag <= longest; lag++) {
      let cross = 0;
      let other = 0;
      for (let i = 0; i < window; i += 2) {
        const a = x[start + i] ?? 0;
        const b = x[start + i + lag] ?? 0;
        cross += a * b;
        other += b * b;
      }
      score[lag] = cross / Math.sqrt((energy / 2) * other || 1);
      if (score[lag] > best) best = score[lag];
    }
    if (best < 0.45) continue;
    // ikki barobar davrga sakramaslik uchun: eng yaxshisiga yaqin birinchi cho‘qqi
    for (let lag = shortest + 1; lag < longest; lag++) {
      if (score[lag] >= best * 0.9 && score[lag] >= score[lag - 1] && score[lag] >= score[lag + 1]) {
        out[f] = lag;
        break;
      }
    }
  }
  // yakka xatolar: besh qo‘shnining medianasi
  return out.map((v, i) => {
    const near = Array.from(out.subarray(Math.max(0, i - 2), i + 3)).sort((a, b) => a - b);
    return v ? near[Math.floor(near.length / 2)] || v : v;
  });
}

interface Mark {
  at: number;
  period: number;
  voiced: boolean;
}

/** Tahlil belgilari: ovozli joyda har davrda bitta cho‘qqi, ovozsizda teng qadam. */
function marks(x: Float32Array, rate: number): Mark[] {
  const hop = Math.round(rate * HOP);
  const found = periods(x, rate);
  const out: Mark[] = [];
  let at = 0;
  let voiced = false;
  while (at < x.length) {
    const period = found[Math.min(found.length - 1, Math.floor(at / hop))];
    if (!period) {
      out.push({ at, period: hop, voiced: false });
      at += hop;
      voiced = false;
      continue;
    }
    // davr ichidagi eng katta qiymat; davom etayotgan ovozda oldingisidan bir davr keyin
    const reach = Math.round(period * (voiced ? 0.2 : 0.5));
    const center = voiced ? at : at + reach;
    let peak = center;
    for (let i = Math.max(0, center - reach); i <= Math.min(x.length - 1, center + reach); i++) {
      if (x[i] > (x[peak] ?? -Infinity)) peak = i;
    }
    const last = out.at(-1)?.at ?? -1;
    const mark = Math.max(last + Math.round(period * 0.6), peak);
    out.push({ at: mark, period, voiced: true });
    at = mark + Math.round(period);
    voiced = true;
  }
  return out;
}

/** Balandlikni `pitch`, uzunlikni `length` marta o‘zgartiradi; formantlar saqlanadi. */
export function psola(x: Float32Array, rate: number, pitch: number, length: number): Float32Array {
  const source = marks(x, rate);
  const out = new Float32Array(Math.round(x.length * length));
  const weight = new Float32Array(out.length);
  if (!source.length) return out;
  let at = 0;
  let k = 0;
  while (at < out.length) {
    const t = at / length;
    while (k + 1 < source.length && Math.abs(source[k + 1].at - t) <= Math.abs(source[k].at - t)) k++;
    const mark = source[k];
    const half = Math.round(mark.period);
    const center = Math.round(at);
    for (let i = -half; i <= half; i++) {
      const from = mark.at + i;
      const to = center + i;
      if (from < 0 || from >= x.length || to < 0 || to >= out.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (half + 1));
      out[to] += x[from] * w;
      weight[to] += w;
    }
    // ovozsiz tovushning balandligi o‘zgarmaydi
    at += Math.max(16, mark.voiced ? mark.period / pitch : mark.period);
  }
  for (let i = 0; i < out.length; i++) if (weight[i] > 1e-3) out[i] /= weight[i];
  return out;
}

export interface VoiceShape {
  pitch: number;
  formant: number;
  pace: number;
}

export function reshapeVoice(samples: Float32Array, rate: number, { pitch, formant, pace }: VoiceShape): Float32Array {
  if (pitch === 1 && formant === 1 && pace === 1) return samples;
  // qayta namunalash balandlik va formantni birga `formant` marta suradi, qolganini PSOLA tuzatadi
  const moved = resample(samples, formant);
  const out = psola(moved, rate, pitch / formant, formant / pace);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.99) for (let i = 0; i < out.length; i++) out[i] *= 0.99 / peak;
  return out;
}
