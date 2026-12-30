/** 2–7-bosqich: tezlik, keyframe, effekt, ovoz ishlovi, aqlli amallar va shablonlar (toza funksiyalar). */
import { describe, expect, it } from 'vitest';
import { pitchShift, stretch, VOICE_EFFECTS, voiceEffect } from '../src/audio/dsp';
import { animated, change, clearKeys, interpolate, removeKey, setKey, windowKeys } from '../src/core/keys';
import { extractAudio, freezeFrame, mergeItem, removeItem, splitItem } from '../src/core/ops';
import { anchorRange, localAt, meanRate, setSpeed, sourceAt, sourceLength, SPEED_PRESETS } from '../src/core/speed';
import { cutClip, duration, place, placeAudio, placeCues, splitAt, trimClip } from '../src/core/timeline';
import { defaultColor, emptyProject, type Asset, type Clip, type Project } from '../src/core/types';
import { detectBeats, timelineBeats } from '../src/features/beats';
import { renderMusic, STYLES } from '../src/features/music';
import { cutToBeat, fillerWords, isFiller, steadyVowels, suggestShorts } from '../src/features/smart';
import { applyTemplate, TEMPLATES } from '../src/features/templates';
import { curveTable, curveValue, IDENTITY_CURVE } from '../src/render/color';
import { effectsAt } from '../src/render/effects';
import { STICKERS } from '../src/render/stickers';

