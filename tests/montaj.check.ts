/** Ko‘p qatlamli montaj: qatlamlar, bo‘lish/birlashtirish/nusxalash va joylashtirish hisobi. */
import { describe, expect, it } from 'vitest';
import { addOverlay, moveOverlay, overlaysAt, pruneLayers, removeOverlay, setTrackFlag, shiftLayer } from '../src/core/layers';
import {
  copyItem, duplicateItem, isLocked, mergeItem, pasteItem, removeItem, spanOf, splitItem, trimTo,
} from '../src/core/ops';
import { duration, place, placeAudio, placeCues, removeAsset } from '../src/core/timeline';
import { defaultColor, defaultTransform, emptyProject, type Clip, type Overlay, type Project } from '../src/core/types';
import { addOverlayItem } from '../src/features/edit';
import { covers, fitView, hits, itemView, mapPoint } from '../src/render/transform';

const clip = (id: string, length: number, from = 0): Clip => ({
  id, assetId: 'v', in: from, duration: length, volume: 1, fit: 'auto', motion: 'none',
  transition: { type: 'none', duration: 0.5 }, color: defaultColor(),
});

function project(): Project {
  const p = emptyProject();
  p.assets = [
    { id: 'v', name: 'v.mp4', kind: 'video', duration: 30, width: 1920, height: 1080, hasAudio: true, size: 1 },
    { id: 'i', name: 'i.png', kind: 'image', duration: 0, width: 800, height: 800, hasAudio: false, size: 1 },
    { id: 'x', name: 'x.wav', kind: 'audio', duration: 20, width: 0, height: 0, hasAudio: true, size: 1 },
  ];
  p.clips = [clip('a', 10)];
  return p;
}

const item = (p: Project, assetId: string | null, start: number, length: number): Overlay =>
  addOverlay(p, { assetId, start, duration: length, in: 0, volume: 1, opacity: 1, transform: defaultTransform(0.5) });

describe('qatlamlar', () => {
  it('yangi qatlam faqat joy band bo‘lganda ochiladi', () => {
    const p = project();
    const a = item(p, 'i', 0, 3);
    const b = item(p, 'i', 3, 2);
    const c = item(p, 'i', 1, 2);
    expect(p.layers).toHaveLength(2);
    expect(b.layerId).toBe(a.layerId);
    expect(c.layerId).not.toBe(a.layerId);
    // pastdan yuqoriga
    expect(overlaysAt(p, 2).map((o) => o.id)).toEqual([a.id, c.id]);
  });

  it('yashirilgan qatlam ko‘rinmaydi, lekin davomiylik o‘zgarmaydi', () => {
    const p = project();
    const a = item(p, 'i', 12, 3);
    expect(duration(p)).toBe(15);
    setTrackFlag(p, a.layerId, 'hidden', true);
    expect(overlaysAt(p, 13)).toEqual([]);
    expect(duration(p)).toBe(15);
  });

  it('band joyga ko‘chirilsa yuqoridagi bo‘sh qatlamga tushadi, bo‘sh qatlam yo‘qoladi', () => {
    const p = project();
    item(p, 'i', 0, 3);
    const b = item(p, 'i', 5, 3);
    const c = item(p, 'i', 1, 2);
    moveOverlay(p, b.id, 1.5, 0);
    pruneLayers(p);
    expect(p.layers).toHaveLength(3);
    expect(b.layerId).toBe(p.layers[2].id);
    removeOverlay(p, c.id);
    expect(p.layers).toHaveLength(2);
    shiftLayer(p, b.layerId, -1);
    expect(p.layers[0].id).toBe(b.layerId);
  });

  it('fayl o‘chirilsa, uning ustki elementlari va bo‘sh qatlamlar ham ketadi', () => {
    const p = project();
    item(p, 'i', 0, 3);
    removeAsset(p, 'i');
    expect(p.overlays).toEqual([]);
    expect(p.layers).toEqual([]);
  });

  it('stiker video oxiridan oshmaydi', () => {
    const p = project();
    const ref = addOverlayItem(p, { sticker: 'yurak' }, 9)!;
    expect(spanOf(p, ref)).toEqual({ start: 9, end: 10 });
    expect(addOverlayItem(p, { assetId: 'x' }, 0)).toBeNull();
  });
});

