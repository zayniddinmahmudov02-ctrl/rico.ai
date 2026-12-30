import { describe, expect, it } from 'vitest';
import { periods } from '../src/audio/voice';
import { baseFor, checkRecording, chunks, hush, leveled, loudness, medianPitch, speechOnly, VC_RATE } from '../src/voice/audio';
import { READING } from '../src/voice/text';

/** `f0` Hz li «nutq»: 0,8 s ovoz va 0,2 s pauza */
const speech = (seconds: number, level = 0.2, f0 = 120, noise = 0.0005) => Float32Array.from({ length: seconds * VC_RATE }, (_, i) => {
  const t = i / VC_RATE;
  const hiss = noise * Math.sin(i * 12.9898) * Math.sin(i * 78.233);
  if (t % 1 > 0.8) return hiss;
  let v = 0;
  for (let k = 1; k < 8; k++) v += Math.sin(2 * Math.PI * k * f0 * t) / k;
  return v * level * 0.5 + hiss;
});
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('ovoz yozuvi', () => {
  it('pauzalarni olib tashlaydi, nutqni saqlaydi', () => {
    const quiet = new Float32Array(3 * VC_RATE);
    const audio = Float32Array.from([...quiet, ...speech(4), ...quiet]);
    const seconds = speechOnly(audio).length / VC_RATE;
    expect(seconds).toBeGreaterThan(3.1);
    expect(seconds).toBeLessThan(4.3);
  });

  it('past va baland yozuv bir xil darajaga keladi', () => {
    const [low, high] = [0.02, 0.4].map((level) => rms(speechOnly(leveled(speech(3, level, 120, 0)))));
    expect(low).toBeCloseTo(0.08, 2);
    expect(high).toBeCloseTo(low, 2);
    expect(leveled(new Float32Array(1000)).every((v) => v === 0)).toBe(true);
    expect(loudness(leveled(speech(3), VC_RATE, 0.03))).toBeCloseTo(0.03, 3);
  });

  it('asl ovoz jim joyda o‘tkazilgan ovoz ham jim bo‘ladi', () => {
    const source = Float32Array.from([...new Float32Array(VC_RATE), ...speech(2, 0.2, 120, 0), ...new Float32Array(VC_RATE)]);
    // o‘tkazilgan ovozda hamma joyda shovqin bor
    const noisy = source.map((v) => v + 0.02);
    const out = hush(noisy, source);
    expect(out.length).toBe(noisy.length);
    expect(rms(out.subarray(0, VC_RATE - 1600))).toBe(0);
    expect(rms(out.subarray(out.length - VC_RATE + 1600))).toBe(0);
    expect(out.subarray(VC_RATE, 1.8 * VC_RATE)).toEqual(noisy.subarray(VC_RATE, 1.8 * VC_RATE));
    expect(hush(new Float32Array(10), new Float32Array(10))).toHaveLength(10);
  });

  it('yaroqsiz yozuvni sababi bilan qaytaradi', () => {
    expect(checkRecording(new Float32Array(20 * VC_RATE)).error).toContain('eshitilmayapti');
    expect(checkRecording(speech(6)).error).toContain('soniya');
    expect(checkRecording(new Float32Array(0)).error).toBeTruthy();
    expect(checkRecording(speech(45))).toMatchObject({ error: null, warnings: [] });
    expect(checkRecording(speech(20)).warnings.join()).toContain('qisqa');
    expect(checkRecording(speech(45, 3).map((v) => Math.max(-1, Math.min(1, v)))).warnings.join()).toContain('baland');
    expect(checkRecording(speech(45, 0.1, 120, 0.05)).warnings.join()).toContain('shovqin');
  });

  it('balandlikka qarab asosiy ovoz tanlanadi', () => {
    // 16 kHz da oyna toq uzunlikda: ovozli kadrlar baribir topilishi kerak
    expect(periods(speech(2, 0.2, 110), VC_RATE).filter(Boolean).length).toBeGreaterThan(140);
    expect(medianPitch(speech(2, 0.2, 110))).toBeCloseTo(110, -1);
    expect(baseFor(medianPitch(speech(2, 0.2, 110)))).toBe('m1');
    expect(baseFor(medianPitch(speech(2, 0.2, 220)))).toBe('f1');
  });

  it('bo‘laklar hech narsani yo‘qotmaydi va chegaradan oshmaydi', () => {
    const audio = speech(47);
    const parts = chunks(audio);
    expect(parts.length).toBeGreaterThan(3);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(15 * VC_RATE);
    expect(Buffer.concat(parts.map((p) => Buffer.from(p.slice().buffer))).equals(Buffer.from(audio.buffer))).toBe(true);
    // kesish joyi — pauza
    let at = 0;
    for (const part of parts.slice(0, -1)) {
      at += part.length;
      expect((at / VC_RATE) % 1).toBeGreaterThan(0.79);
    }
    expect(chunks(new Float32Array(10))).toHaveLength(1);
  });
});

it('o‘qiladigan matnda o‘zbek alifbosining hamma tovushlari bor', () => {
  const text = READING.join(' ').toLowerCase();
  const sounds = [...'abdefghijklmnopqrstuvxyz', 'o‘', 'g‘', 'sh', 'ch', 'ng', '’'];
  expect(sounds.filter((s) => text.split(s).length - 1 < 2)).toEqual([]);
});
