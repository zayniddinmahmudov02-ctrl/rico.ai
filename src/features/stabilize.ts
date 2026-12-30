/**
 * Videoni barqarorlashtirish: kichik kadrlar orasidagi siljish topiladi, harakat
 * yo‘li tekislanadi va farqi `clip.stab` ga yoziladi (manba vaqti bo‘yicha).
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { sourceLength } from '../core/speed';
import type { Asset, Clip, Stabilization } from '../core/types';
import type { Media } from '../media/library';
import type { Report } from '../ui/context';

const WIDTH = 160;
const STEP = 1 / 30;
/** qidiriladigan eng katta siljish, piksel (kadr kengligining ~7% i) */
const RANGE = 11;

/** `next` kadr `prev` ga nisbatan qancha surilgan: eng kichik farqli joy, parabola bilan aniqlashtirilgan */
export function shiftBetween(prev: Uint8Array, next: Uint8Array, width: number, height: number): [number, number] {
  const cost = (dx: number, dy: number) => {
    let sum = 0;
    for (let y = RANGE; y < height - RANGE; y += 2) {
      for (let x = RANGE; x < width - RANGE; x += 2) sum += Math.abs(next[(y + dy) * width + x + dx] - prev[y * width + x]);
    }
    return sum;
  };
  let best: [number, number] = [0, 0];
  let low = cost(0, 0);
  const look = (cx: number, cy: number, span: number, step: number) => {
    for (let dy = cy - span; dy <= cy + span; dy += step) {
      for (let dx = cx - span; dx <= cx + span; dx += step) {
        if (Math.abs(dx) > RANGE || Math.abs(dy) > RANGE) continue;
        const c = cost(dx, dy);
        if (c < low) [low, best] = [c, [dx, dy]];
      }
    }
  };
  look(0, 0, 9, 3);
  look(best[0], best[1], 2, 1);
  const refine = (a: number, b: number, c: number) => (a + c - 2 * b > 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * (a + c - 2 * b)))) : 0);
  const [x, y] = best;
  const inside = Math.abs(x) < RANGE && Math.abs(y) < RANGE;
  return inside ? [x + refine(cost(x - 1, y), low, cost(x + 1, y)), y + refine(cost(x, y - 1), low, cost(x, y + 1))] : best;
}

/** harakat yo‘lining silliqlangani minus o‘zi (gauss, `sigma` kadr) */
export function correction(path: number[], sigma: number): number[] {
  const radius = Math.ceil(sigma * 3);
  return path.map((value, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      // chetlarda yo‘l davom etgandek aks ettiriladi: boshida va oxirida sakramaydi
      const j = i + k;
      const at = j < 0 ? 2 * path[0] - path[Math.min(path.length - 1, -j)]
        : j >= path.length ? 2 * path.at(-1)! - path[Math.max(0, 2 * path.length - 2 - j)] : path[j];
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sum += at * w;
      weight += w;
    }
    return sum / weight - value;
  });
}

export async function stabilize(media: Media, asset: Asset, clip: Clip, report: Report, signal: AbortSignal): Promise<Stabilization> {
  const from = clip.in;
  const to = Math.min(asset.duration, clip.in + Math.max(0.2, sourceLength(clip)));
  const input = new Input({ source: new BlobSource(media.get(asset.id)!.blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Faylda video yo‘q.');
    const height = Math.max(40, Math.round((WIDTH * asset.height) / asset.width));
    const sink = new CanvasSink(track, { width: WIDTH, height, fit: 'fill', poolSize: 1 });
    const first = await track.getFirstTimestamp();
    const times = Array.from({ length: Math.max(2, Math.floor((to - from) / STEP)) }, (_, i) => Math.max(first, from + i * STEP));
    const canvas = new OffscreenCanvas(WIDTH, height);
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    const xs = [0];
    const ys = [0];
    let prev: Uint8Array | null = null;
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal.throwIfAborted();
      if (frame) g.drawImage(frame.canvas, 0, 0);
      const { data } = g.getImageData(0, 0, WIDTH, height);
      const gray = new Uint8Array(WIDTH * height);
      for (let p = 0; p < gray.length; p++) gray[p] = (data[p * 4] * 54 + data[p * 4 + 1] * 183 + data[p * 4 + 2] * 19) >> 8;
      if (prev) {
        const [dx, dy] = shiftBetween(prev, gray, WIDTH, height);
        xs.push(xs.at(-1)! + dx);
        ys.push(ys.at(-1)! + dy);
      }
      prev = gray;
      if (i++ % 15 === 0) report(i / times.length, 'Kadrlar harakati o‘lchanmoqda…');
    }
    const limit = (values: number[], size: number) => values.map((v) => Math.round(Math.max(-0.06, Math.min(0.06, v / size)) * 10000) / 10000);
    const dx = limit(correction(xs, 15), WIDTH);
    const dy = limit(correction(ys, 15), height);
    const most = Math.max(0.005, ...dx.map(Math.abs), ...dy.map(Math.abs));
    return { step: STEP, from, dx, dy, zoom: Math.round((1 + 2 * most) * 1000) / 1000 };
  } finally {
    input.dispose();
  }
}
