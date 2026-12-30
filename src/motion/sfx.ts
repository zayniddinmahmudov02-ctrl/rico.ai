/**
 * Ovoz effektlari shu yerning o‘zida sintez qilinadi: tashqi fayl, yuklash va
 * litsenziya kerak emas. Tasodifiylik urug‘li, shuning uchun eshitilgani bilan
 * eksport qilingani bir xil.
 */
import { SR } from '../media/decode';
import type { SfxName } from './styles';

/** effekt voqeadan shuncha soniya oldin boshlanadi (cho‘qqisi voqeaga tushsin) */
export const SFX_LEAD: Partial<Record<SfxName, number>> = { whoosh: 0.25, swish: 0.11, riser: 0.98 };

/** effektlarning o‘zaro nisbati; umumiy balandlik — `mix.sfxVolume` (odatda yarmi) */
export const SFX_GAIN: Record<SfxName, number> = {
  whoosh: 0.34, swish: 0.24, impact: 0.42, boom: 0.4, riser: 0.2, pop: 0.22, boing: 0.22, click: 0.2, beep: 0.14,
  blip: 0.13, power: 0.2, glitch: 0.18, zap: 0.16, chime: 0.2, sparkle: 0.18, tape: 0.24, punch: 0.4, type: 0.14,
};

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** chastotasi o‘zgaradigan to‘lqin uchun faza yig‘uvchi (0…1) */
function phase() {
  let p = 0;
  return (hz: number) => (p = (p + hz / SR) % 1);
}

const sine = (p: number) => Math.sin(2 * Math.PI * p);
const square = (p: number) => (p < 0.5 ? 1 : -1);

/** holat o‘zgaruvchili rezonans filtr */
function bandpass(q: number) {
  let low = 0;
  let band = 0;
  return (x: number, hz: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(hz, SR / 7)) / SR);
    low += f * band;
    band += f * (x - low - q * band);
    return band;
  };
}

function lowpass(hz: number) {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / SR);
  let y = 0;
  return (x: number) => (y += k * (x - y));
}

function render(seconds: number, sample: (t: number, u: number) => number): Float32Array {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) out[i] = sample(i / SR, i / out.length);
  return out;
}

