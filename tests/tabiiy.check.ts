/** Tabiiy yuz: og‘iz shakllari, moslashtirish, avtomatik emotsiya, ko‘z, bosh, qosh va zoom. */
import { describe, expect, it } from 'vitest';
import type { DetectedFace, Word } from '../src/core/types';
import { EMOTIONS } from '../src/face/emotions';
import { videoZoom } from '../src/face/face';
import { EYES, still, Warp } from '../src/face/warp';
import { pairScript, scriptSentences } from '../src/features/script2video';
import { actAt, BROW_GAP, planActing } from '../src/talk/acting';
import { alignLetters, alignText, letterWords, screenWords } from '../src/talk/align';
import { letterSegments } from '../src/talk/letters';
import { chooseMoods, sentencesOf, type TimedMood } from '../src/talk/mood';
import { lipsAt, type Segment } from '../src/talk/visemes';
import mesh from './face-mesh.json';

const FRAME = 1 / 30;
const one = (v: Segment['v'], loud = 0.85): Segment[] => [{ start: 1, end: 1.2, v, loud }];
const middle = (v: Segment['v'], loud?: number) => lipsAt(one(v, loud), 1.08);

describe('og‘iz shakllari', () => {
  it('har guruh o‘z shaklida', () => {
    expect(middle('bmp')).toMatchObject({ close: 1, open: 0 });
    expect(middle('fv').tuck).toBeGreaterThan(0.9);
    for (const v of ['o', 'oo', 'u'] as const) expect(middle(v).round, v).toBeGreaterThan(0.7);
    for (const v of ['i', 'e'] as const) expect(middle(v).wide, v).toBeGreaterThan(0.55);
    expect(middle('a').open).toBeGreaterThan(0.9);
    expect(middle('sh').pucker).toBeGreaterThan(0.9);
    for (const v of ['tdn', 'sz', 'l'] as const) expect(middle(v).tongue, v).toBeGreaterThan(0.3);
  });

  it('tovushdan 2 kadr oldin ocha boshlaydi va 2–3 kadrda o‘tadi', () => {
    const track = one('a');
    expect(lipsAt(track, 1 - 3 * FRAME).open).toBe(0);
    expect(lipsAt(track, 1 - 1.5 * FRAME).open).toBeGreaterThan(0);
    expect(lipsAt(track, 1 - 1.5 * FRAME).open).toBeLessThan(lipsAt(track, 1 + FRAME).open);
  });

  it('baland ovozda og‘iz kattaroq ochiladi', () => {
    expect(middle('e', 1).open).toBeGreaterThan(middle('e', 0.3).open * 1.5);
  });

  it('m, b, p qisqa bo‘lsa ham 30 kadr/s da yopiq kadr bor', () => {
    for (let shift = 0; shift < FRAME; shift += 0.004) {
      const track: Segment[] = [{ start: 0.5, end: 0.9, v: 'a' }, { start: 0.9 + shift, end: 0.92 + shift, v: 'bmp' }, { start: 0.92 + shift, end: 1.3, v: 'a' }];
      const frames = Array.from({ length: 45 }, (_, i) => lipsAt(track, i * FRAME));
      expect(frames.some((f) => f.close === 1 && f.open === 0)).toBe(true);
    }
  });
});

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

  it('harf vaqtlaridan og‘iz bo‘laklari: sh, oʻ bitta tovush', () => {
    const letters = [...'shoʻm'].map((c, i): [string, number, number] => [c, i * 0.1, i * 0.1 + 0.04]);
    expect(letterSegments(letters).map((s) => s.v)).toEqual(['sh', 'oo', 'bmp']);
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

describe('ko‘z, bosh va qosh', () => {
  const words: Word[] = Array.from({ length: 100 }, (_, i) => ({ text: i % 4 === 3 ? 'atigi!' : 'so‘z', start: i * 0.6, end: i * 0.6 + 0.5 }));
  const moods: TimedMood[] = [
    { at: 0, t: 0, clip: 'c', emotion: 'qiziqish', strength: 0.55 },
    { at: 12, t: 12, clip: 'c', emotion: 'hayrat', strength: 0.7 },
    { at: 55, t: 55, clip: 'c', emotion: 'tabassum', strength: 0.6, nod: true },
  ];
  const plan = (seed: number) => planActing({ duration: 60, seed, moods, words, loud: () => 0.8 });

  it('daqiqasiga 14–18 marta tasodifiy pirpiraydi, ba’zan ketma-ket ikki marta', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { blinks } = plan(seed);
      expect(blinks.length).toBeGreaterThanOrEqual(14);
      expect(blinks.length).toBeLessThanOrEqual(18);
      const gaps = blinks.slice(1).map((b, i) => b.t - blinks[i].t);
      expect(gaps.some((g) => g < 0.4)).toBe(true);
      expect(new Set(gaps.map((g) => g.toFixed(1))).size).toBeGreaterThan(5);
    }
  });

  it('ko‘z soqqasi yonga harakatlanmaydi: reja va ifodalarda yonga nigoh yo‘q, bosh burilsa qovoq bilan birga yuradi', () => {
    const act = actAt(plan(1), 3);
    expect(act).not.toHaveProperty('gazeX');
    for (const e of EMOTIONS) expect(e.face, e.id).not.toHaveProperty('gazeX');

    const warp = new Warp(mesh as DetectedFace);
    const [a, b] = [EYES[0].upper[0], EYES[1].upper[8]];
    const [ux, uy] = [warp.rest[b * 2] - warp.rest[a * 2], warp.rest[b * 2 + 1] - warp.rest[a * 2 + 1]];
    const along = (dx: number, dy: number) => (dx * ux + dy * uy) / Math.hypot(ux, uy);
    for (const yaw of [-7, -2, 2, 7]) {
      const motion = { ...still(), yaw: (yaw * Math.PI) / 180 };
      const skin = warp.apply(motion);
      for (const e of [0, 1]) {
        const lids = [...EYES[e].upper, ...EYES[e].lower];
        const lid = lids.reduce((n, i) => n + along(skin[i * 2] - warp.rest[i * 2], skin[i * 2 + 1] - warp.rest[i * 2 + 1]), 0) / lids.length;
        const { rest, now } = warp.eyePatch(e, motion);
        // yamoqning markaziy tuguni (tugunlar soni toq)
        const middle = rest.length / 2 - 1;
        const ball = along(now[middle] - rest[middle], now[middle + 1] - rest[middle + 1]);
        expect(Math.abs(ball - lid) / warp.eyeDistance, `yaw ${yaw}°, ko‘z ${e}`).toBeLessThan(0.004);
      }
    }
  });

  it('qosh 3,5 soniyada ko‘pi bilan bir marta, har xil va asimmetrik; hayratda albatta', () => {
    const { brows } = plan(1);
    for (let i = 1; i < brows.length; i++) expect(brows[i].t - brows[i - 1].t).toBeGreaterThanOrEqual(BROW_GAP);
    for (const b of brows) expect(b.left).not.toBeCloseTo(b.right, 3);
    expect(new Set(brows.map((b) => b.left.toFixed(2))).size).toBeGreaterThan(brows.length / 2);
    expect(brows.some((b) => Math.abs(b.t - 11.9) < 0.01)).toBe(true);
  });

  it('bosh 1–3° harakatda, urg‘uda va oxirgi chaqiriqda irg‘aydi', () => {
    const p = plan(1);
    expect(p.nods.some((n) => Math.abs(n.t - 55.45) < 0.01)).toBe(true);
    const frames = Array.from({ length: 1800 }, (_, i) => actAt(p, i * FRAME));
    for (const key of ['yaw', 'pitch', 'roll'] as const) {
      const values = frames.map((f) => f[key]);
      expect(Math.max(...values) - Math.min(...values), key).toBeGreaterThan(1);
      expect(Math.max(...values.map(Math.abs)), key).toBeLessThan(5.5);
      // silliq: bir kadrda 1° dan ko‘p sakramaydi
      expect(Math.max(...values.slice(1).map((v, i) => Math.abs(v - values[i]))), key).toBeLessThan(1);
    }
  });

  it('bir xil urug‘ — bir xil reja', () => {
    expect(plan(7)).toEqual(plan(7));
    expect(plan(7)).not.toEqual(plan(8));
  });
});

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