describe('tahrirlash amallari', () => {
  it('klip bo‘linadi va qayta birlashadi; bog‘langan ovoz va subtitr joyida qoladi', () => {
    const p = project();
    p.audio = [{ id: 'n', assetId: 'x', role: 'voice', anchor: 'a', start: 6, in: 0, duration: 2, volume: 1, fadeIn: 0, fadeOut: 0, loop: false }];
    p.cues = [{ id: 'c', anchor: 'a', words: [{ text: 'bir', start: 6.2, end: 6.8 }] }];
    const right = splitItem(p, { kind: 'clip', id: 'a' }, 4)!;
    expect(place(p.clips).map((x) => [x.start, x.end])).toEqual([[0, 4], [4, 10]]);
    expect(p.audio[0].anchor).toBe(right.id);
    const merged = mergeItem(p, right)!;
    expect(merged.id).toBe('a');
    expect(p.clips).toHaveLength(1);
    expect(p.clips[0].duration).toBeCloseTo(10);
    expect(placeAudio(p)[0].start).toBeCloseTo(6);
    expect(placeCues(p)[0].start).toBeCloseTo(6.2);
  });

  it('uzilgan bo‘laklar birlashmaydi', () => {
    const p = project();
    p.clips = [clip('a', 4), clip('b', 4, 8)];
    expect(mergeItem(p, { kind: 'clip', id: 'a' })).toBeNull();
  });

  it('ustki video bo‘linganda manba vaqti davom etadi va qayta birlashadi', () => {
    const p = project();
    const o = item(p, 'v', 2, 6);
    const rest = splitItem(p, { kind: 'overlay', id: o.id }, 5)!;
    const second = p.overlays.find((x) => x.id === rest.id)!;
    expect([second.start, second.duration, second.in]).toEqual([5, 3, 3]);
    second.transform.x = 0.3;
    expect(p.overlays[0].transform.x).toBe(0);
    mergeItem(p, rest);
    expect(p.overlays.map((x) => [x.start, x.duration])).toEqual([[2, 6]]);
  });

  it('kursorgacha kesish: chapdan va o‘ngdan', () => {
    const p = project();
    const o = item(p, 'v', 2, 6);
    const ref = { kind: 'overlay', id: o.id } as const;
    expect(trimTo(p, ref, 3, 'start')).toBe(true);
    expect([o.start, o.duration, o.in]).toEqual([3, 5, 1]);
    expect(trimTo(p, ref, 6, 'end')).toBe(true);
    expect([o.start, o.duration]).toEqual([3, 3]);
    expect(trimTo(p, ref, 6, 'end')).toBe(false);
    expect(trimTo(p, { kind: 'clip', id: 'a' }, 3, 'start')).toBe(true);
    expect([p.clips[0].in, p.clips[0].duration]).toEqual([3, 7]);
  });

  it('nusxalash klipning ovozi bilan birga, qo‘yish kursor joyiga', () => {
    const p = project();
    p.audio = [{ id: 'n', assetId: 'x', role: 'voice', anchor: 'a', start: 1, in: 0, duration: 2, volume: 1, fadeIn: 0, fadeOut: 0, loop: false }];
    const copy = duplicateItem(p, { kind: 'clip', id: 'a' })!;
    expect(p.clips.map((c) => c.id)).toEqual(['a', copy.id]);
    expect(p.audio).toHaveLength(2);
    expect(p.audio[1].anchor).toBe(copy.id);

    const o = item(p, 'i', 0, 3);
    const board = copyItem(p, { kind: 'overlay', id: o.id })!;
    const pasted = pasteItem(p, board, 1)!;
    expect(spanOf(p, pasted)).toEqual({ start: 1, end: 4 });
    expect(p.layers).toHaveLength(2);
    p.assets = p.assets.filter((a) => a.id !== 'i');
    expect(pasteItem(p, board, 1)).toBeNull();
  });

  it('qulf va o‘chirish', () => {
    const p = project();
    const o = item(p, 'i', 0, 3);
    const ref = { kind: 'overlay', id: o.id } as const;
    expect(isLocked(p, ref)).toBe(false);
    setTrackFlag(p, o.layerId, 'locked', true);
    setTrackFlag(p, 'main', 'locked', true);
    expect(isLocked(p, ref)).toBe(true);
    expect(isLocked(p, { kind: 'clip', id: 'a' })).toBe(true);
    removeItem(p, ref);
    expect(p.layers).toEqual([]);
  });
});

describe('joylashtirish', () => {
  const out = { width: 1080, height: 1920 };
  const wide = { width: 1920, height: 1080 };
  const tall = { width: 1080, height: 1920 };

  it('nisbati mos tasvir kadrni aynan to‘ldiradi', () => {
    const view = fitView(out, tall, defaultTransform(), 'auto');
    expect(view.box).toMatchObject({ cx: 540, cy: 960, w: 1080, h: 1920 });
    expect(covers(view)).toBe(true);
    expect(mapPoint(view, 0, 0)).toEqual([expect.closeTo(0, 5), expect.closeTo(0, 5)]);
  });

  it('keng tasvir tik kadrda to‘liq sig‘adi, «to‘ldirish»da qoplaydi', () => {
    expect(fitView(out, wide, defaultTransform(), 'auto').box.w).toBeCloseTo(1080);
    expect(covers(fitView(out, wide, defaultTransform(), 'auto'))).toBe(false);
    expect(covers(fitView(out, wide, defaultTransform(), 'cover'))).toBe(true);
  });

  it('90° burilgan keng video tik kadrni to‘ldiradi; kichik burishda burchak ochilmaydi', () => {
    const turned = fitView(out, wide, { ...defaultTransform(), rotation: 90 }, 'auto');
    expect(covers(turned)).toBe(true);
    expect(turned.box.w).toBeCloseTo(1920);
    expect(covers(fitView(out, tall, { ...defaultTransform(), rotation: 7 }, 'cover'))).toBe(true);
  });

  it('ko‘zgu va qirqish', () => {
    const flipped = fitView(out, tall, { ...defaultTransform(), flipH: true }, 'cover');
    expect(mapPoint(flipped, 0, 0.5)[0]).toBeCloseTo(1);
    const cropped = fitView(out, tall, { ...defaultTransform(), crop: { l: 0.25, t: 0, r: 0.25, b: 0 } }, 'contain');
    expect(cropped.crop).toEqual([0.25, 0, 0.5, 1]);
    expect(cropped.box.w).toBeCloseTo(540);
  });

  it('ustki element kadr kengligining ulushi bo‘ladi va bosilganda topiladi', () => {
    const view = itemView(out, wide, { ...defaultTransform(0.5), x: 0.25 });
    expect(view.box.w).toBeCloseTo(540);
    expect(view.box.cx).toBeCloseTo(810);
    expect(hits(out, view, 810, 960)).toBe(true);
    expect(hits(out, view, 200, 960)).toBe(false);
  });
});