const RATE = 48000;
const clip = (id: string, length: number, from = 0): Clip => ({
  id, assetId: 'v', in: from, duration: length, volume: 1, fit: 'auto', motion: 'none',
  transition: { type: 'none', duration: 0.5 }, color: defaultColor(),
});
const video: Asset = { id: 'v', kind: 'video', name: 'v.mp4', size: 1, duration: 60, width: 1280, height: 720, hasAudio: true };
function project(...clips: Clip[]): Project {
  const p = emptyProject();
  p.assets = [video];
  p.clips = clips.length ? clips : [clip('a', 10)];
  return p;
}
const tone = (hz: number, seconds: number, amp = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
/** noldan o‘tishlar soni bo‘yicha chastota */
const pitch = (data: Float32Array) => {
  let n = 0;
  for (let i = 1; i < data.length; i++) if (data[i - 1] < 0 && data[i] >= 0) n++;
  return (n * RATE) / data.length;
};

describe('tezlik', () => {
  it('2x — manba oralig‘i saqlanadi, klip ikki marta qisqaradi', () => {
    const c = clip('a', 10, 2);
    expect(setSpeed(c, { rate: 2 })).toBeCloseTo(0.5);
    expect(c.duration).toBeCloseTo(5);
    expect(sourceLength(c)).toBeCloseTo(10);
    expect(sourceAt(c, 0)).toBeCloseTo(2);
    expect(sourceAt(c, 2.5)).toBeCloseTo(7);
    expect(localAt(c, 7)).toBeCloseTo(2.5);
  });

  it('chegaralar 0,1x–10x; 1x ga qaytsa sozlama o‘chadi', () => {
    const c = clip('a', 10);
    setSpeed(c, { rate: 100 });
    expect(c.duration).toBeCloseTo(1);
    setSpeed(c, { rate: 0.001 });
    expect(c.duration).toBeCloseTo(100);
    setSpeed(c, { rate: 1 });
    expect(c.speed).toBeUndefined();
    expect(c.duration).toBeCloseTo(10);
  });

  it('teskari: boshida manba oxiri', () => {
    const c = clip('a', 4, 1);
    setSpeed(c, { rate: 1, reverse: true });
    expect(sourceAt(c, 0)).toBeCloseTo(5);
    expect(sourceAt(c, 4)).toBeCloseTo(1);
    expect(anchorRange(c)).toEqual([1, 5]);
  });

  it('6 ta tayyor egri chiziq: vaqt o‘tishi monoton va butun manbani qamraydi', () => {
    expect(SPEED_PRESETS).toHaveLength(6);
    for (const preset of SPEED_PRESETS) {
      const c = clip(preset.id, 12);
      setSpeed(c, { rate: 1, curve: preset.points });
      expect(c.duration).toBeCloseTo(12 / meanRate(c), 5);
      let last = -1;
      for (let i = 0; i <= 50; i++) {
        const source = sourceAt(c, (c.duration * i) / 50);
        expect(source).toBeGreaterThan(last);
        last = source;
        expect(localAt(c, source)).toBeCloseTo((c.duration * i) / 50, 2);
      }
      expect(last).toBeCloseTo(12, 2);
    }
  });

  it('tezlashtirilgan klipni bo‘lish va kesish manbadagi joyni saqlaydi', () => {
    const c = clip('a', 10);
    setSpeed(c, { rate: 2 });
    const p = project(c);
    splitAt(p, 2, 'a');
    expect(p.clips.map((x) => [x.in, x.duration])).toEqual([[0, 2], [4, 3]]);
    expect(duration(p)).toBeCloseTo(5);
    const [, right] = p.clips;
    trimClip(right, structuredClone(right), video, 'start', 1);
    expect(right.in).toBeCloseTo(6);
    expect(right.duration).toBeCloseTo(2);
  });

  it('subtitr va AI ovoz tezlikka ergashadi', () => {
    const c = clip('a', 10);
    const p = project(c);
    p.audio = [{ id: 'n', assetId: 'x', role: 'voice', anchor: 'a', start: 6, in: 0, duration: 1, volume: 1, fadeIn: 0, fadeOut: 0, loop: false }];
    p.cues = [{ id: 'c', anchor: 'a', words: [{ text: 'bir', start: 4, end: 5 }] }];
    setSpeed(c, { rate: 2 });
    expect(placeAudio(p)[0].start).toBeCloseTo(3);
    expect(placeCues(p)[0].start).toBeCloseTo(2);
    expect(placeCues(p)[0].end).toBeCloseTo(2.5);
  });

  it('birlashtirish: bo‘lingan tez klip yana bitta bo‘ladi', () => {
    const c = clip('a', 10);
    setSpeed(c, { rate: 2 });
    const p = project(c);
    splitAt(p, 2, 'a');
    expect(mergeItem(p, { kind: 'clip', id: p.clips[1].id })).toBeTruthy();
    expect(p.clips).toHaveLength(1);
    expect(p.clips[0].duration).toBeCloseTo(5);
    splitAt(p, 2, p.clips[0].id);
    setSpeed(p.clips[1], { rate: 4 });
    expect(mergeItem(p, { kind: 'clip', id: p.clips[1].id })).toBeNull();
  });
});

describe('keyframe', () => {
  it('oraliq qiymat easing bilan; keyframe bo‘lsa o‘zgarish shu vaqtga yoziladi', () => {
    const c = clip('a', 10);
    change(c, 0, { scale: 1.5 });
    expect(c.keys).toBeUndefined();
    expect(c.transform!.scale).toBe(1.5);
    setKey(c, 0, { ease: 'linear' });
    setKey(c, 4, { x: 0.4 });
    expect(c.keys!.map((k) => k.at)).toEqual([0, 4]);
    expect(animated(c, 2).transform.x).toBeCloseTo(0.2);
    expect(animated(c, 9).transform.x).toBeCloseTo(0.4);
    change(c, 2, { x: -0.1 });
    expect(c.keys).toHaveLength(3);
    expect(animated(c, 2).transform.x).toBeCloseTo(-0.1);
  });

  it('o‘chirishda ko‘rinish saqlanadi', () => {
    const c = clip('a', 10);
    setKey(c, 1, { opacity: 0.5, strength: 0.3 });
    removeKey(c, 1);
    expect(c.keys).toBeUndefined();
    expect(c.opacity).toBe(0.5);
    expect(c.color.filterStrength).toBe(0.3);
    setKey(c, 2, { x: 0.25 });
    clearKeys(c, 2);
    expect(c.transform!.x).toBe(0.25);
  });

  it('bo‘lishda keyframelar ikkala bo‘lakka taqsimlanadi, joylashuv nusxalanadi', () => {
    const c = clip('a', 10);
    change(c, 0, { scale: 2 });
    setKey(c, 0, { ease: 'linear', x: 0 });
    setKey(c, 10, { x: 1 });
    const p = project(c);
    splitItem(p, { kind: 'clip', id: 'a' }, 4);
    const [a, b] = p.clips;
    expect(interpolate(a.keys!, 4).x).toBeCloseTo(0.4);
    expect(interpolate(b.keys!, 0).x).toBeCloseTo(0.4);
    expect(interpolate(b.keys!, 6).x).toBeCloseTo(1);
    expect(a.transform).not.toBe(b.transform);
    expect(windowKeys(undefined, 0, 1)).toBeUndefined();
  });
});

describe('muzlatilgan kadr va ovozni ajratish', () => {
  it('kursorda klip bo‘linib, 2 soniyalik ovozsiz kadr qo‘yiladi', () => {
    const p = project(clip('a', 10, 3));
    const made = freezeFrame(p, 'a', 4)!;
    expect(p.clips).toHaveLength(3);
    const frozen = p.clips[1];
    expect(frozen.id).toBe(made.id);
    expect([frozen.in, frozen.duration, frozen.freeze, frozen.volume]).toEqual([7, 2, true, 0]);
    expect(duration(p)).toBeCloseTo(12);
    expect(sourceAt(frozen, 1.5)).toBe(7);
    removeItem(p, { kind: 'clip', id: frozen.id });
    expect(duration(p)).toBeCloseTo(10);
  });

  it('ovoz alohida yo‘lakka ko‘chadi; tezligi o‘zgargan klipda bo‘lmaydi', () => {
    const p = project(clip('a', 8, 2));
    const made = extractAudio(p, 'a')!;
    expect(made.kind).toBe('audio');
    expect(p.clips[0].volume).toBe(0);
    expect(p.audio[0]).toMatchObject({ role: 'voice', anchor: 'a', start: 2, in: 2, duration: 8, volume: 1 });
    expect(placeAudio(p)[0].start).toBeCloseTo(0);
    const fast = clip('b', 8);
    setSpeed(fast, { rate: 2 });
    expect(extractAudio(project(fast), 'b')).toBeNull();
  });
});

describe('ovoz ishlovi', () => {
  it('cho‘zishda balandlik o‘zgarmaydi', () => {
    const data = tone(300, 2);
    const slow = stretch({ left: data, right: data }, RATE * 4, (i) => i / 2, false);
    expect(slow.left.length).toBe(RATE * 4);
    expect(pitch(slow.left.subarray(RATE / 2, RATE * 3))).toBeCloseTo(300, -1);
  });

  it('balandlikni ko‘tarish davomiylikni saqlaydi', () => {
    const data = tone(200, 1);
    const high = pitchShift({ left: data, right: data }, 1.5);
    expect(high.left.length).toBe(data.length);
    expect(pitch(high.left.subarray(4800, 40000))).toBeGreaterThan(270);
  });

  it('har effekt cheksiz yoki baland bo‘lib ketmaydi', () => {
    const data = tone(220, 0.5);
    for (const [id] of VOICE_EFFECTS) {
      const out = voiceEffect({ left: data, right: data }, id);
      expect(out.left.length).toBe(data.length);
      expect(out.left.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.5)).toBe(true);
      expect(out.left.some((v) => Math.abs(v) > 0.01)).toBe(true);
    }
  });
});

