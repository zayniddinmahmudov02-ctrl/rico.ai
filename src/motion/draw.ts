/** Motion grafika va subtitrlar uchun umumiy chizish yordamchilari. */

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const clamp = (v: number) => Math.max(0, Math.min(1, v));
export const easeOut = (u: number) => 1 - (1 - clamp(u)) ** 3;
/** maqsaddan biroz oshib qaytadi */
export const backOut = (u: number) => {
  const x = clamp(u) - 1;
  return 1 + 2.70158 * x ** 3 + 1.70158 * x ** 2;
};

/** n uchun doim bir xil «tasodifiy» son, 0…1 */
export const rand = (n: number) => {
  const v = Math.sin(Math.floor(n) * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Nurlanish (soya). Soya kanvas masshtabiga bo‘ysunmaydi — qo‘lda moslanadi. */
export function glow(ctx: Ctx, color: string, blur: number) {
  const m = ctx.getTransform();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * Math.hypot(m.a, m.b);
}
