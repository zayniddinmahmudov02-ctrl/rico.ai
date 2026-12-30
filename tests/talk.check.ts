import { describe, expect, it } from 'vitest';
import { applyScenes } from '../src/features/script';
import { emptyProject, type Asset } from '../src/core/types';
import { SR } from '../src/media/decode';
import { wordSounds } from '../src/talk/letters';
import { buildSpeech, talkFrame } from '../src/talk/speech';
import { analyzeVoice, loudAt, spread, voicedRanges, withPauses } from '../src/talk/track';
import { LEAD } from '../src/talk/visemes';

/** berilgan oraliqlarda 200 Hz, qolgan joyda jimlik */
const tone = (seconds: number, ranges: [number, number][]) => {
  const out = new Float32Array(seconds * SR);
  for (const [a, b] of ranges) {
    for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) out[i] = 0.3 * Math.sin((2 * Math.PI * 200 * i) / SR);
  }
  return out;
};

describe('harflar', () => {
  it('har qanday tutuq belgisi bilan o‘ va g‘ bitta tovush', () => {
    for (const q of ['‘', '’', 'ʻ', 'ʼ', "'", '`']) {
      expect(wordSounds(`o${q}g${q}il`)).toEqual(['oo', 'kg', 'i', 'l']);
    }
  });
  it('sh, ch, ng bitta; qolganlari guruhiga tushadi', () => {
    expect(wordSounds('shching')).toEqual(['sh', 'sh', 'i', 'kg']);
    expect(wordSounds('bepul')).toEqual(['bmp', 'e', 'bmp', 'u', 'l']);
    expect(wordSounds('yaxshi')).toEqual(['i', 'a', 'kg', 'sh', 'i']);
  });
  it('raqam o‘qilganidek: A1 → a bir', () => {
    expect(wordSounds('A1')).toEqual(['a', 'bmp', 'i', 'r']);
  });
});

describe('ovoz tahlili va taqsimot', () => {
  const voice = analyzeVoice(tone(3, [[0.2, 1], [1.6, 2.6]]), SR);

  it('ovozli oraliqlar va balandlik', () => {
    const ranges = voicedRanges(voice, 0, 3);
    expect(ranges).toHaveLength(2);
    expect(ranges[0][0]).toBeCloseTo(0.2, 1);
    expect(ranges[1][1]).toBeCloseTo(2.6, 1);
    expect(loudAt(voice, 0.5)).toBeGreaterThan(0.9);
    expect(loudAt(voice, 1.3)).toBe(0);
  });

  it('qisqa «A» yo‘qolmaydi', () => {
    expect(voicedRanges(analyzeVoice(tone(2, [[0.1, 0.16], [0.4, 1.5]]), SR), 0, 2)).toHaveLength(2);
  });

  it('pauza so‘z chegarasiga tushadi, so‘z ikkiga bo‘linmaydi', () => {
    const { segments, wordStarts } = spread(['salom', 'bolalar,', 'bugun', 'boshlaymiz'], voicedRanges(voice, 0, 3));
    expect(wordStarts[2]).toBeCloseTo(1.6, 1);
    expect(segments.every((s) => s.end <= 1.001 || s.start >= 1.599)).toBe(true);
    const full = withPauses(segments, 0, 3);
    expect(full.find((s) => s.v === 'sil' && s.start > 0.9)?.end).toBeCloseTo(1.6, 1);
  });

  it('subtitr bo‘lmasa ham ovozli joyda harakat bor', () => {
    expect(spread([], [[0, 1]]).segments.length).toBeGreaterThan(5);
  });
});

describe('kadr', () => {
  const project = emptyProject();
  const media = (id: string, kind: Asset['kind'], duration: number): Asset => ({ id, kind, name: id, size: 1, duration, width: 100, height: 100, hasAudio: kind === 'audio' });
  const words = [{ text: 'Mana', start: 0, end: 0.8 }, { text: 'bobom!', start: 1.4, end: 2.2 }];
  applyScenes(project, [{ media: media('r', 'image', 0), voice: media('v', 'audio', 2.6), words }], true);
  const samples = tone(3, [[0.2, 1], [1.6, 2.4]]);
  const speech = buildSpeech(project, () => ({ left: samples, right: samples }));
  /** sahna boshidagi pauza (LEAD) */
  const lead = 0.3;
  const openAt = (t: number) => talkFrame(speech, t).mouth.open;
  const frames = Array.from({ length: Math.ceil(speech.duration * 30) }, (_, i) => i / 30);

  it('ovoz klipi vaqti vaqt chizig‘iga o‘tkaziladi', () => {
    expect(speech.track[0].start).toBeCloseTo(lead + 0.2, 1);
    // birinchi urg‘uli so‘zda bosh irg‘aladi
    expect(speech.plan.nods[0].t).toBeCloseTo(lead, 1);
  });

  it('pauzada yopiq, nutqda ochiladi va 35% dan oshmaydi', () => {
    for (const t of [0.1, lead + 1.25, lead + 1.35, lead + 2.7]) expect(openAt(t)).toBe(0);
    expect(Math.max(...frames.map(openAt))).toBeGreaterThan(0.5);
    // open = 1.15 → og‘iz kengligining ~34%
    expect(Math.max(...frames.map(openAt))).toBeLessThanOrEqual(1.15);
  });

  it('har bir m, b, p kamida bitta kadrda to‘liq yopiladi', () => {
    const lips = speech.track.filter((s) => s.v === 'bmp');
    expect(lips.length).toBeGreaterThan(2);
    for (const s of lips) {
      const half = Math.max((s.end - s.start) / 2, 0.022);
      const middle = (s.start + s.end) / 2;
      expect(frames.some((t) => Math.abs(t + LEAD - middle) <= half && openAt(t) === 0 && talkFrame(speech, t).shut === 1)).toBe(true);
    }
  });

  it('bir xil vaqt — bir xil kadr', () => {
    expect(talkFrame(speech, 1.234)).toEqual(talkFrame(speech, 1.234));
  });
});