const RECIPES: Record<SfxName, () => Float32Array> = {
  whoosh: () => {
    const noise = random(11);
    const filter = bandpass(0.6);
    return render(0.5, (_, u) => filter(noise(), 300 + 2800 * Math.sin(Math.PI * u) ** 1.5) * Math.sin(Math.PI * u) ** 2);
  },
  swish: () => {
    const noise = random(12);
    const filter = bandpass(0.5);
    return render(0.24, (_, u) => filter(noise(), 1500 + 4000 * u) * Math.sin(Math.PI * u) ** 2);
  },
  impact: () => {
    const noise = random(13);
    const osc = phase();
    return render(0.8, (t) => sine(osc(45 + 110 * Math.exp(-t * 14))) * Math.exp(-t * 5) + noise() * Math.exp(-t * 60) * 0.5);
  },
  boom: () => {
    const noise = random(14);
    const osc = phase();
    const soft = lowpass(180);
    return render(1.6, (t) => sine(osc(36 + 55 * Math.exp(-t * 5))) * Math.exp(-t * 2.4) + soft(noise()) * Math.exp(-t * 3) * 1.4);
  },
  riser: () => {
    const noise = random(15);
    const filter = bandpass(0.4);
    const osc = phase();
    return render(1, (_, u) => (filter(noise(), 200 + 3800 * u * u) * 0.8 + sine(osc(300 + 900 * u)) * 0.25) * u * u);
  },
  pop: () => {
    const osc = phase();
    return render(0.1, (_, u) => sine(osc(320 + 900 * u)) * Math.sin(Math.PI * u));
  },
  boing: () => {
    const osc = phase();
    return render(0.5, (t, u) => sine(osc(220 + 260 * u + 110 * Math.sin(2 * Math.PI * 15 * t) * (1 - u))) * Math.exp(-t * 6));
  },
  click: () => {
    const noise = random(16);
    return render(0.05, (t) => sine(2200 * t) * Math.exp(-t * 150) + noise() * Math.exp(-t * 500) * 0.4);
  },
  beep: () => {
    const osc = phase();
    return render(0.16, (t, u) => {
      const p = osc(t < 0.07 ? 880 : 1320);
      return (sine(p) + 0.3 * sine((3 * p) % 1)) * Math.min(1, t * 400) * Math.min(1, (1 - u) * 8);
    });
  },
  blip: () => {
    const osc = phase();
    return render(0.12, (t, u) => square(osc(t < 0.06 ? 660 : 990)) * (1 - u));
  },
  power: () => {
    const osc = phase();
    return render(0.6, (_, u) => {
      const p = osc(180 * 2 ** (u * 3));
      return (sine(p) + 0.3 * sine((2 * p) % 1)) * Math.sin(Math.PI * u) ** 1.2;
    });
  },
  glitch: () => {
    const noise = random(17);
    const pick = random(18);
    const osc = phase();
    let hz = 400;
    let kind = 0;
    let slot = -1;
    return render(0.35, (t, u) => {
      const now = Math.floor(t / 0.025);
      if (now !== slot) {
        slot = now;
        hz = 120 + Math.abs(pick()) * 2600;
        kind = Math.abs(pick());
      }
      const p = osc(hz);
      return (kind < 0.35 ? noise() : kind < 0.8 ? square(p) * 0.6 : 0) * (1 - u * 0.6);
    });
  },
  zap: () => {
    const osc = phase();
    return render(0.22, (t) => (2 * osc(120 + 2400 * Math.exp(-t * 18)) - 1) * Math.exp(-t * 10));
  },
  chime: () => render(1.2, (t) => [1047, 1568, 2093, 2637].reduce((s, hz, i) => s + sine(hz * t) * Math.exp(-t * (3 + i)) / (i + 1), 0)),
  sparkle: () => {
    const pick = random(19);
    const pings = Array.from({ length: 7 }, (_, i) => ({ at: i * 0.06, hz: 2200 + Math.abs(pick()) * 2600 }));
    return render(0.7, (t) => pings.reduce((s, p) => (t < p.at ? s : s + sine(p.hz * (t - p.at)) * Math.exp(-(t - p.at) * 18)), 0));
  },
  tape: () => {
    const noise = random(20);
    const soft = lowpass(2500);
    return render(0.55, (t, u) => soft(noise()) * (0.6 + 0.4 * sine(11 * t)) * Math.sin(Math.PI * u) + noise() * Math.exp(-t * 90) * 0.6);
  },
  punch: () => {
    const noise = random(21);
    const soft = lowpass(1400);
    const osc = phase();
    return render(0.3, (t) => sine(osc(55 + 140 * Math.exp(-t * 30))) * Math.exp(-t * 12) + soft(noise()) * Math.exp(-t * 28) * 1.6);
  },
  type: () => {
    const noise = random(22);
    const filter = bandpass(0.8);
    return render(0.05, (t) => filter(noise(), 3500) * Math.exp(-t * 130));
  },
};

const cache = new Map<SfxName, Float32Array>();

/** 48 kHz mono, cho‘qqisi 0,9; oxiri nolga tushadi (shiqillash bo‘lmaydi). */
export function sfxWave(name: SfxName): Float32Array {
  let wave = cache.get(name);
  if (!wave) {
    wave = RECIPES[name]();
    let peak = 0;
    for (const v of wave) peak = Math.max(peak, Math.abs(v));
    const tail = Math.min(wave.length, Math.round(SR * 0.004));
    for (let i = 0; i < wave.length; i++) wave[i] *= (0.9 / (peak || 1)) * Math.min(1, (wave.length - 1 - i) / tail);
    cache.set(name, wave);
  }
  return wave;
}