describe('musiqa va ritm', () => {
  it('tayyor musiqalar takrorlashga mos va ritmi topiladi', () => {
    expect(STYLES.length).toBeGreaterThanOrEqual(5);
    for (const style of STYLES) {
      const wave = renderMusic(style);
      expect(wave.every((v) => Math.abs(v) <= 1)).toBe(true);
      const found = detectBeats(wave, RATE)!;
      expect(found).not.toBeNull();
      // arpejiosiz-urmasiz «sokin»da ham, sinkopali «bayram»da ham o‘z sur’ati
      expect(Math.abs(found.bpm - style.bpm)).toBeLessThanOrEqual(2);
    }
  }, 30000);

  it('takrorlanuvchi musiqaning zarbalari vaqt chizig‘i bo‘ylab davom etadi', () => {
    expect(timelineBeats([0, 0.5, 1, 1.5], 0, 5, 0, 2, true)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5]);
    expect(timelineBeats([0, 0.5, 1, 1.5], 10, 20, 1, 2, false)).toEqual([10, 10.5]);
  });

  it('kliplar ritmga tushadi', () => {
    const p = project(clip('a', 5), clip('b', 5), clip('c', 1.3));
    const beats = Array.from({ length: 30 }, (_, i) => i * 0.5);
    expect(cutToBeat(p, beats, 4)).toBe(3);
    const ends = place(p.clips).map((x) => x.end);
    expect(ends[0]).toBeCloseTo(2);
    expect(ends[1]).toBeCloseTo(4);
    // qisqa manba cho‘zilmaydi
    expect(p.clips[2].duration).toBeLessThanOrEqual(1.3 + 1e-6);
  });
});

