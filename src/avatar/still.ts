/**
 * Modelga beriladigan 9:16 kadr. Fon tanlanmagan bo‘lsa, rasm o‘z xonasi bilan
 * butunligicha ishlatiladi (kesib olinmaydi, faqat kadrga qirqiladi). Fon
 * tanlangan bo‘lsa, odam sifatli niqob bilan ajratilib, soya va fon nurining
 * aksi bilan qo‘yiladi.
 */
import { defaultPlacement, placeCharacter, placementOf } from '../backdrop/layout';
import { plateOf, prepareBackdrop } from '../backdrop/library';
import { alphaBox, applyMatte, tighten, type Box } from '../backdrop/matte';
import { BackdropPainter } from '../backdrop/paint';
import type { Asset, Backdrop, Project } from '../core/types';
import { autoFace, faceBox } from '../face/face';
import type { Media } from '../media/library';
import type { PresenterModel } from './model';

export const STILL = { width: 768, height: 1344 };

export interface Still {
  blob: Blob;
  bitmap: ImageBitmap;
  /** yuz markazi, kadr ulushida */
  focus: { x: number; y: number };
}

const within = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Kadr nisbatidagi eng katta qism: yuz o‘rtada (eniga) va yuqoridan 40% da. */
export function portraitCrop(width: number, height: number, face: Box | null, aspect = STILL.width / STILL.height): Box {
  const w = Math.min(width, height * aspect);
  const h = w / aspect;
  const cx = face ? face.x + face.w / 2 : width / 2;
  const cy = face ? face.y + face.h / 2 : height * 0.4;
  return { x: within(cx - w / 2, 0, width - w), y: within(cy - h * 0.4, 0, height - h), w, h };
}

/** Niqobdagi oq — odam. Server niqobi kulrang PNG: qizil kanali alfa. */
async function maskOf(png: Blob, width: number, height: number): Promise<Float32Array> {
  const image = await createImageBitmap(png, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  image.close();
  const { data } = ctx.getImageData(0, 0, width, height);
  const mask = new Float32Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4] / 255;
  return mask;
}

const png = (canvas: OffscreenCanvas) => canvas.convertToBlob({ type: 'image/png' });

/** odam: fonsiz nusxa va u turgan joy */
async function cutPerson(
  asset: Asset, media: Media, model: PresenterModel | null, signal: AbortSignal,
): Promise<{ bitmap: ImageBitmap; box: Box } | null> {
  const source = media.get(asset.id)!.bitmap!;
  const { width, height } = source;
  let alpha: Blob | null = null;
  if (model) {
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')!.drawImage(source, 0, 0);
    try {
      alpha = await model.matte(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 }), signal);
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn('Server niqobi olinmadi, brauzerdagisi ishlatiladi', e);
    }
  }
  // zaxira: brauzerdagi segmentatsiya (chetlari qo‘polroq)
  if (!alpha) return media.cutout(asset);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  // xira tuman olib tashlanadi, chetdagi eski fon rangi odam rangi bilan almashtiriladi
  applyMatte(pixels.data, tighten(await maskOf(alpha, width, height), 0.06, 0.94), width, height);
  const box = alphaBox(pixels.data, width, height);
  if (!box) return null;
  ctx.putImageData(pixels, 0, 0);
  return { bitmap: await createImageBitmap(canvas), box };
}

/** Odamning orqasiga mayin soya va chetiga fon nurining aksi: «yopishtirilgan» ko‘rinmasin. */
function blend(background: OffscreenCanvas, person: OffscreenCanvas): OffscreenCanvas {
  const { width, height } = background;
  const out = new OffscreenCanvas(width, height);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(background, 0, 0);
  ctx.save();
  ctx.filter = 'brightness(0) blur(26px)';
  ctx.globalAlpha = 0.28;
  ctx.drawImage(person, width * 0.018, height * 0.012);
  ctx.restore();
  ctx.drawImage(person, 0, 0);

  // chet tasmasi: odam alfasi minus uning xiralashgan nusxasi
  const rim = new OffscreenCanvas(width, height);
  const r = rim.getContext('2d')!;
  r.drawImage(person, 0, 0);
  r.globalCompositeOperation = 'destination-out';
  r.filter = 'blur(14px)';
  r.drawImage(person, 0, 0);
  r.filter = 'none';
  r.globalCompositeOperation = 'source-in';
  r.filter = 'blur(30px)';
  r.drawImage(background, 0, 0);
  ctx.globalAlpha = 0.55;
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(rim, 0, 0);
  return out;
}

async function onBackdrop(
  project: Project, backdrop: Backdrop, asset: Asset, media: Media, model: PresenterModel | null, signal: AbortSignal,
): Promise<{ canvas: OffscreenCanvas; focus: { x: number; y: number } } | null> {
  const cut = await cutPerson(asset, media, model, signal);
  if (!cut) return null;
  // muqova-rasm doim tik: fonning tik fayli kerak
  await prepareBackdrop({ ...project, aspect: '9:16', backdrop, clips: [] }, media);
  const { width, height } = STILL;
  const face = autoFace(asset.face);
  const head = face ? faceBox(face) : null;
  const center = head ? head.x + head.w / 2 : cut.box.x + cut.box.w / 2;
  const background = new BackdropPainter().compose(0, backdrop, '9:16', width, height, plateOf(backdrop, '9:16', media), null);
  const placement = backdrop.place['9:16'] ? placementOf(backdrop, '9:16') : defaultPlacement();
  const at = placeCharacter('9:16', STILL, cut.bitmap, cut.box, center, placement);
  const person = new OffscreenCanvas(width, height);
  const ctx = person.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cut.bitmap, at.x, at.y, at.w, at.h);
  const scale = at.w / cut.bitmap.width;
  const focus = head
    ? { x: (at.x + (head.x + head.w / 2) * scale) / width, y: (at.y + (head.y + head.h / 2) * scale) / height }
    : { x: 0.5, y: 0.4 };
  return { canvas: blend(background, person), focus };
}

export async function buildStill(
  project: Project, asset: Asset, media: Media, model: PresenterModel | null, signal: AbortSignal,
): Promise<Still> {
  const source = media.get(asset.id)?.bitmap;
  if (!source) throw new Error(`«${asset.name}» rasmi ochilmadi.`);
  let canvas: OffscreenCanvas | null = null;
  let focus = { x: 0.5, y: 0.4 };
  if (project.backdrop) {
    const made = await onBackdrop(project, project.backdrop, asset, media, model, signal);
    if (made) ({ canvas, focus } = made);
  }
  if (!canvas) {
    const face = autoFace(asset.face);
    const box = face ? faceBox(face) : null;
    const crop = portraitCrop(source.width, source.height, box);
    canvas = new OffscreenCanvas(STILL.width, STILL.height);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, STILL.width, STILL.height);
    if (box) {
      focus = {
        x: within((box.x + box.w / 2 - crop.x) / crop.w, 0, 1),
        y: within((box.y + box.h / 2 - crop.y) / crop.h, 0, 1),
      };
    }
  }
  const blob = await png(canvas);
  return { blob, bitmap: await createImageBitmap(canvas), focus };
}
