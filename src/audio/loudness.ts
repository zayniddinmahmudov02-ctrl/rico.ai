/**
 * Yakuniy balandlik: ITU-R BS.1770 bo‘yicha −14 LUFS va cho‘qqi −1 dB (Reels va
 * YouTube uchun). Toza funksiyalar; ovoz bo‘lak-bo‘lak o‘qiladi, butun miks
 * xotiraga olinmaydi.
 */

export const TARGET_LUFS = -14;
/** −1 dBFS; namunalar orasidagi cho‘qqi uchun ozgina zaxira bilan */
export const CEILING = 10 ** (-1.2 / 20);
/** cheklagich egri chizig‘ining qadami: 1 ms @ 48 kHz */
export const LIMIT_HOP = 48;
/** balandlik o‘lchov qadami: 100 ms @ 48 kHz (blok — 4 qadam) */
const STEP = 4800;

export interface Master {
  gain: number;
  /** cheklagich koeffitsiyenti, har LIMIT_HOP namunada */
  envelope: Float32Array;
}

/** K-vaznlash filtrlari (48 kHz): yuqori shelf va yuqori o‘tkazgich. */
const STAGES = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1, -2, 1, -1.99004745483398, 0.99007225036621],
] as const;

/** Bitta kanal filtri; holat bo‘laklar orasida saqlanadi. */
function weighting() {
  const state = [0, 0, 0, 0];
  return (x: number) => {
    let v = x;
    for (let s = 0; s < 2; s++) {
      const [b0, b1, b2, a1, a2] = STAGES[s];
      const y = b0 * v + state[s * 2];
      state[s * 2] = b1 * v - a1 * y + state[s * 2 + 1];
      state[s * 2 + 1] = b2 * v - a2 * y;
      v = y;
    }
    return v;
  };
}

const lufs = (energy: number) => -0.691 + 10 * Math.log10(energy);

/** 100 ms lik energiyalardan integral balandlik (400 ms blok, ikki darvoza). Jim bo‘lsa −Infinity. */
export function gatedLoudness(steps: ArrayLike<number>): number {
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= steps.length; i++) blocks.push((steps[i] + steps[i + 1] + steps[i + 2] + steps[i + 3]) / 4);
  // 400 ms dan qisqa ovoz — bitta blok
  if (!blocks.length && steps.length) blocks.push(Array.from(steps).reduce((a, b) => a + b, 0) / steps.length);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const loud = blocks.filter((e) => e > 0 && lufs(e) > -70);
  if (!loud.length) return -Infinity;
  const gate = lufs(mean(loud)) - 10;
  return lufs(mean(loud.filter((e) => lufs(e) > gate)));
}

export interface Meter {
  add(left: Float32Array, right: Float32Array): void;
  /** tugagach: 100 ms energiyalar va 1 ms cho‘qqilar */
  done(): { steps: number[]; peaks: number[] };
}

export function meter(): Meter {
  const filters = [weighting(), weighting()];
  const steps: number[] = [];
  const peaks: number[] = [];
  let sum = 0;
  let filled = 0;
  let peak = 0;
  let inPeak = 0;
  return {
    add(left, right) {
      for (let i = 0; i < left.length; i++) {
        const a = filters[0](left[i]);
        const b = filters[1](right[i]);
        sum += a * a + b * b;
        if (++filled === STEP) {
          steps.push(sum / STEP);
          sum = 0;
          filled = 0;
        }
        peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        if (++inPeak === LIMIT_HOP) {
          peaks.push(peak);
          peak = 0;
          inPeak = 0;
        }
      }
    },
    done() {
      if (filled > STEP / 2) steps.push(sum / filled);
      if (inPeak) peaks.push(peak);
      return { steps, peaks };
    },
  };
}

/** Cho‘qqilar CEILING dan oshmaydigan silliq koeffitsiyent: 5 ms oldindan pasayadi, ~80 ms da qaytadi. */
export function limiterEnvelope(peaks: ArrayLike<number>, gain: number): Float32Array {
  const n = peaks.length;
  const out = new Float32Array(n + 1);
  const need = (k: number) => {
    const p = (peaks[k] ?? 0) * gain;
    return p > CEILING ? CEILING / p : 1;
  };
  let current = 1;
  for (let k = 0; k <= n; k++) {
    let floor = 1;
    // qo‘shni bloklar ham: chiziqli oraliqda cho‘qqi chiqib ketmasin
    for (let j = Math.max(0, k - 1); j <= k + 5; j++) floor = Math.min(floor, need(j));
    current = floor < current ? floor : current + (floor - current) * 0.012;
    out[k] = current;
  }
  return out;
}

/** O‘lchovdan yakuniy kuchaytirish va cheklagich; cheklagich olgan balandlik qisman qaytariladi. */
export function masterFor({ steps, peaks }: { steps: number[]; peaks: number[] }, target = TARGET_LUFS): Master {
  const measured = gatedLoudness(steps);
  if (!Number.isFinite(measured)) return { gain: 1, envelope: new Float32Array(0) };
  const clamp = (g: number) => Math.max(0.1, Math.min(8, g));
  let gain = clamp(10 ** ((target - measured) / 20));
  let envelope = limiterEnvelope(peaks, gain);
  const perStep = STEP / LIMIT_HOP;
  for (let pass = 0; pass < 2; pass++) {
    // cheklangan signalning taxminiy balandligi: har blok energiyasi koeffitsiyent kvadratiga ko‘payadi
    const limited = steps.map((e, i) => {
      let sum = 0;
      let count = 0;
      for (let k = i * perStep; k < (i + 1) * perStep && k < envelope.length; k++) {
        sum += envelope[k] ** 2;
        count++;
      }
      return e * gain * gain * (count ? sum / count : 1);
    });
    const now = gatedLoudness(limited);
    gain = clamp(gain * 10 ** ((target - now) / 20));
    envelope = limiterEnvelope(peaks, gain);
  }
  return { gain, envelope };
}

/** `at` — miksdagi namuna raqami */
export function masterGain(master: Master, at: number): number {
  const pos = at / LIMIT_HOP;
  const k = Math.floor(pos);
  const a = master.envelope[k] ?? 1;
  return master.gain * (a + ((master.envelope[k + 1] ?? a) - a) * (pos - k));
}
