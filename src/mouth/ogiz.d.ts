/** ogiz.js tiplari: import qilinganda globalThis.Ogiz paydo bo‘ladi. */

export type Gender = 'erkak' | 'ayol';

export interface OgizPoint {
  x: number;
  y: number;
}

export interface OgizSet {
  upper: HTMLImageElement;
  lower: HTMLImageElement;
  tongue: HTMLImageElement;
  meta: Record<string, number>;
}

export interface OgizOptions {
  /** ichki lab nuqtalari chapdan o‘ngga, chetkilari og‘iz burchagi; kanvas koordinatasida */
  upperLip: OgizPoint[];
  lowerLip: OgizPoint[];
  /** 0 — til pastda, 1 — tanglayga tegadi */
  tongueUp?: number;
  /** Ogiz.brightnessFrom natijasi */
  brightness?: number;
  /** 0.8..1.2 */
  teethScale?: number;
  /** −0.5..0.5, tish tojining balandligi ulushida */
  teethShift?: number;
}

export interface OgizApi {
  load(base: string, gender: Gender): Promise<OgizSet>;
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, set: OgizSet, options: OgizOptions): void;
  brightnessFrom(image: ImageData): number;
}

declare global {
  // eslint-disable-next-line no-var
  var Ogiz: OgizApi;
}
