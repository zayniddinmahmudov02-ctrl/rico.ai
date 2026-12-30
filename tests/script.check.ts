import { describe, expect, it } from 'vitest';
import { duration, placeAudio, placeCues } from '../src/core/timeline';
import { emptyProject, type Asset } from '../src/core/types';
import { applyScenes, assemble, balance, maxClips, splitScenes, VOICE_RATE } from '../src/features/script';
import { pairScript } from '../src/features/script2video';
import { normalizeForSpeech, numberToWords, ordinal } from '../src/features/uznum';

describe('raqamlarni so‘zga aylantirish', () => {
  it('sonlar', () => {
    expect(numberToWords(0)).toBe('nol');
    expect(numberToWords(125)).toBe('bir yuz yigirma besh');
    expect(numberToWords(1_250_000)).toBe('bir million ikki yuz ellik ming');
    expect(numberToWords('007')).toBe('nol nol yetti');
    expect(ordinal(5)).toBe('beshinchi');
    expect(ordinal(2)).toBe('ikkinchi');
  });

  it.each([
    ['25 000 so‘m', 'yigirma besh ming so‘m'],
    ['50% chegirma', 'ellik foiz chegirma'],
    ['3-5 kun', 'uch-besh kun'],
    ['2026-yil', 'ikki ming yigirma oltinchi yil'],
    ['soat 14:30', 'soat o‘n to‘rt o‘ttiz'],
    ['$120', 'bir yuz yigirma dollar'],
    ['3 ta olma', 'uchta olma'],
    ['1,5 km', 'bir butun o‘ndan besh kilometr'],
    ['XXI asr', 'yigirma birinchi asr'],
    ['25.11.2026', 'yigirma beshinchi noyabr ikki ming yigirma oltinchi yil'],
  ])('%s', (input, expected) => {
    expect(normalizeForSpeech(input)).toBe(expected);
  });
});

describe('matndan video', () => {
  it('bo‘sh qator sahnalarni ajratadi', () => {
    expect(splitScenes('Birinchi gap. Yana biri.\n\nIkkinchi sahna.')).toEqual(['Birinchi gap. Yana biri.', 'Ikkinchi sahna.']);
    expect(splitScenes('Birinchi qator\nIkkinchi qator')).toHaveLength(2);
    expect(splitScenes('  \n !!! ')).toEqual([]);
  });

  it('yaxlit matn qisqa sahnalarga bo‘linadi', () => {
    const scenes = splitScenes('Bu juda oddiy, lekin yetarlicha uzun bo‘lgan sinov gapi. '.repeat(5));
    expect(scenes.length).toBeGreaterThan(1);
    for (const s of scenes) expect(s.length).toBeLessThanOrEqual(120);
  });

  const tone = (seconds: number) => {
    const out = new Float32Array(Math.round((seconds + 1) * VOICE_RATE));
    for (let i = VOICE_RATE / 2; i < out.length - VOICE_RATE / 2; i++) out[i] = 0.3 * Math.sin(i / 10);
    return out;
  };

  it('so‘z vaqtlari ovoz ichida, gaplar orasida pauza', () => {
    const { samples, words } = assemble([{ text: 'Salom dunyo.', audio: tone(2) }, { text: 'Xayr.', audio: tone(1) }]);
    expect(samples.length / VOICE_RATE).toBeCloseTo(2 + 1 + 0.25 + 4 * 0.04, 1);
    expect(words.map((w) => w.text)).toEqual(['Salom', 'dunyo.', 'Xayr.']);
    expect(words[2].start - words[1].end).toBeCloseTo(0.25, 2);
    expect(words.at(-1)!.end).toBeCloseTo(samples.length / VOICE_RATE, 2);
  });

  it('sahnalar vaqt chizig‘iga ovoz va subtitr bilan tushadi', () => {
    const asset = (id: string, kind: Asset['kind'], length = 0): Asset =>
      ({ id, kind, name: `${id}.x`, size: 1, duration: length, width: 1, height: 1, hasAudio: kind === 'audio' });
    const words = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `s${i}`, start: i * 0.3, end: i * 0.3 + 0.25 }));
    const p = emptyProject();
    applyScenes(p, [
      { media: asset('img', 'image'), voice: asset('v1', 'audio', 3), words: words(8) },
      { media: asset('vid', 'video', 1), voice: asset('v2', 'audio', 0.5), words: words(2) },
    ], true);
    expect(p.clips.map((c) => [c.assetId, c.duration, c.volume, c.transition.type])).toEqual(
      [['img', 3.75, 0, 'none'], ['vid', 2, 0, 'fade']]);
    const voices = placeAudio(p);
    expect(voices[0].start).toBeCloseTo(0.3);
    expect(voices[1].start).toBeGreaterThan(voices[0].end);
    expect(duration(p)).toBeCloseTo(3.75 + 2 - 0.4);
    expect(placeCues(p).flatMap((c) => c.words)).toHaveLength(10);
  });
});

describe('kliplar soni chegarasi', () => {
  const sentence = (chars: number) => `${'a'.repeat(chars - 1)}.`;
  /** `count` qator, har biri `chars` belgili gap */
  const script = (count: number, chars: number) => Array.from({ length: count }, () => sentence(chars)).join('\n');

  it.each([
    ['qisqa', 8, 30, 3],
    ['o‘rta', 8, 52, 4],
    ['uzun', 10, 90, 6],
    ['juda uzun', 40, 90, 6],
  ])('%s matn', (_, count, chars, clips) => {
    const { scenes, seconds } = pairScript(script(count, chars));
    expect(maxClips(seconds)).toBe(clips);
    expect(scenes).toHaveLength(clips);
    // gaplar yo‘qolmaydi va tartibi o‘zgarmaydi
    expect(scenes.map((s) => s.text).join(' ')).toBe(script(count, chars).replace(/\n/g, ' '));
    expect(scenes.flatMap((s) => s.pairs)).toHaveLength(count);
  });

  it('chegaradan kam sahna o‘zgarmaydi', () => {
    expect(pairScript('Birinchi.\n\nIkkinchi.').scenes.map((s) => s.text)).toEqual(['Birinchi.', 'Ikkinchi.']);
    expect(pairScript('').scenes).toEqual([]);
  });

  it('guruhlar uzunligi teng taqsimlanadi', () => {
    expect(balance([1, 1, 1, 1, 1, 1], 3)).toEqual([[0, 2], [2, 4], [4, 6]]);
    expect(balance([5, 1, 1, 1, 1, 1], 2)).toEqual([[0, 1], [1, 6]]);
    expect(balance([2, 2], 6)).toEqual([[0, 1], [1, 2]]);
    expect(balance([], 3)).toEqual([]);
  });
});
