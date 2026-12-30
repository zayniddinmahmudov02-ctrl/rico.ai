/**
 * Yuzni kuzatish: video kadrlarida yuz topiladi va klipga keyframe yoziladi —
 * kadr qirqilganda (masalan yotiq videodan tik video) yuz markazda qoladi.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { setKey } from '../core/keys';
import { anchorRange, localAt } from '../core/speed';
import { defaultTransform, type Asset, type Aspect, type Clip } from '../core/types';
import { faceCenter } from '../face/detect';
import type { Media } from '../media/library';
import { outputSize } from '../render/scene';
import { fitView } from '../render/transform';
import type { Report } from '../ui/context';

const EVERY = 0.5;

/** bo‘sh (topilmagan) joylar qo‘shnilaridan to‘ldiriladi va silliqlanadi */
export function smoothPath(values: (number | null)[]): number[] {
  const known = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
  const filled = values.map((v, i) => {
    if (v !== null) return v;
    const next = known.find((k) => k > i);
    const prev = [...known].reverse().find((k) => k < i);
    if (prev === undefined) return next === undefined ? 0.5 : values[next]!;
    if (next === undefined) return values[prev]!;
    return values[prev]! + ((values[next]! - values[prev]!) * (i - prev)) / (next - prev);
  });
  return filled.map((_, i) => {
    const near = filled.slice(Math.max(0, i - 2), i + 3);
    return near.reduce((s, v) => s + v, 0) / near.length;
  });
}

/**
 * Markazi `center` bo‘lgan yuz kadr o‘rtasiga kelishi uchun siljish; tasvir
 * chetlari ochilib qolmaydigan chegarada.
 */
export function panFor(center: number, shown: number, out: number): number {
  const room = Math.max(0, (shown - out) / 2 / out);
  return Math.max(-room, Math.min(room, (-(center - 0.5) * shown) / out));
}

/** Topilgan yuzlar soni qaytadi. */
export async function followFace(
  media: Media, asset: Asset, clip: Clip, aspect: Aspect, report: Report, signal: AbortSignal,
): Promise<number> {
  const input = new Input({ source: new BlobSource(media.get(asset.id)!.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Faylda video yo‘q.');
    const [a, b] = anchorRange(clip);
    const from = Math.max(0, a);
    const to = Math.min(asset.duration, b);
    const sink = new CanvasSink(track, { width: Math.min(640, asset.width), poolSize: 1 });
    const first = await track.getFirstTimestamp();
    const times: number[] = [];
    for (let t = from; t < to - 0.05; t += EVERY) times.push(Math.max(first, t));
    const xs: (number | null)[] = [];
    const ys: (number | null)[] = [];
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal.throwIfAborted();
      report(i++ / times.length, 'Yuz qidirilmoqda…');
      const bitmap = frame ? await createImageBitmap(frame.canvas) : null;
      const found = bitmap ? await faceCenter(bitmap) : null;
      bitmap?.close();
      xs.push(found?.x ?? null);
      ys.push(found?.y ?? null);
    }
    const found = xs.filter((v) => v !== null).length;
    if (!found) return 0;
    const x = smoothPath(xs);
    const y = smoothPath(ys);
    const out = outputSize(aspect, 1080);
    const base = clip.transform ?? defaultTransform();
    clip.fit = 'cover';
    // qo‘lda qo‘yilgan o‘lcham saqlanadi, joylashuvni endi kuzatuv boshqaradi
    const { box } = fitView(out, asset, { ...base, x: 0, y: 0 }, 'cover');
    delete clip.keys;
    let last: { x: number; y: number } | null = null;
    times.forEach((time, k) => {
      const next = { x: panFor(x[k], box.w, out.width), y: panFor(y[k], box.h, out.height) };
      // mayda titrashlar keyframe bo‘lmaydi
      if (last && k < times.length - 1 && Math.abs(next.x - last.x) < 0.015 && Math.abs(next.y - last.y) < 0.015) return;
      last = next;
      setKey(clip, localAt(clip, time), { ...next, ease: 'inout' });
    });
    return found;
  } finally {
    input.dispose();
  }
}
