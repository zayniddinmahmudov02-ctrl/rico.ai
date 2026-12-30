/**
 * Tasvirni kadrga joylashtirish hisobi: qirqish, burish, ko‘zgu, o‘lcham, joy.
 * Toza funksiyalar — kompozitor shaderi ham, ko‘rish oynasidagi ramka ham shunga tayanadi.
 */
import type { Transform } from '../core/types';

export interface Size {
  width: number;
  height: number;
}

export type Fit = 'auto' | 'cover' | 'contain';

/** Tasvirning kadrdagi to‘rtburchagi, chiqish pikselida. */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** gradus, soat strelkasi bo‘yicha */
  rotation: number;
}

export interface View {
  /** kadr nuqtasi (chap yuqoridan 0…1) → qirqilgan tasvir ichidagi 0…1; ustunlar tartibidagi mat3 */
  matrix: Float32Array;
  /** qirqilgan qism manbada: x, y, kenglik, balandlik (0…1) */
  crop: [number, number, number, number];
  box: Box;
}

/** har chetdan ko‘pi bilan shuncha qirqiladi: tasvirdan doim nimadir qoladi */
export const CROP_MAX = 0.45;

/** nisbat shundan ko‘p farq qilsa, «Avtomatik» kadrni to‘ldirmaydi, to‘liq ko‘rsatadi */
const FAR = 0.6;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function cropOf(t: Transform): [number, number, number, number] {
  const cut = (v: number) => Math.max(0, Math.min(CROP_MAX, v));
  const { l, t: top, r, b } = t.crop;
  return [cut(l), cut(top), 1 - cut(l) - cut(r), 1 - cut(top) - cut(b)];
}

function build(out: Size, content: Size, scale: number, t: Transform, crop: View['crop']): View {
  const cos = Math.cos(radians(t.rotation));
  const sin = Math.sin(radians(t.rotation));
  const w = content.width * scale;
  const h = content.height * scale;
  const cx = (0.5 + t.x) * out.width;
  const cy = (0.5 + t.y) * out.height;
  // kadr pikseli → tasvir ichidagi 0…1: siljitish, teskari burish, o‘lcham, ko‘zgu
  const fx = t.flipH ? -1 : 1;
  const fy = t.flipV ? -1 : 1;
  const [a, b] = [(fx * cos) / w, (fx * sin) / w];
  const [c, d] = [(-fy * sin) / h, (fy * cos) / h];
  return {
    matrix: new Float32Array([
      a * out.width, c * out.width, 0,
      b * out.height, d * out.height, 0,
      0.5 - a * cx - b * cy, 0.5 - c * cx - d * cy, 1,
    ]),
    crop,
    box: { cx, cy, w, h, rotation: t.rotation },
  };
}

const contentOf = (source: Size, crop: View['crop']): Size => ({ width: source.width * crop[2], height: source.height * crop[3] });

/**
 * Asosiy yo‘lak: tasvir kadrga moslanadi (`cover` — to‘ldiradi, `contain` — to‘liq
 * sig‘adi), ustiga `zoom` va foydalanuvchining o‘lchami, joyi.
 */
export function fitView(out: Size, source: Size, t: Transform, fit: Fit, zoom = 1): View {
  const crop = cropOf(t);
  const content = contentOf(source, crop);
  const cos = Math.abs(Math.cos(radians(t.rotation)));
  const sin = Math.abs(Math.sin(radians(t.rotation)));
  // burilgan tasvirni o‘rab turgan to‘rtburchak
  const bound = { width: content.width * cos + content.height * sin, height: content.width * sin + content.height * cos };
  const far = Math.abs(Math.log((bound.width / bound.height) / (out.width / out.height))) > FAR;
  const contain = fit === 'contain' || (fit === 'auto' && far);
  const scale = contain
    ? Math.min(out.width / bound.width, out.height / bound.height)
    // burilganda ham burchaklar ochilib qolmaydigan eng kichik o‘lcham
    : Math.max((out.width * cos + out.height * sin) / content.width, (out.width * sin + out.height * cos) / content.height);
  return build(out, content, scale * zoom * t.scale, t, crop);
}

/** Ustki qatlam: kengligi kadr kengligining `scale` ulushi. */
export function itemView(out: Size, source: Size, t: Transform): View {
  const crop = cropOf(t);
  const content = contentOf(source, crop);
  return build(out, content, (t.scale * out.width) / content.width, t, crop);
}

/** kadr nuqtasi (0…1) tasvirning qayeriga tushadi */
export function mapPoint({ matrix: m }: View, x: number, y: number): [number, number] {
  return [m[0] * x + m[3] * y + m[6], m[1] * x + m[4] * y + m[7]];
}

/** Tasvir kadrni to‘liq qoplaydimi (aks holda orqasida fon ko‘rinadi). */
export function covers(view: View): boolean {
  const e = 2e-3;
  return [[0, 0], [1, 0], [0, 1], [1, 1]].every(([x, y]) => {
    const [u, v] = mapPoint(view, x, y);
    return u >= -e && u <= 1 + e && v >= -e && v <= 1 + e;
  });
}

/** `[x, y]` (chiqish pikselida) tasvir ustidami. */
export function hits(out: Size, view: View, x: number, y: number): boolean {
  const [u, v] = mapPoint(view, x / out.width, y / out.height);
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}
