/** Vaqt chizig‘idagi video kadrlari: har fayldan bir marta bir nechta kichik kadr olinadi. */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { sourceAt } from '../core/speed';
import type { Asset, Clip } from '../core/types';
import type { Media } from '../media/library';

const HEIGHT = 56;
const MOST = 60;
/** canvas eni chegarasi: juda yaqinlashtirilganda kadrlar biroz cho‘ziladi */
const WIDEST = 8000;

export interface Strip {
  frames: (HTMLCanvasElement | OffscreenCanvas)[];
  /** kadrlar orasidagi vaqt, soniya */
  step: number;
}

/** null — hali o‘qilmoqda yoki o‘qib bo‘lmadi */
const strips = new Map<string, Strip | null>();
/** bittadan o‘qiladi: ko‘rish oynasining dekoderiga xalaqit bermasin */
let queue: Promise<void> = Promise.resolve();

async function read(blob: Blob, duration: number): Promise<Strip | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const count = Math.max(8, Math.min(MOST, Math.ceil(duration)));
    const step = duration / count;
    const first = await track.getFirstTimestamp();
    const times = Array.from({ length: count }, (_, i) => first + (i + 0.5) * step);
    const sink = new CanvasSink(track, { height: HEIGHT });
    const frames: Strip['frames'] = [];
    for await (const found of sink.canvasesAtTimestamps(times)) {
      const frame = found?.canvas ?? frames.at(-1);
      if (frame) frames.push(frame);
    }
    return frames.length ? { frames, step } : null;
  } finally {
    input.dispose();
  }
}

/** tayyor bo‘lsa kadrlarni qaytaradi; bo‘lmasa o‘qishni boshlaydi va tugagach `ready` ni chaqiradi */
export function filmstrip(media: Media, asset: Asset, ready: () => void): Strip | null {
  const found = strips.get(asset.id);
  if (found !== undefined) return found;
  const entry = media.get(asset.id);
  if (!entry || !asset.duration) return null;
  strips.set(asset.id, null);
  queue = queue.then(async () => {
    try {
      const strip = await read(entry.blob, asset.duration);
      strips.set(asset.id, strip);
      if (strip) ready();
    } catch (e) {
      console.warn('Vaqt chizig‘i uchun kadrlar o‘qilmadi', e);
    }
  });
  return null;
}

/** klipning `width` pikselli bo‘lagiga mos kadrlar qatori */
export function stripCanvas(strip: Strip, clip: Clip, width: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'strip';
  canvas.width = Math.max(2, Math.min(WIDEST, Math.round(width)));
  canvas.height = HEIGHT;
  const g = canvas.getContext('2d')!;
  const tile = Math.max(8, (strip.frames[0].width / strip.frames[0].height) * HEIGHT);
  for (let x = 0; x < canvas.width; x += tile) {
    const local = Math.min(clip.duration, ((x + tile / 2) / canvas.width) * clip.duration);
    const at = Math.max(0, Math.min(strip.frames.length - 1, Math.floor(sourceAt(clip, local) / strip.step)));
    g.drawImage(strip.frames[at], x, 0, tile, HEIGHT);
  }
  return canvas;
}
