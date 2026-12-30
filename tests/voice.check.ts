import { describe, expect, it } from 'vitest';
import { periods, reshapeVoice } from '../src/audio/voice';
import { CHARACTERS } from '../src/characters/catalog';

const RATE = 24000;
/** 200 Hz li «ovoz»: garmonikalar, 700 Hz atrofida kuchli (formantga o‘xshash) */
const voice = (seconds = 1.2, f0 = 200) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => {
  let v = 0;
  for (let k = 1; k * f0 < 3000; k++) v += Math.sin((2 * Math.PI * k * f0 * i) / RATE) * Math.exp(-(((k * f0 - 700) / 350) ** 2));
  return v * 0.3;
});

const pitchOf = (x: Float32Array) => {
  const found = [...periods(x, RATE)].filter(Boolean).sort((a, b) => a - b);
  return RATE / found[Math.floor(found.length / 2)];
};

/** berilgan chastotadagi kuch (Goertzel) */
const power = (x: Float32Array, hz: number) => {
  let re = 0;
  let im = 0;
  for (let i = 2000; i < x.length - 2000; i++) {
    re += x[i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += x[i] * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return Math.hypot(re, im);
};

describe('ovoz shakli', () => {
  it('o‘zgarishsiz ovoz aynan o‘zi qoladi', () => {
    const x = voice();
    expect(reshapeVoice(x, RATE, { pitch: 1, formant: 1, pace: 1 })).toBe(x);
  });

  it('balandlik o‘zgaradi, uzunlik va formant joyida qoladi', () => {
    const x = voice();
    const y = reshapeVoice(x, RATE, { pitch: 1.25, formant: 1, pace: 1 });
    expect(pitchOf(y)).toBeGreaterThan(240);
    expect(pitchOf(y)).toBeLessThan(260);
    expect(Math.abs(y.length - x.length)).toBeLessThan(RATE * 0.02);
    // formant 700 Hz atrofida qolgan (875 ga siljisa, 750 va 1000 deyarli tenglashardi)
    expect(power(y, 750)).toBeGreaterThan(power(y, 1000) * 1.5);
  });

  it('tezlik uzunlikni, tembr formantni o‘zgartiradi', () => {
    const x = voice();
    expect(reshapeVoice(x, RATE, { pitch: 1, formant: 1, pace: 0.9 }).length / x.length).toBeCloseTo(1 / 0.9, 1);
    const small = reshapeVoice(x, RATE, { pitch: 1, formant: 1.2, pace: 1 });
    expect(pitchOf(small)).toBeGreaterThan(190);
    expect(pitchOf(small)).toBeLessThan(210);
    // formant yuqoriga surildi: 1000 Hz ning 600 Hz ga nisbati ancha oshadi
    expect(power(small, 1000) / power(small, 600)).toBeGreaterThan((power(x, 1000) / power(x, 600)) * 1.5);
  });

  it('o‘nta personajning ovoz shakli bir-biridan farq qiladi', () => {
    expect(new Set(CHARACTERS.map((c) => JSON.stringify(c.voice))).size).toBe(10);
    for (const g of ['ayol', 'erkak']) {
      const group = CHARACTERS.filter((c) => c.gender === g);
      expect(group.map((c) => c.age)).toEqual([16, 20, 25, 35, 50]);
      // yosh kattalashgan sari ovoz pasayadi
      for (let i = 1; i < group.length; i++) expect(group[i].voice.pitch).toBeLessThan(group[i - 1].voice.pitch);
    }
  });
});
