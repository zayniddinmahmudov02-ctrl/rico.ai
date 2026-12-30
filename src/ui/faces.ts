/** Rasmdagi yuz ko‘rinishi («Klip» va «Matn» bo‘limlari). */
import type { Asset, DetectedFace } from '../core/types';
import { autoFace, faceBox } from '../face/face';
import type { Ctx } from './context';
import { h } from './dom';

/** Kichik kvadrat ko‘rinish: yuz bo‘lsa — yuz kesimi, bo‘lmasa — rasmning o‘rtasi. */
export function faceThumb(bitmap: ImageBitmap | undefined, face: DetectedFace | null): HTMLCanvasElement {
  const thumb = h('canvas', { width: 96, height: 96 });
  if (!bitmap) return thumb;
  const box = face ? faceBox(face) : null;
  const side = box ? Math.max(box.w, box.h) * 1.2 : Math.min(bitmap.width, bitmap.height);
  const [x, y] = box ? [box.x + box.w / 2, box.y + box.h / 2] : [bitmap.width / 2, bitmap.height / 2];
  thumb.getContext('2d')!.drawImage(bitmap, x - side / 2, y - side / 2, side, side, 0, 0, thumb.width, thumb.height);
  return thumb;
}

export const photoThumb = (ctx: Ctx, asset: Asset) => faceThumb(ctx.media.get(asset.id)?.bitmap, autoFace(asset.face));
