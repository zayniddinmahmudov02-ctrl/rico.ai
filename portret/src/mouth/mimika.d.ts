/** mimika.js tiplari: import qilinganda globalThis.Mimika paydo bo‘ladi. */

export type MimikaSound = 'sil' | 'a' | 'e' | 'i' | 'o' | 'u' | 'bmp' | 'fv' | 'l' | 'tdn' | 'sz' | 'kg';

export interface MimikaSegment {
  start: number;
  end: number;
  v: MimikaSound;
}

export interface MimikaMouth {
  /** 0..1 jag‘ ochilishi */
  open: number;
  /** −1 dumaloq … +1 keng */
  wide: number;
  /** 0..1 til ko‘tarilishi */
  tongue: number;
}

export interface MimikaFace {
  /** 0 ochiq, 1 yumuq */
  blink: number;
  /** 0..1 qosh ko‘tarilishi */
  brow: number;
  /** lab burchaklari */
  smile: number;
  /** bosh burilishi, gradus */
  headX: number;
  /** bosh egilishi, gradus (urg‘udagi irg‘ash brow × 1.2 shu yerga qo‘shilgan) */
  headY: number;
  /** qorachiq siljishi */
  eyeX: number;
  /** −1..1 nafas */
  breath: number;
}

export interface MimikaApi {
  SHAPES: Record<MimikaSound, MimikaMouth>;
  mouthAt(t: number, track: MimikaSegment[], loud?: number): MimikaMouth;
  faceAt(t: number, stresses: number[], duration: number): MimikaFace;
}

declare global {
  // eslint-disable-next-line no-var
  var Mimika: MimikaApi;
}
