/** Rasmdagi yuz bilan ishlaydigan umumiy bo‘laklar («Klip» va «Matn» bo‘limlari). */
import type { Asset, DetectedFace } from '../core/types';
import { autoFace, faceBox } from '../face/face';
import type { Ctx } from './context';
import { h } from './dom';
import { faceDialog } from './faceDialog';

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

/** «Yuzni belgilash» oynasi: natija rasmga yoziladi, shu rasmli hamma klip gapiradi. */
export function markFace(ctx: Ctx, asset: Asset) {
  const { store, media, player } = ctx;
  const bitmap = media.get(asset.id)?.bitmap;
  if (!bitmap) return ctx.toast('Rasm topilmadi.', true);
  player.pause();
  faceDialog(bitmap, asset.face, (points) => store.update((p) => {
    const target = p.assets.find((a) => a.id === asset.id);
    if (!target) return;
    target.face = { ...target.face, points, gender: target.face?.gender ?? 'erkak' };
    for (const c of p.clips) if (c.assetId === asset.id) c.talk = true;
  }));
}
