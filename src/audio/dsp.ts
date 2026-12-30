/**
 * Ovozga ishlov: tezlik (balandligi saqlanib), teskari o‘qish va ovoz effektlari.
 * Toza funksiyalar, 48 kHz.
 */
import type { VoiceEffect } from '../core/types';

const SR = 48000;
/** 30 ms li bo‘laklar, yarmi ustma-ust: Hann oynalari yig‘indisi doim 1 */
const FRAME = 1440;
const HOP = FRAME / 2;
/** eng yaxshi ulanish joyi ±10 ms ichida qidiriladi */
const SEEK = 480;

export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}

const window = Float32Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));

/**
 * WSOLA: `length` namunali chiqish; `position(i)` — chiqishning i-namunasiga mos
 * manba namunasi. `reverse` — manba orqaga qarab o‘qiladi.
 */
export function stretch(source: Stereo, length: number, position: (i: number) => number, reverse = false): Stereo {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const n = source.left.length;
  const dir = reverse ? -1 : 1;
  const read = (data: Float32Array, at: number) => (at >= 0 && at < n ? data[at] : 0);
  let previous: number | null = null;
  // birinchi bo‘lak yarim oyna oldinroqdan: boshida ovoz asta paydo bo‘lib qolmasin
  for (let out = -HOP; out < length; out += HOP) {
    const ideal = Math.round(position(out));
    let base = ideal;
    if (previous !== null) {
      // oldingi bo‘lakning tabiiy davomiga eng o‘xshash joy
      const wanted = previous + dir * HOP;
      const score = (delta: number) => {
        const from = ideal + dir * delta;
        let sum = 0;
        let energy = 1e-9;
        for (let j = 0; j < HOP; j += 4) {
          const v = read(source.left, from + dir * j);
          sum += v * read(source.left, wanted + dir * j);
          energy += v * v;
        }
        return sum / Math.sqrt(energy);
      };
      if (Math.abs(wanted - ideal) <= SEEK) base = wanted;
      else {
        let best = 0;
        let value = score(0);
        for (let delta = -SEEK; delta <= SEEK; delta += 8) {
          const s = score(delta);
          if (s > value) [best, value] = [delta, s];
        }
        for (let delta = best - 6; delta <= best + 6; delta += 2) {
          const s = score(delta);
          if (s > value) [best, value] = [delta, s];
        }
        base = ideal + dir * best;
      }
    }
    previous = base;
    for (let j = Math.max(0, -out); j < FRAME && out + j < length; j++) {
      const w = window[j];
      left[out + j] += read(source.left, base + dir * j) * w;
      right[out + j] += read(source.right, base + dir * j) * w;
    }
  }
  return { left, right };
}

/** chiziqli qayta namunalash: `ratio` marta tezroq o‘qiladi */
function resampled(data: Float32Array, length: number, ratio: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const at = i * ratio;
    const k = Math.floor(at);
    const a = data[k] ?? 0;
    out[i] = a + ((data[k + 1] ?? a) - a) * (at - k);
  }
  return out;
}

/** balandlikni `ratio` marta o‘zgartiradi, uzunlik saqlanadi */
export function pitchShift(source: Stereo, ratio: number): Stereo {
  const length = source.left.length;
  const slow = stretch(source, Math.ceil(length * ratio), (i) => i / ratio);
  return { left: resampled(slow.left, length, ratio), right: resampled(slow.right, length, ratio) };
}

/** ikkinchi tartibli filtr (RBJ) */
function biquad(data: Float32Array, kind: 'low' | 'high', hz: number, q = 0.707): Float32Array {
  const w = (2 * Math.PI * hz) / SR;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const b0 = kind === 'low' ? (1 - cos) / 2 : (1 + cos) / 2;
  const b1 = kind === 'low' ? 1 - cos : -(1 + cos);
  const a0 = 1 + alpha;
  const out = new Float32Array(data.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = (b0 * x + b1 * x1 + b0 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    out[i] = y;
    [x2, x1, y2, y1] = [x1, x, y1, y];
  }
  return out;
}

/** qaytuvchi kechikish (aks-sado) */
function echo(data: Float32Array, delay: number, feedback: number): Float32Array {
  const out = Float32Array.from(data);
  for (let i = delay; i < out.length; i++) out[i] += out[i - delay] * feedback;
  return out;
}

/** Schroeder: to‘rtta parallel taroqsimon va ikkita «hammasini o‘tkazuvchi» filtr */
function reverb(data: Float32Array): Float32Array {
  const wet = new Float32Array(data.length);
  for (const delay of [1687, 1601, 2053, 2251]) {
    const line = new Float32Array(delay);
    let at = 0;
    let soft = 0;
    for (let i = 0; i < data.length; i++) {
      const y = line[at];
      soft += 0.6 * (y - soft);
      line[at] = data[i] + soft * 0.82;
      at = (at + 1) % delay;
      wet[i] += y / 4;
    }
  }
  for (const delay of [556, 225]) {
    const line = new Float32Array(delay);
    let at = 0;
    for (let i = 0; i < wet.length; i++) {
      const buffered = line[at];
      const x = wet[i];
      line[at] = x + buffered * 0.5;
      wet[i] = buffered - x * 0.5;
      at = (at + 1) % delay;
    }
  }
  return data.map((v, i) => v * 0.75 + wet[i] * 0.55);
}

export const VOICE_EFFECTS: readonly (readonly [VoiceEffect, string])[] = [
  ['baland', 'Ingichka ovoz'], ['past', 'Yo‘g‘on ovoz'], ['robot', 'Robot'],
  ['aks', 'Aks-sado'], ['zal', 'Katta zal'], ['telefon', 'Telefon'],
];

export function voiceEffect(source: Stereo, effect: VoiceEffect): Stereo {
  if (effect === 'baland') return pitchShift(source, 1.4);
  if (effect === 'past') return pitchShift(source, 0.74);
  const each = (fx: (data: Float32Array) => Float32Array): Stereo => {
    const left = fx(source.left);
    return { left, right: source.right === source.left ? left : fx(source.right) };
  };
  if (effect === 'robot') {
    // halqa modulyatsiyasi va 10 ms li taroq: metall tovush
    return each((data) => echo(data.map((v, i) => v * (0.25 + 0.75 * Math.sin((2 * Math.PI * 75 * i) / SR))), 480, 0.45));
  }
  if (effect === 'aks') return each((data) => echo(data, Math.round(SR * 0.23), 0.42));
  if (effect === 'zal') return each(reverb);
  return each((data) => biquad(biquad(biquad(data, 'high', 420), 'low', 3200), 'low', 3200).map((v) => Math.tanh(v * 2.2) * 0.6));
}
