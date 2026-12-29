import { describe, expect, it } from 'vitest';
import { cutClip, duration, place, placeAudio, placeCues, splitAt } from '../src/core/timeline';
import { defaultColor, emptyProject, type Clip, type Project } from '../src/core/types';
import { cuesFromSrt, groupWords, parseSrt, projectSrt, retimeCue } from '../src/features/captions';

const clip = (id: string, length: number, transition: Clip['transition']['type'] = 'none', from = 0): Clip => ({
  id, assetId: 'v', in: from, duration: length, volume: 1, fit: 'auto', motion: 'none',
  transition: { type: transition, duration: 0.5 }, color: defaultColor(),
});

function project(): Project {
  const p = emptyProject();
  p.clips = [clip('a', 10), clip('b', 4, 'fade')];
  p.audio = [
    { id: 'n', assetId: 'x', role: 'voice', anchor: 'a', start: 6, in: 0, duration: 2, volume: 1, fadeIn: 0, fadeOut: 0, loop: false },
    { id: 'm', assetId: 'y', role: 'music', anchor: null, start: 0, in: 0, duration: 3, volume: 1, fadeIn: 0, fadeOut: 0, loop: true },
  ];
  p.cues = [{ id: 'c', anchor: 'a', words: [
    { text: 'bir', start: 1, end: 1.5 }, { text: 'ikki', start: 6, end: 6.5 }, { text: 'uch', start: 6.6, end: 7 },
  ] }];
  return p;
}

describe('vaqt chizig‘i', () => {
  it('o‘tish kliplarni ustma-ust qo‘yadi, musiqa videoni uzaytirmaydi', () => {
    const p = project();
    expect(place(p.clips).map((x) => [x.start, x.end])).toEqual([[0, 10], [9.5, 13.5]]);
    expect(duration(p)).toBe(13.5);
    expect(placeAudio(p).find((a) => a.item.id === 'm')!.end).toBe(13.5);
  });

  it('jimlik kesilganda ovoz va subtitr mos bo‘lak bilan suriladi', () => {
    const p = project();
    cutClip(p, 'a', [[0, 2], [5, 8]]);
    expect(p.clips.map((c) => [c.in, c.duration])).toEqual([[0, 2], [5, 3], [0, 4]]);
    const voice = placeAudio(p).find((a) => a.item.id === 'n')!;
    expect(voice.start).toBeCloseTo(2 + 1);
    const cues = placeCues(p);
    expect(cues.map((c) => c.words.map((w) => w.text).join(' '))).toEqual(['bir', 'ikki uch']);
    expect(cues[1].start).toBeCloseTo(3);
  });

  it('bo‘lish umumiy uzunlikni o‘zgartirmaydi', () => {
    const p = project();
    expect(splitAt(p, 4)).not.toBeNull();
    expect(p.clips).toHaveLength(3);
    expect(duration(p)).toBeCloseTo(13.5);
    expect(placeCues(p).flatMap((c) => c.words)).toHaveLength(3);
  });
});

describe('subtitr', () => {
  const words = 'Salom dunyo. Bu juda uzun gap bo‘lib ekranga bitta qatorda sig‘maydi'
    .split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));

  it('nuqtada va uzunlik chegarasida yangi ekran boshlanadi', () => {
    const groups = groupWords(words);
    expect(groups[0].map((w) => w.text)).toEqual(['Salom', 'dunyo.']);
    for (const g of groups) {
      expect(g.length).toBeLessThanOrEqual(5);
      expect(g.map((w) => w.text).join(' ').length).toBeLessThanOrEqual(30);
    }
    expect(groups.flat()).toHaveLength(words.length);
  });

  it('SRT o‘qiladi va qayta yoziladi', () => {
    const source = '1\n00:00:01,000 --> 00:00:02,500\n<i>Salom</i> dunyo\n\n2\n00:00:11,000 --> 00:00:12,000\nIkkinchi\n';
    const entries = parseSrt(source);
    expect(entries).toHaveLength(2);
    const p = project();
    p.cues = cuesFromSrt(p, entries);
    expect(projectSrt(p)).toContain('00:00:01,000 --> 00:00:02,500\nSalom dunyo');
    expect(projectSrt(p)).toContain('00:00:11,000 --> 00:00:12,000\nIkkinchi');
  });

  it('so‘zlar soni o‘zgarmasa vaqtlar saqlanadi', () => {
    const cue = { id: 'c', anchor: null, words: words.slice(0, 2).map((w) => ({ ...w })) };
    retimeCue(cue, 'Assalom olam');
    expect(cue.words).toEqual([{ text: 'Assalom', start: 0, end: 0.3 }, { text: 'olam', start: 0.4, end: 0.7 }]);
    retimeCue(cue, 'bir ikki uch');
    expect(cue.words[0].start).toBe(0);
    expect(cue.words[2].end).toBeCloseTo(0.7);
  });
});
