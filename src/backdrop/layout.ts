/** Fonni kesish, personajni joylash va subtitr xavfsiz zonasi. Toza funksiyalar. */
import type { Aspect, Backdrop, Placement, Project, SubtitleStyle } from '../core/types';
import type { Box } from './matte';

export interface Point {
  x: number;
  y: number;
}

/** 9:16 da eng pastki shu ulush Instagram tugmalari va tavsifi uchun bo‘sh qoladi */
export const INSTAGRAM_BOTTOM = 0.2;
/**
 * Fon tanlanganda 9:16 subtitr markazi: ikki qatorli blok pastki zonaga kirmaydi va
 * iyakdan pastda turadi (tayyor personajlarda iyak 0,60–0,71 balandlikda). Shuning
 * uchun ko‘rish oynasidagi 35% lik chiziqdan (ui/guides.ts) pastroq: u yerda og‘iz yopiladi.
 */
export const BACKDROP_SUBTITLE_Y = 0.755;

export const BLUR_MAX = 20;
export const SCALE_MIN = 0.4;
export const SCALE_MAX = 2.5;
export const SHIFT_MAX = 0.8;

export const defaultBackdrop = (id: string): Backdrop => ({ id, blur: 0, brightness: 0, temperature: 0, place: {} });
export const defaultPlacement = (): Placement => ({ x: 0, y: 0, scale: 1 });

export const placementOf = (backdrop: Backdrop, aspect: Aspect): Placement => backdrop.place[aspect] ?? defaultPlacement();

const within = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export const clampPlacement = (p: Placement): Placement => ({
  x: within(p.x, -SHIFT_MAX, SHIFT_MAX),
  y: within(p.y, -SHIFT_MAX, SHIFT_MAX),
  scale: within(p.scale, SCALE_MIN, SCALE_MAX),
});

/**
 * «Cover»: manbaning chiqish nisbatidagi eng katta qismi, fokus nuqtasi markazda
 * (chetdan chiqsa, ichkariga suriladi). Rasm cho‘zilmaydi.
 */
export function coverCrop(width: number, height: number, outWidth: number, outHeight: number, focus: Point): Box {
  const scale = Math.max(outWidth / width, outHeight / height);
  const w = outWidth / scale;
  const h = outHeight / scale;
  return { x: within(focus.x * width - w / 2, 0, width - w), y: within(focus.y * height - h / 2, 0, height - h), w, h };
}

/** personaj bo‘yi (kadr balandligi ulushida) va eng katta kengligi (kadr kengligi ulushida) */
const FIT: Record<Aspect, { height: number; width: number }> = {
  '9:16': { height: 0.74, width: 1.1 },
  '4:5': { height: 0.8, width: 1.02 },
  '16:9': { height: 0.86, width: 0.7 },
  '1:1': { height: 0.84, width: 0.96 },
};

/**
 * Personaj rasmi kadrning qayeriga chiziladi. `box` — rasmdagi odam, `center` —
 * yuz markazining x i (rasm pikselida). Odamning pasti kadr pastida, yuzi o‘rtada.
 */
export function placeCharacter(
  aspect: Aspect, frame: { width: number; height: number }, image: { width: number; height: number },
  box: Box, center: number, placement: Placement,
): Box {
  const fit = FIT[aspect];
  const scale = Math.min((fit.height * frame.height) / box.h, (fit.width * frame.width) / box.w) * placement.scale;
  return {
    x: frame.width * (0.5 + placement.x) - center * scale,
    y: frame.height * (1 + placement.y) - (box.y + box.h) * scale,
    w: image.width * scale,
    h: image.height * scale,
  };
}

/**
 * Subtitr ko‘rinishi: fon tanlangan 9:16 kadrda «Pastda» Instagram zonasidan
 * yuqoriroq turadi. Balandlik qo‘lda surilgan bo‘lsa, o‘zgartirilmaydi.
 */
export function subtitleStyle(project: Pick<Project, 'backdrop' | 'aspect' | 'subtitle'>): SubtitleStyle {
  const style = project.subtitle;
  const lift = !!project.backdrop && project.aspect === '9:16' && style.y === undefined && style.position === 'bottom';
  return lift ? { ...style, y: BACKDROP_SUBTITLE_Y } : style;
}
