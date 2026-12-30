/** AI taqdimotchi: montaj rejasi, pauzalar, balandlik, subtitr va ulanish kodi. */
import { describe, expect, it } from 'vitest';
import { CEILING, gatedLoudness, masterFor, meter, TARGET_LUFS } from '../src/audio/loudness';
import { measureMaster, renderMix, type Mix, type MixItem } from '../src/audio/mix';
import { innerGaps, PRICE_GAP, PRICE_PAUSE, sentencePause, shapePauses } from '../src/audio/pauses';
import { parseLink } from '../src/avatar/model';
import { findFacts, frameKeys, MAX_VOICE, planShots, promptFor, splitLong, type Piece } from '../src/avatar/shots';
import { placeCues } from '../src/core/timeline';
import { emptyProject, type LetterTime, type Word } from '../src/core/types';
import { glue, groupWords } from '../src/features/captions';
import { activeCue } from '../src/render/overlay';
import { chunk, wrapWords } from '../src/render/wrap';

const words = (text: string, step = 0.4, from = 0): Word[] =>
  text.split(' ').map((w, i) => ({ text: w, start: from + i * step, end: from + i * step + step * 0.9 }));
const screens = (text: string) => groupWords(words(text)).map((g) => g.map((w) => w.text).join(' '));
const piece = (text: string, from: number, to: number): Piece => ({ from, to, text, pause: 0.4, words: words(text, (to - from) / text.split(' ').length, from) });

describe('subtitr', () => {
  it('narx va raqam hech qachon ikki ekranga bo‘linmaydi', () => {
    for (const price of ['1 000 000 so‘m', 'bir million so‘m', '500 000 so‘m', '30 %', 'IELTS 7', '+998 90 123 45 67']) {
      for (const lead of ['', 'Kurs ', 'Endi kurs narxi ', 'Bizda ingliz tili kursi ']) {
        const found = screens(`${lead}${price} bo‘ladi bugun`);
        expect(found.filter((s) => s.includes(price)), `${lead}${price}: ${found.join(' | ')}`).toHaveLength(1);
      }
    }
  });

  it('yakka so‘z qolmaydi va hamma so‘z o‘z o‘rnida', () => {
    for (let n = 2; n <= 14; n++) {
      const text = Array.from({ length: n }, (_, i) => `so${i}z`).join(' ');
      const found = screens(text);
      expect(found.join(' ')).toBe(text);
      for (const s of found) expect(s.split(' ').length, `${n}: ${found.join(' | ')}`).toBeGreaterThan(1);
    }
  });

  it('gap oxiridan bo‘linadi, «va» ekran oxirida qolmaydi', () => {
    expect(screens('Salom dunyo. Bugun yangi kurs boshlanadi.')[0]).toBe('Salom dunyo.');
  });

  it('subtitr o‘z kadridan keyingisiga o‘tib ketmaydi', () => {
    const p = emptyProject();
    for (const id of ['a', 'b']) p.clips.push({ id, assetId: id, in: 0, duration: 2, volume: 0, fit: 'cover', motion: 'none', transition: { type: 'none', duration: 0 } } as never);
    p.cues.push({ id: 'c', anchor: 'a', words: words('oxirgi so‘z', 0.9) });
    const placed = placeCues(p);
    expect(activeCue(placed, 1.95)).not.toBeNull();
    expect(activeCue(placed, 2.05)).toBeNull();
  });

  it('bo‘laklar birlashtiriladi, gap tugaganda emas', () => {
    expect(glue(words('narxi 1 000 000 so‘m')).map((u) => u.text)).toEqual(['narxi', '1 000 000 so‘m']);
    expect(glue(words('yoshim 25. So‘m kursi')).map((u) => u.text)).toEqual(['yoshim', '25.', 'So‘m', 'kursi']);
  });

  it('ikki qator: uzunligi yaqin, yakka so‘z yo‘q', () => {
    const ctx = { measureText: (t: string) => ({ width: t.length * 10 }) } as unknown as CanvasRenderingContext2D;
    const lines = wrapWords(ctx, ['bugun', 'yangi', 'kurs', 'ochildi', 'a'], 200, 10);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.length).toBeGreaterThan(1);
    expect(wrapWords(ctx, ['qisqa', 'gap'], 200, 10)).toHaveLength(1);
    expect(chunk(7, 3)).toEqual([[0, 2], [2, 5], [5, 7]]);
  });
});