describe('aqlli amallar', () => {
  it('«eee», «aaa» so‘zlari topiladi, oddiy so‘zlar emas', () => {
    expect(['eee', 'Eee,', 'aaa', 'mmm', 'hmm', 'emm'].every(isFiller)).toBe(true);
    expect(['ha', 'men', 'bu', 'ona', 'aka'].some(isFiller)).toBe(false);
    expect(fillerWords([{ text: 'salom', start: 0, end: 1 }, { text: 'eee', start: 1, end: 2 }])).toEqual([[1, 2]]);
  });

  it('cho‘zilgan bir xil tovush topiladi, o‘zgaruvchan tovush emas', () => {
    const data = new Float32Array(RATE * 4);
    // 1–2 s: tekis unli; 2,5–3,5 s: tez o‘zgaradigan bo‘g‘inlar
    data.set(tone(500, 1, 0.4), RATE);
    for (let i = 0; i < 10; i++) data.set(tone(i % 2 ? 2700 : 350, 0.1, i % 2 ? 0.1 : 0.5), Math.round(RATE * (2.5 + i * 0.1)));
    const found = steadyVowels(data, RATE);
    expect(found).toHaveLength(1);
    expect(found[0][0]).toBeCloseTo(1, 1);
    expect(found[0][1]).toBeCloseTo(2, 1);
  });

  it('qisqa bo‘laklar taklifi kesishmaydi va uzunligi mos', () => {
    const data = new Float32Array(RATE * 90);
    for (let t = 1; t < 88; t += 2) data.set(tone(300, 1.4, 0.3), Math.round(t * RATE));
    const list = suggestShorts(data, RATE, 15);
    expect(list.length).toBeGreaterThan(1);
    list.forEach((s, i) => {
      expect(s.end - s.start).toBeGreaterThan(9);
      expect(s.end - s.start).toBeLessThan(19);
      if (i) expect(s.start).toBeGreaterThanOrEqual(list[i - 1].end - 0.6);
    });
  });
});

describe('rang va effekt', () => {
  it('egri chiziq: tekis — o‘zgarishsiz, ko‘tarilgan — yorug‘roq', () => {
    expect(curveValue(IDENTITY_CURVE, 0.3)).toBeCloseTo(0.3);
    const table = curveTable({ m: [{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }] });
    expect(table.length).toBe(1024);
    expect(table[128 * 4]).toBeGreaterThan(160);
    expect(table[0]).toBe(0);
    expect(table[255 * 4]).toBe(255);
  });

  it('effekt faqat o‘z vaqtida ta’sir qiladi', () => {
    const list = [{ id: 'e', type: 'xira' as const, start: 2, duration: 2, strength: 1 }];
    expect(effectsAt(list, 1)).toHaveLength(0);
    expect(effectsAt(list, 3)).toHaveLength(1);
    expect(effectsAt(list, 4.5)).toHaveLength(0);
  });
});

describe('shablonlar', () => {
  it('to‘rt shablon; mavjud stikerlar; qayta qo‘llashda ikkilanmaydi; kliplar o‘zgarmaydi', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['reklama', 'dars', 'reels', 'stories']);
    const stickers = new Set(STICKERS.map((s) => s.id));
    const styles = new Set(STYLES.map((s) => s.id));
    for (const template of TEMPLATES) {
      expect(styles.has(template.music)).toBe(true);
      for (const s of template.stickers) expect(stickers.has(s.id)).toBe(true);
    }
    const p = project(clip('a', 6), clip('b', 6));
    const marks = new Set<string>();
    applyTemplate(p, 'reklama', marks);
    const [titles, overlays] = [p.titles.length, p.overlays.length];
    applyTemplate(p, 'reklama', marks);
    expect([p.titles.length, p.overlays.length]).toEqual([titles, overlays]);
    expect(p.aspect).toBe('4:5');
    expect(p.clips.map((c) => c.id)).toEqual(['a', 'b']);
    for (const t of p.titles) expect(t.start + t.duration).toBeLessThanOrEqual(duration(p) + 0.5);
  });

  it('kesishda bog‘langan narsalar mos bo‘lakka o‘tadi (teskari klip)', () => {
    const c = clip('a', 10);
    setSpeed(c, { rate: 1, reverse: true });
    const p = project(c);
    p.cues = [{ id: 'c', anchor: 'a', words: [{ text: 'bir', start: 8, end: 9 }] }];
    expect(placeCues(p)[0].start).toBeCloseTo(1);
    cutClip(p, 'a', [[0, 4], [6, 10]]);
    expect(placeCues(p)[0].start).toBeCloseTo(1);
  });
});
