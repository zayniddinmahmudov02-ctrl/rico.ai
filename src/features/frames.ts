/** «Avto rang» uchun klipdan bir nechta kichik kadr olish. */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { Asset, Clip } from '../core/types';
import type { Media } from '../media/library';

const WIDTH = 160;

function pixels(source: CanvasImageSource, width: number, height: number): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(WIDTH, Math.max(1, Math.round((WIDTH * height) / width)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function sampleFrames(media: Media, asset: Asset, clip: Clip, count = 6): Promise<Uint8ClampedArray[]> {
  const entry = media.get(asset.id);
  if (!entry) return [];
  if (entry.bitmap) return [pixels(entry.bitmap, entry.bitmap.width, entry.bitmap.height)];
  const input = new Input({ source: new BlobSource(entry.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const sink = new CanvasSink(track, { width: WIDTH });
    const first = await track.getFirstTimestamp();
    const end = Math.min(asset.duration, clip.in + clip.duration);
    const times = Array.from({ length: count }, (_, i) => Math.max(first, clip.in + ((end - clip.in) * (i + 0.5)) / count));
    const out: Uint8ClampedArray[] = [];
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (frame) out.push(pixels(frame.canvas, frame.canvas.width, frame.canvas.height));
    }
    return out;
  } finally {
    input.dispose();
  }
}