describe('montaj rejasi', () => {
  it('narx, daraja va sayt topiladi', () => {
    const found = findFacts('A1 dan B2 gacha, narxi 1 000 000 so‘m, sayt: rico.uz');
    expect(found.map((f) => f.kind)).toEqual(['narx', 'daraja', 'daraja', 'sayt']);
    expect(found[0].value).toBe('1 000 000 so‘m');
  });

  it('birinchi kadr taqdimotchi, narx grafik kadrda, hech biri chegaradan uzun emas', () => {
    const shots = planShots([
      piece('Kursimiz narxi 500 000 so‘m.', 0, 3),
      piece('Narxi 500 000 so‘m xolos.', 3.4, 6),
      piece('Hoziroq yoziling.', 6.4, 8),
    ], { first: true, slides: true });
    expect(shots[0].slide).toBeNull();
    expect(shots.some((s) => s.slide?.length)).toBe(true);
    for (const s of shots) expect(s.to - s.from).toBeLessThanOrEqual(MAX_VOICE);
    expect(planShots([piece('Narxi 500 000 so‘m.', 0, 3)], { first: false, slides: false })[0].slide).toBeNull();
  });

  it('uzun gap so‘z chegarasidan bo‘linadi', () => {
    const long = piece(Array.from({ length: 30 }, (_, i) => `so${i}z`).join(' '), 0, 18);
    const parts = splitLong(long);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(p.to - p.from).toBeLessThanOrEqual(MAX_VOICE);
    expect(parts.map((p) => p.text).join(' ')).toBe(long.text);
  });

  it('zoom sekin, yuz joyida; tavsifda pirpirash so‘ralmaydi', () => {
    const [a, b] = frameKeys('wide', 5, { x: 0.5, y: 0.3 });
    expect([a.scale, b.scale]).toEqual([1, 1.035]);
    expect(b.y).toBeGreaterThan(0);
    expect(promptFor('jiddiy', true)).not.toMatch(/blink/i);
  });
});

describe('pauzalar', () => {
  it('gap oxirida 0,35–0,6 s, narx oldidan uzunroq', () => {
    for (const text of ['Salom.', 'Tayyormisiz?', 'Keling!', 'Xullas…']) {
      expect(sentencePause(text)).toBeGreaterThanOrEqual(0.35);
      expect(sentencePause(text)).toBeLessThanOrEqual(0.6);
    }
    expect(sentencePause('Diqqat.', 'Narxi 500 000 so‘m.')).toBe(PRICE_GAP);
  });

  it('vergul va narx oldidagi jimlik o‘rni topiladi', () => {
    const spoken = 'Kurs, narxi besh yuz ming so‘m';
    const letters: LetterTime[] = spoken.split(' ').flatMap((w, i): LetterTime[] => [
      ...(i ? [[' ', i - 0.1, i] as LetterTime] : []), [w[0], i, i + 0.8],
    ]);
    const gaps = innerGaps(spoken, letters);
    expect(gaps).toHaveLength(2);
    expect(gaps[0].target).toBeGreaterThanOrEqual(0.15);
    expect(gaps[0].target).toBeLessThanOrEqual(0.25);
    expect(gaps[1].target).toBe(PRICE_PAUSE);
  });

  it('jimlik maqsad uzunligiga keladi va vaqtlar suriladi', () => {
    const rate = 16000;
    const samples = new Float32Array(rate * 3).map((_, i) => (i < rate || i > rate * 2 ? Math.sin(i / 5) * 0.3 : 0));
    const shaped = shapePauses(samples, rate, [{ end: 1, next: 2, target: 0.2 }]);
    expect(shaped.samples.length / rate).toBeCloseTo(2.2, 1);
    expect(shaped.move(2.5)).toBeCloseTo(1.7, 1);
    expect(shaped.move(0.5)).toBeCloseTo(0.5, 3);
  });
});

describe('balandlik', () => {
  const tone = (amplitude: number, seconds = 3) => new Float32Array(48000 * seconds).map((_, i) => Math.sin((i * 2 * Math.PI * 997) / 48000) * amplitude);
  const loudness = (left: Float32Array, right: Float32Array) => {
    const m = meter();
    m.add(left, right);
    return gatedLoudness(m.done().steps);
  };
  const item = (data: Float32Array): MixItem => ({ left: data, right: data, start: 0, length: data.length, offset: 0, gain: 1, fadeIn: 0, fadeOut: 0, loop: false, music: false });

  it('997 Hz to‘liq balandlik bir kanalda ≈ −3,01 LUFS (BS.1770)', () => {
    expect(loudness(tone(1), new Float32Array(48000 * 3))).toBeCloseTo(-3.01, 1);
  });

  it('miks −14 LUFS ga keltiriladi va cho‘qqi −1 dB dan oshmaydi', () => {
    // kuchaytirish 8 martadan oshirilmaydi: undan jim yozuvda shovqin ko‘tariladi
    for (const amplitude of [0.05, 0.9]) {
      const data = tone(amplitude);
      data[1000] = 1; // yakka chertki
      const mix: Mix = { items: [item(data)], duck: null, length: data.length };
      mix.master = measureMaster(mix);
      const [left, right] = renderMix(mix, 0, mix.length);
      expect(loudness(left, right)).toBeCloseTo(TARGET_LUFS, 0);
      let peak = 0;
      for (const v of left) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeLessThanOrEqual(CEILING + 1e-6);
    }
  });

  it('jim miks kuchaytirilmaydi', () => {
    expect(masterFor({ steps: [0, 0, 0, 0], peaks: [0] }).gain).toBe(1);
  });
});

describe('ulanish kodi', () => {
  it('https yoki shu kompyuter; boshqasi rad etiladi', () => {
    expect(parseLink(' https://x--y.modal.run/#abc ')).toEqual({ url: 'https://x--y.modal.run', key: 'abc' });
    expect(parseLink('http://localhost:8717#abc')?.url).toBe('http://127.0.0.1:8717');
    for (const bad of ['http://example.com#abc', 'https://x.modal.run', 'https://a:b@x.modal.run#k', 'salom', 'https://x.modal.run#a b']) {
      expect(parseLink(bad), bad).toBeNull();
    }
  });
});
