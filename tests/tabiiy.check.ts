/** Moslashtirish, avtomatik emotsiya, ekran va ovoz matni, zoom. */
import { describe, expect, it } from 'vitest';
import type { Word } from '../src/core/types';
import { videoZoom } from '../src/face/face';
import { pairScript, scriptSentences } from '../src/features/script2video';
import { alignLetters, alignText, letterWords, screenWords } from '../src/talk/align';
import { chooseMoods, sentencesOf } from '../src/talk/mood';

describe('forced alignment', () => {
  const vocab = [' ', 'a', 'b', 'o', 'z', 'k', 'e', 'ʻ', 'm'];
  const size = vocab.length + 1;
  /** berilgan kadrlarda shu belgi, qolganida bo‘sh */
  const probs = (frames: number, at: Record<number, string>) => {
    const out = new Float32Array(frames * size).fill(-12);
    for (let t = 0; t < frames; t++) out[t * size + (at[t] === undefined ? vocab.length : vocab.indexOf(at[t]))] = -0.01;
    return out;
  };

  it('har harf o‘z kadrida', () => {
    const letters = alignLetters(probs(30, { 5: 'm', 8: 'a', 9: 'a', 20: 'm', 24: 'a' }), 30, vocab, 'Ma ma!', 0.04)!;
    expect(letters.map(([c]) => c).join('')).toBe('ma ma');
    expect(letters[0][1]).toBeCloseTo(0.2);
    expect(letters[1][1]).toBeCloseTo(0.32);
    expect(letters[3][1]).toBeCloseTo(0.8);
    expect(letterWords(letters).map((w) => w.text)).toEqual(['ma', 'ma']);
  });

  it('matn modeldagi yozuvga keltiriladi; kadr yetmasa null', () => {
    expect(alignText('[hayrat] O‘zbek — ma\'lum, A1!')).toBe('oʻzbek ma’lum a');
    expect(alignLetters(probs(2, {}), 2, vocab, 'ababab', 0.04)).toBeNull();
  });

  it('ekran so‘zlariga ovoz vaqtlari beriladi', () => {
    const spoken: Word[] = 'a bir dan ikki yuz ming so‘m'.split(' ').map((text, i) => ({ text, start: i, end: i + 0.8 }));
    const words = screenWords('A1 dan 200 000 so‘m', spoken, 0, 7);
    expect(words.map((w) => w.text)).toEqual(['A1', 'dan', '200', '000', 'so‘m']);
    // pauza qisqa bo‘lsa, so‘z keyingisigacha davom etadi
    expect(words[0]).toMatchObject({ start: 0, end: 2 });
    expect(words[1].start).toBe(2);
    expect(words[2].start).toBe(3);
    expect(words[3].end).toBeCloseTo(6);
    expect(words[4].start).toBe(6);
  });
});

/** 30 soniyalik reklama matni (tests/tabiiy.mjs ham shu matn bilan) */
const AD = [
  'Nemis tilini tez va oson o‘rganmoqchimisiz?',
  'VIZU-Deutsch markazida A1 dan C1 gacha barcha darajalar bor.',
  'Darslarni tajribali ustozlar olib boradi, mashg‘ulotlar esa jonli va qiziqarli o‘tadi.',
  'Bir oylik kurs narxi atigi 200 000 so‘m!',
  'Guruhlarda joylar soni cheklangan.',
  'Bugunoq vizu-deutsch.com saytida ro‘yxatdan o‘ting!',
];

describe('avtomatik emotsiya', () => {
  it('reklama: savolda qiziqish, narxda hayrat, oxirida tabassum va irg‘ash', () => {
    const auto = chooseMoods(AD);
    expect(auto.map((c) => c.emotion)).toEqual(['qiziqish', 'neytral', 'ishonch', 'hayrat', 'jiddiy', 'tabassum']);
    expect(auto.at(-1)!.nod).toBe(true);
    for (const c of auto) expect(c.strength >= 0.4 && c.strength <= 0.75).toBe(true);
  });

  it('kalit so‘z, tinish belgisi va gapning o‘rni', () => {
    const [first, cheap, sale, praise, warn, ask, last] = chooseMoods([
      'Salom.', 'Bugun chegirma.', 'Katta aksiya boshlandi.', 'Sizni tabriklaymiz.', 'Diqqat, muddat tugayapti.', 'Narxi qancha?', 'Rahmat.',
    ]);
    expect([first.emotion, cheap.emotion, sale.emotion, praise.emotion, warn.emotion, ask.emotion, last.emotion])
      .toEqual(['tabassum', 'hayrat', 'hayajon', 'quvonch', 'ogohlantirish', 'savol', 'minnatdor']);
  });

  it('gaplarga bo‘linadi', () => {
    const words = 'Salom. Bugun nima qilamiz? Boshladik'.split(' ').map((text, i) => ({ text, start: i, end: i + 1 }));
    expect(sentencesOf(words).map((s) => s.text)).toEqual(['Salom.', 'Bugun nima qilamiz?', 'Boshladik']);
  });
});

describe('ekran va ovoz matni', () => {
  it('gaplar juftlanadi, belgilar ikkalasida ham chiqmaydi, ro‘yxatdagi tanlov ustun', () => {
    const { scenes, matched } = pairScript('[hayrat] VIZU-Deutsch ochildi. A1 bor.', 'Vizu Doych ochildi. A bir bor.');
    expect(matched).toBe(true);
    const [list] = scriptSentences(scenes.map((s) => ({ ...s, assetId: null })), 'narrator/book', { 'A1 bor.': 'faxr' });
    expect(list.map((s) => s.text)).toEqual(['VIZU-Deutsch ochildi.', 'A1 bor.']);
    expect(list.map((s) => s.spoken)).toEqual(['Vizu Doych ochildi.', 'A bir bor.']);
    expect(list.map((s) => [s.emotion, s.source])).toEqual([['hayrat', 'belgi'], ['faxr', 'royxat']]);
  });

  it('gaplar soni har xil bo‘lsa ogohlantiradi va hech biri yo‘qolmaydi', () => {
    const { scenes, matched } = pairScript('Bir. Ikki. Uch.', 'Bir ikki. Uch.');
    expect(matched).toBe(false);
    expect(scenes.flatMap((s) => s.pairs).map((p) => p.text).join(' ')).toBe('Bir. Ikki. Uch.');
    expect(scenes.flatMap((s) => s.pairs).map((p) => p.said).join(' ')).toBe('Bir ikki. Uch.');
  });
});

const FRAME = 1 / 30;

describe('zoom', () => {
  it('butun video bo‘ylab 1,00 → 1,05, sakrashsiz va faqat oldinga', () => {
    const frames = Array.from({ length: 901 }, (_, i) => videoZoom(i * FRAME, 30));
    expect(frames[0]).toBe(1);
    expect(frames.at(-1)).toBeCloseTo(1.05, 6);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i]).toBeGreaterThanOrEqual(frames[i - 1]);
      expect(frames[i] - frames[i - 1]).toBeLessThan(0.0001);
    }
  });
});
