/**
 * Avtomatik topilgan yuz (468 nuqta + qorachiqlar) uchun deformatsiya to‘ri. Faqat matematika.
 *
 * Har bir harakat (jag‘, lab, ko‘z, qosh, yonoq, burun) birinchi kerak bo‘lganda
 * «1 birlik» siljish maydoni sifatida hisoblanadi: boshqaruvchi nuqtalarga siljish beriladi, qolganlari
 * qo‘shnilarining o‘rtachasi bo‘lib silliq ergashadi. Ko‘z va og‘iz to‘rda
 * teshik, shuning uchun yuqori va pastki lab (qovoq) bir-birini tortmaydi.
 * Kadrda maydonlar qo‘shiladi va ustiga bosh harakati (./head.ts) beriladi.
 */
import type { DetectedFace } from '../core/types';
import { headShift, type HeadShape } from './head';
import { OVAL, TESSELATION } from './topology';

const COUNT = 468;
/** yuz atrofidagi halqalar kattaligi: ifoda siljishi shu oraliqda so‘nadi */
const RINGS = [1.16, 1.42, 1.75];
export const VERTICES = COUNT + RINGS.length * OVAL.length;
/** qorachiq nuqtalari (478 nuqtali natijada): [markaz, cheti] */
const IRIS = [[468, 469], [473, 474]];
/** ko‘z yamog‘i to‘ri: ustun va qator */
const EYE_COLUMNS = 17;
const EYE_ROWS = 7;

/* Ichki lab, chapdan o‘ngga (rasmda); birinchi va oxirgisi — og‘iz burchagi. */
export const UPPER_LIP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LOWER_LIP = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];

/** lab qatorlari ichkaridan tashqariga, burchaksiz (9 ustun) */
const UPPER_ROWS = [
  UPPER_LIP.slice(1, -1),
  [183, 42, 41, 38, 12, 268, 271, 272, 407],
  [184, 74, 73, 72, 11, 302, 303, 304, 408],
  [185, 40, 39, 37, 0, 267, 269, 270, 409],
];
const LOWER_ROWS = [
  LOWER_LIP.slice(1, -1),
  [96, 89, 179, 86, 15, 316, 403, 319, 325],
  [77, 90, 180, 85, 16, 315, 404, 320, 307],
  [146, 91, 181, 84, 17, 314, 405, 321, 375],
];
/** [chap, o‘ng] burchak nuqtalari */
const CORNERS: [number, number][] = [[78, 308], [62, 292], [76, 306], [61, 291]];

export const EYES = [
  { upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], lower: [33, 7, 163, 144, 145, 153, 154, 155, 133] },
  { upper: [362, 398, 384, 385, 386, 387, 388, 466, 263], lower: [362, 382, 381, 380, 374, 373, 390, 249, 263] },
];
/** qosh qatorlari tashqi uchdan ichki uchga: [rasmdagi chap, o‘ng] */
const BROW_ROWS = [
  [[70, 63, 105, 66, 107], [46, 53, 52, 65, 55]],
  [[300, 293, 334, 296, 336], [276, 283, 282, 295, 285]],
];
const BROWS = BROW_ROWS.flat(2);
const INNER = [0, 0.15, 0.45, 0.8, 1];
const OUTER = [1, 0.85, 0.55, 0.2, 0];
/** yonoq va burun qanotlari nuqtalari */
const CHEEKS = [50, 101, 118, 117, 123, 187, 205, 36, 142, 280, 330, 347, 346, 352, 411, 425, 266, 371];
const NOSE: [number, number][] = [
  [48, 1], [278, 1], [64, 0.9], [294, 0.9], [129, 1], [358, 1], [115, 0.8], [344, 0.8], [220, 0.6], [440, 0.6], [4, 0.35],
];
const NOSE_BASE = 2;
const CHIN = 152;

/** jag‘ bilan birga tushadigan iyak va pastki jag‘ chizig‘i */
const JAW: [number, number][] = [
  [18, 0.98], [200, 0.98], [199, 0.97], [175, 0.96], [CHIN, 0.95], [148, 0.93], [377, 0.93], [176, 0.88], [400, 0.88],
  [149, 0.8], [378, 0.8], [150, 0.68], [379, 0.68], [136, 0.52], [365, 0.52], [172, 0.38], [397, 0.38],
  [58, 0.22], [288, 0.22], [132, 0.12], [361, 0.12], [93, 0.05], [323, 0.05], [234, 0], [454, 0],
];

export interface Motion {
  /** ichki lablar orasining qo‘shimcha ochilishi, og‘iz kengligi ulushida */
  gap: number;
  /** lab yopilishi 0…1 (M, B, P, pauza) */
  seal: number;
  /** yoyilish (e, i), 0…1 */
  wide: number;
  /** cho‘chchayish (o, u), 0…1 */
  round: number;
  /** tabassum, −1…1 */
  smile: number;
  /** qosh ko‘tarilishi, −1…1 */
  brow: number;
  /** har qosh alohida (urg‘u, savol, hayrat) */
  browL: number;
  browR: number;
  /** pastki lab yuqori tishga (f, v) va lablar cho‘chchayishi (sh, ch, j), 0…1 */
  tuck: number;
  pucker: number;
  /** ko‘z yumilishi 0…1 */
  blink: number;
  /** bosh burilishi, engashishi, og‘ishi — radian */
  yaw: number;
  pitch: number;
  roll: number;
  /** nafas, −1…1 */
  breath: number;
  /* emotsiyalar (src/face/emotions.ts) */
  /** bir tomonlama tabassum: + o‘ng burchak */
  smirk: number;
  /** lab qisilishi va iyak ko‘tarilishi 0…1 */
  press: number;
  pout: number;
  /** qoshning ichki va tashqi uchi −1…1, chimirilish 0…1, bir qosh baland −1…1 */
  browInner: number;
  browOuter: number;
  knit: number;
  skew: number;
  /** 0…1 */
  eyeWide: number;
  squint: number;
  wink: number;
  cheek: number;
  nose: number;
  sneer: number;
  /** nigoh tepa (−) / past (+), −1…1 */
  gazeY: number;
}

export const still = (): Motion => ({
  gap: 0, seal: 0, wide: 0, round: 0, smile: 0, brow: 0, blink: 0, yaw: 0, pitch: 0, roll: 0, breath: 0,
  smirk: 0, press: 0, pout: 0, browInner: 0, browOuter: 0, knit: 0, skew: 0, eyeWide: 0, squint: 0, wink: 0,
  cheek: 0, nose: 0, sneer: 0, gazeY: 0, browL: 0, browR: 0, tuck: 0, pucker: 0,
});

type FieldName = 'jaw' | 'upper' | 'seal' | 'wide' | 'round' | 'smile' | 'brow' | 'blinkL' | 'blinkR'
  | 'browInner' | 'browOuter' | 'knit' | 'browL' | 'browR' | 'eyeWide' | 'squint' | 'cheek' | 'nose'
  | 'smirkL' | 'smirkR' | 'press' | 'pout' | 'tuck' | 'pucker';

type Handles = Map<number, [number, number]>;

/** uchburchaklari bo‘yicha qo‘shnilar */
function neighbors(tris: ArrayLike<number>): number[][] {
  const sets = Array.from({ length: VERTICES }, () => new Set<number>());
  for (let i = 0; i < tris.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tris[i + k];
      const b = tris[i + ((k + 1) % 3)];
      sets[a].add(b);
      sets[b].add(a);
    }
  }
  return sets.map((s) => [...s]);
}

/** Boshqaruvchi nuqtalar berilgan siljishda qoladi, qolganlari silliq oraliq qiymat oladi. */
function relax(around: number[][], handles: Handles): Float32Array {
  const out = new Float32Array(VERTICES * 2);
  const free: number[] = [];
  for (let v = 0; v < VERTICES; v++) {
    const h = handles.get(v);
    if (h) out.set(h, v * 2);
    else if (around[v].length) free.push(v);
  }
  for (let pass = 0; pass < 220; pass++) {
    for (const v of free) {
      let x = 0;
      let y = 0;
      for (const n of around[v]) {
        x += out[n * 2];
        y += out[n * 2 + 1];
      }
      // ortiqcha relaksatsiya tez yaqinlashtiradi
      out[v * 2] += 1.6 * (x / around[v].length - out[v * 2]);
      out[v * 2 + 1] += 1.6 * (y / around[v].length - out[v * 2 + 1]);
    }
  }
  return out;
}

export class Warp {
  /** tinch holat, rasm pikselida */
  readonly rest = new Float32Array(VERTICES * 2);
  /** teri uchburchaklari (ko‘z va og‘iz teshik) */
  readonly tris: Uint16Array;
  /** og‘iz kengligi (tashqi burchaklar) va ko‘zlar orasi, piksel */
  readonly mouthWidth: number;
  readonly eyeDistance: number;

  /** yuzning mahalliy o‘qlari: u — ko‘zlar bo‘ylab, v — pastga */
  private readonly origin: [number, number];
  private readonly u: [number, number];
  private readonly v: [number, number];
  private readonly local = new Float32Array(VERTICES * 2);
  private readonly depth = new Float32Array(VERTICES);
  /** bosh va yelka harakati maydoni */
  private readonly shape: HeadShape;
  /** bosh burilganda nuqta yuz chetiga nisbatan qancha oldinda */
  private readonly forward = new Float32Array(VERTICES);
  private readonly around: number[][];
  private readonly fields = new Map<FieldName, Float32Array>();

  constructor(private readonly face: DetectedFace, width = Infinity, height = Infinity) {
    const x = (i: number) => face.mesh[i * 3];
    const y = (i: number) => face.mesh[i * 3 + 1];
    const eye = (e: number) => {
      const [a, b] = [EYES[e].upper[0], EYES[e].upper[8]];
      return [(x(a) + x(b)) / 2, (y(a) + y(b)) / 2];
    };
    const [left, right] = [eye(0), eye(1)];
    const iod = Math.hypot(right[0] - left[0], right[1] - left[1]) || 1;
    this.eyeDistance = iod;
    this.origin = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    this.u = [(right[0] - left[0]) / iod, (right[1] - left[1]) / iod];
    this.v = [-this.u[1], this.u[0]];
    this.mouthWidth = Math.hypot(x(291) - x(61), y(291) - y(61));

    // yuz nuqtalari va atrofidagi halqalar
    let cx = 0;
    let cy = 0;
    for (const i of OVAL) {
      cx += x(i) / OVAL.length;
      cy += y(i) / OVAL.length;
    }
    for (let i = 0; i < COUNT; i++) {
      this.rest[i * 2] = x(i);
      this.rest[i * 2 + 1] = y(i);
      this.depth[i] = face.mesh[i * 3 + 2];
    }
    const tris = [...TESSELATION];
    let inner: number[] = [...OVAL];
    RINGS.forEach((ring, r) => {
      const outer = OVAL.map((_, k) => COUNT + r * OVAL.length + k);
      OVAL.forEach((source, k) => {
        const n = outer[k];
        this.rest[n * 2] = cx + (x(source) - cx) * ring;
        this.rest[n * 2 + 1] = cy + (y(source) - cy) * ring;
        this.depth[n] = face.mesh[source * 3 + 2];
        const next = (k + 1) % OVAL.length;
        tris.push(inner[k], outer[k], outer[next], inner[k], outer[next], inner[next]);
      });
      inner = outer;
    });
    this.tris = Uint16Array.from(tris);
    for (let i = 0; i < VERTICES; i++) {
      const dx = this.rest[i * 2] - this.origin[0];
      const dy = this.rest[i * 2 + 1] - this.origin[1];
      this.local[i * 2] = dx * this.u[0] + dy * this.u[1];
      this.local[i * 2 + 1] = dx * this.v[0] + dy * this.v[1];
    }
    this.around = neighbors(tris);

    const rim = OVAL.reduce((n, i) => n + face.mesh[i * 3 + 2], 0) / OVAL.length;
    for (let i = 0; i < COUNT; i++) this.forward[i] = rim - this.depth[i];
    const [chin, top] = [this.local[CHIN * 2 + 1], this.local[10 * 2 + 1]];
    const [sideL, sideR] = [this.local[234 * 2], this.local[454 * 2]];
    this.shape = {
      origin: this.origin, u: this.u, iod, center: (sideL + sideR) / 2, width: Math.abs(sideR - sideL), top, chin,
      image: [width, height],
    };
  }

  /** Rasmning (x, y) nuqtasi bosh va nafas bilan qayoqqa siljiydi: yuz to‘ridan tashqaridagi soch, fon, yelka. */
  shift(x: number, y: number, m: Motion): [number, number] {
    return headShift(this.shape, x, y, 0, m);
  }

  private field(name: FieldName): Float32Array {
    let field = this.fields.get(name);
    if (!field) this.fields.set(name, (field = relax(this.around, this.handles(name))));
    return field;
  }

  /** Maydonning boshqaruvchi nuqtalari: qaysi nuqta qayoqqa, qaysilari joyida. */
  private handles(name: FieldName): Handles {
    const a = (i: number) => this.local[i * 2];
    const b = (i: number) => this.local[i * 2 + 1];
    const all = Array.from({ length: VERTICES }, (_, i) => i);
    const outer = all.slice(VERTICES - OVAL.length);
    const fixed = (...ids: number[][]): Handles => new Map(ids.flat().map((i) => [i, [0, 0] as [number, number]]));
    const noseLine = b(NOSE_BASE);
    const upperFace = all.filter((i) => b(i) <= noseLine);

    /* lab ustuni: −1 (chap burchak) … 1 (o‘ng burchak) */
    const center = (a(13) + a(14)) / 2;
    const half = Math.max(1, (a(308) - a(78)) / 2);
    const side = UPPER_ROWS[0].map((i, k) => Math.max(-1, Math.min(1, ((a(i) + a(LOWER_ROWS[0][k])) / 2 - center) / half)));
    const profile = side.map((s) => Math.pow(Math.max(0, 1 - s * s), 0.7));
    const lips = (
      rows: number[][], value: (column: number, row: number) => [number, number], into: Handles,
    ) => rows.forEach((row, r) => row.forEach((i, k) => into.set(i, value(k, r))));
    const corners = (into: Handles, value: (sign: number) => [number, number]) => {
      for (const [l, r] of CORNERS) {
        into.set(l, value(-1));
        into.set(r, value(1));
      }
    };

    const lids = EYES.flatMap((e) => [...e.upper, ...e.lower]);
    const below = (limit: number) => all.filter((i) => b(i) > limit * this.eyeDistance);
    const lipPoints = [...UPPER_ROWS.flat(), ...LOWER_ROWS.flat(), ...CORNERS.flat()];
    /** ko‘zning shu ustundagi ochiqligi */
    const height = (e: number, k: number) => Math.max(0, b(EYES[e].lower[k]) - b(EYES[e].upper[k]));
    const brows = (weights: number[], value: (side: number, weight: number) => [number, number], sides = [0, 1]) => {
      const into = fixed(outer, lids, below(0.18));
      BROW_ROWS.forEach((rows, side) => rows.forEach((row) => row.forEach((i, k) =>
        into.set(i, sides.includes(side) ? value(side, weights[k]) : [0, 0]))));
      return into;
    };
    /** bitta og‘iz burchagi: s = −1 chap, 1 o‘ng */
    const half_smile = (s: number) => {
      const into = fixed(upperFace, outer, [CHIN]);
      const pull = (k: number): [number, number] => {
        const w = side[k] * s > 0 ? side[k] * side[k] : 0;
        return [0.45 * s * w, -w];
      };
      lips(UPPER_ROWS, (k) => pull(k), into);
      lips(LOWER_ROWS, (k) => pull(k), into);
      corners(into, (c) => (c === s ? [0.45 * s, -1] : [0, 0]));
      return into;
    };

    switch (name) {
      // jag‘: pastki lab va iyak 1 piksel pastga
      case 'jaw': {
        const jaw = fixed(upperFace, outer);
        for (const [i, w] of JAW) jaw.set(i, [0, w]);
        lips(LOWER_ROWS, (k) => [0, profile[k]], jaw);
        lips(UPPER_ROWS, () => [0, 0], jaw);
        corners(jaw, () => [0, 0.16]);
        return jaw;
      }
      // yuqori lab 1 piksel tepaga
      case 'upper': {
        const upper = fixed(upperFace, outer, JAW.map(([i]) => i));
        lips(UPPER_ROWS, (k, r) => [0, -profile[k] * [1, 1, 0.85, 0.65][r]], upper);
        lips(LOWER_ROWS, () => [0, 0], upper);
        corners(upper, () => [0, 0]);
        return upper;
      }
      // rasmda ochiq og‘izni yopish (M, B, P va pauza)
      case 'seal': {
        const gap = UPPER_ROWS[0].map((i, k) => Math.max(0, b(LOWER_ROWS[0][k]) - b(i)));
        const seal = fixed(upperFace, outer, [234, 454, 93, 323, 132, 361]);
        lips(UPPER_ROWS, (k) => [0, gap[k] * 0.45], seal);
        lips(LOWER_ROWS, (k) => [0, -gap[k] * 0.55], seal);
        corners(seal, () => [0, 0]);
        seal.set(CHIN, [0, -(gap[4] ?? 0) * 0.2]);
        return seal;
      }
      // e, i: burchaklar 1 piksel tashqariga
      case 'wide': {
        const wide = fixed(upperFace, outer, [CHIN]);
        lips(UPPER_ROWS, (k) => [side[k], 0], wide);
        lips(LOWER_ROWS, (k) => [side[k], 0], wide);
        corners(wide, (s) => [s, -0.12]);
        return wide;
      }
      // o, u: burchaklar 1 piksel ichkariga, lablar qalinlashib oldinga chiqadi
      case 'round': {
        const round = fixed(upperFace, outer, [CHIN]);
        const puff = [0, 0.14, 0.28, 0.42];
        lips(UPPER_ROWS, (k, r) => [-side[k], -puff[r] * (0.45 + 0.55 * profile[k])], round);
        lips(LOWER_ROWS, (k, r) => [-side[k], puff[r] * (0.45 + 0.55 * profile[k])], round);
        corners(round, (s) => [-s, 0]);
        return round;
      }
      // tabassum: burchaklar 1 piksel tepaga, markazga qarab yumshab boradi
      case 'smile': {
        const smile = fixed(upperFace, outer, [CHIN]);
        lips(UPPER_ROWS, (k) => [0.4 * side[k] * Math.abs(side[k]), -side[k] * side[k]], smile);
        lips(LOWER_ROWS, (k) => [0.4 * side[k] * Math.abs(side[k]), -side[k] * side[k]], smile);
        corners(smile, (s) => [0.45 * s, -1]);
        return smile;
      }
      case 'smirkL':
        return half_smile(-1);
      case 'smirkR':
        return half_smile(1);
      // lablar qisiladi: tashqi qatorlar ichki chiziqqa yaqinlashadi
      case 'press': {
        const press = fixed(upperFace, outer, [CHIN]);
        lips(UPPER_ROWS, (k, r) => [0, [0, 0.35, 0.75, 1][r] * profile[k]], press);
        lips(LOWER_ROWS, (k, r) => [0, -[0, 0.35, 0.75, 1][r] * profile[k]], press);
        corners(press, () => [0, 0]);
        return press;
      }
      // iyak va pastki lab 1 piksel tepaga
      case 'pout': {
        const pout = fixed(upperFace, outer);
        for (const [i, w] of JAW) pout.set(i, [0, -w * 0.8]);
        lips(LOWER_ROWS, (k) => [0, -profile[k]], pout);
        lips(UPPER_ROWS, (k) => [0, -profile[k] * 0.35], pout);
        corners(pout, () => [0, 0]);
        return pout;
      }
      // qoshlar 1 piksel tepaga; qovoq va pastki yuz joyida
      case 'brow': return brows([1, 1, 1, 1, 1], () => [0, -1]);
      case 'browL': return brows([0.85, 1, 1, 1, 0.9], () => [0, -1], [0]);
      case 'browR': return brows([0.85, 1, 1, 1, 0.9], () => [0, -1], [1]);
      case 'browInner': return brows(INNER, (_, w) => [0, -w]);
      case 'browOuter': return brows(OUTER, (_, w) => [0, -w]);
      // chimirilish: ichki uchlar pastga va markazga
      case 'knit': return brows(INNER, (s, w) => [(s ? -1 : 1) * w * 0.8, w]);
      // ko‘z yumilishi: yuqori qovoq pastkisiga tushadi
      case 'blinkL':
      case 'blinkR': {
        const e = EYES[name === 'blinkL' ? 0 : 1];
        const blink = fixed(outer, BROWS, below(0.4), OVAL as number[], lids);
        e.upper.forEach((i, k) => {
          const to = e.lower[k];
          const end = k === 0 || k === e.upper.length - 1;
          blink.set(i, end ? [0, 0] : [(a(to) - a(i)) * 0.96, (b(to) - b(i)) * 0.96]);
        });
        return blink;
      }
      // yuqori qovoq ko‘z ochiqligi qadar tepaga (Motion kattaligi ulushni beradi)
      case 'eyeWide': {
        const wide = fixed(outer, BROWS, below(0.4), lids);
        EYES.forEach((eye, e) => eye.upper.forEach((i, k) => wide.set(i, [0, -height(e, k)])));
        return wide;
      }
      // pastki qovoq tepaga
      case 'squint': {
        const squint = fixed(outer, BROWS, lids, lipPoints);
        EYES.forEach((eye, e) => eye.lower.forEach((i, k) => squint.set(i, [0, -height(e, k)])));
        return squint;
      }
      case 'cheek': {
        const cheek = fixed(outer, BROWS, lids, lipPoints, [CHIN, NOSE_BASE]);
        for (const i of CHEEKS) cheek.set(i, [0, -1]);
        return cheek;
      }
      case 'nose': {
        const nose = fixed(outer, BROWS, lids, lipPoints, [CHIN]);
        for (const [i, w] of NOSE) nose.set(i, [0, -w]);
        return nose;
      }
      // f, v: pastki lab yuqori tishga ko‘tariladi, yuqori lab biroz ochiladi
      case 'tuck': {
        const tuck = fixed(upperFace, outer, [CHIN]);
        lips(LOWER_ROWS, (k, r) => [0, -profile[k] * [1, 0.9, 0.6, 0.3][r]], tuck);
        lips(UPPER_ROWS, (k) => [0, -profile[k] * 0.3], tuck);
        corners(tuck, () => [0, 0]);
        return tuck;
      }
      // sh, ch, j: burchaklar ichkariga, lablar karnaysimon oldinga chiqadi
      case 'pucker': {
        const pucker = fixed(upperFace, outer, [CHIN]);
        const puff = [0.05, 0.35, 0.65, 0.9];
        lips(UPPER_ROWS, (k, r) => [-0.65 * side[k], -puff[r] * (0.5 + 0.5 * profile[k])], pucker);
        lips(LOWER_ROWS, (k, r) => [-0.65 * side[k], puff[r] * (0.5 + 0.5 * profile[k])], pucker);
        corners(pucker, (s) => [-0.75 * s, 0]);
        return pucker;
      }
    }
  }

  private image(a: number, b: number, out: Float32Array, at: number) {
    out[at] = this.origin[0] + a * this.u[0] + b * this.v[0];
    out[at + 1] = this.origin[1] + a * this.u[1] + b * this.v[1];
  }

  /** Harakatlangan tugunlar, rasm pikselida. */
  apply(m: Motion, out = new Float32Array(VERTICES * 2)) {
    const mw = this.mouthWidth;
    const iod = this.eyeDistance;
    const gap = Math.max(0, Math.min(0.36, m.gap)) * mw;
    const blinkL = Math.max(0, Math.min(1, Math.max(m.blink, m.wink)));
    const blinkR = Math.max(0, Math.min(1, m.blink));
    // har maydonning piksel kattaligi (kattaligi nol bo‘lsa, maydon hisoblanmaydi)
    const wanted: [FieldName, number][] = [
      ['jaw', gap * 0.87], ['upper', gap * 0.13 + m.sneer * 0.075 * mw], ['seal', m.seal],
      ['wide', m.wide * 0.085 * mw], ['round', m.round * 0.15 * mw], ['smile', m.smile * 0.04 * mw],
      ['smirkR', Math.max(0, m.smirk) * 0.11 * mw], ['smirkL', Math.max(0, -m.smirk) * 0.11 * mw],
      ['press', m.press * 0.05 * mw], ['pout', m.pout * 0.08 * mw],
      ['brow', m.brow * 0.11 * iod], ['browInner', m.browInner * 0.13 * iod], ['browOuter', m.browOuter * 0.12 * iod],
      ['knit', m.knit * 0.085 * iod],
      ['browL', ((m.skew > 0 ? m.skew : m.skew * 0.35) * 0.11 + m.browL * 0.12) * iod],
      ['browR', ((m.skew < 0 ? -m.skew : -m.skew * 0.35) * 0.11 + m.browR * 0.12) * iod],
      ['tuck', m.tuck * 0.05 * mw], ['pucker', m.pucker * 0.085 * mw],
      // yumilgan ko‘zda pastki qovoq ko‘tarilmaydi: qovoqlar kesishib qolmasin
      ['eyeWide', m.eyeWide * 0.32 * (1 - blinkR)], ['squint', m.squint * 0.34 * (1 - blinkR)],
      ['blinkL', blinkL], ['blinkR', blinkR],
      ['cheek', m.cheek * 0.055 * iod], ['nose', m.nose * 0.05 * iod],
    ];
    const parts = wanted.filter(([, k]) => Math.abs(k) > 1e-4).map(([name, k]): [Float32Array, number] => [this.field(name), k]);
    for (let i = 0; i < VERTICES; i++) {
      let a = this.local[i * 2];
      let b = this.local[i * 2 + 1];
      for (const [field, k] of parts) {
        a += field[i * 2] * k;
        b += field[i * 2 + 1] * k;
      }
      this.image(a, b, out, i * 2);
      const [hx, hy] = headShift(this.shape, this.rest[i * 2], this.rest[i * 2 + 1], this.forward[i], m);
      out[i * 2] += hx;
      out[i * 2 + 1] += hy;
    }
    return out;
  }

  /**
   * Ko‘z soqqasi yamog‘i: qovoqlar ortida turadi va bosh bilan yuradi. Nigoh
   * o‘zgarganda faqat qorachiq atrofi suriladi, ko‘z oqi cho‘zilib ergashadi.
   * Bosh burilsa soqqa qovoqlar bilan bir xil siljiydi — ko‘z ichida yonga sirg‘almaydi.
   */
  eyePatch(e: number, m: Motion): { rest: Float32Array; now: Float32Array; tris: Uint16Array } {
    const { upper, lower } = EYES[e];
    const ids = [...upper, ...lower];
    let ca = 0;
    let cb = 0;
    for (const i of ids) {
      ca += this.local[i * 2] / ids.length;
      cb += this.local[i * 2 + 1] / ids.length;
    }
    const iod = this.eyeDistance;
    const [center, edge] = IRIS[e];
    const mesh = this.face.mesh;
    const found = mesh.length >= (edge + 1) * 3;
    const iris = found ? [mesh[center * 3], mesh[center * 3 + 1]] : [0, 0];
    if (!found) {
      const at = new Float32Array(2);
      this.image(ca, cb, at, 0);
      iris[0] = at[0];
      iris[1] = at[1];
    }
    const radius = found ? Math.hypot(mesh[edge * 3] - iris[0], mesh[edge * 3 + 1] - iris[1]) : 0.093 * iod;
    // kattalashgan ko‘zda soqqa biroz cho‘ziladi, aks holda ochilgan joyda qovoq terisi ko‘rinadi
    const stretch = 1 + 0.24 * m.eyeWide;
    // faqat tepaga-pastga (yuzning v o‘qi bo‘ylab): yonga qarash yo‘q
    const gaze = m.gazeY * 0.035 * iod;
    const gx = gaze * this.v[0];
    const gy = gaze * this.v[1];
    const depth = ids.reduce((sum, i) => sum + this.forward[i], 0) / ids.length;

    const rest = new Float32Array(EYE_COLUMNS * EYE_ROWS * 2);
    const now = new Float32Array(rest.length);
    const tris = new Uint16Array((EYE_COLUMNS - 1) * (EYE_ROWS - 1) * 6);
    /** qovoq chizig‘idagi oraliq nuqta, kattalashtirilgan */
    const along = (row: number[], column: number): [number, number] => {
      const at = (column / (EYE_COLUMNS - 1)) * (row.length - 1);
      const i = Math.min(row.length - 2, Math.floor(at));
      const k = at - i;
      const a = this.local[row[i] * 2] * (1 - k) + this.local[row[i + 1] * 2] * k;
      const b = this.local[row[i] * 2 + 1] * (1 - k) + this.local[row[i + 1] * 2 + 1] * k;
      return [ca + (a - ca) * 1.2, cb + (b - cb) * 1.5];
    };
    const p = new Float32Array(2);
    let t = 0;
    for (let c = 0; c < EYE_COLUMNS; c++) {
      const top = along(upper, c);
      const bottom = along(lower, c);
      for (let r = 0; r < EYE_ROWS; r++) {
        const k = r / (EYE_ROWS - 1);
        const a = top[0] + (bottom[0] - top[0]) * k;
        const b = top[1] + (bottom[1] - top[1]) * k;
        const n = c * EYE_ROWS + r;
        this.image(a, cb + (b - cb) / stretch, rest, n * 2);
        this.image(a, b, p, 0);
        const d = Math.hypot(rest[n * 2] - iris[0], rest[n * 2 + 1] - iris[1]) / (radius || 1);
        const x = Math.max(0, Math.min(1, (d - 1.1) / 1.1));
        const follow = 1 - x * x * (3 - 2 * x);
        const [hx, hy] = headShift(this.shape, p[0], p[1], depth, m);
        now[n * 2] = p[0] + hx + gx * follow;
        now[n * 2 + 1] = p[1] + hy + gy * follow;
        if (c < EYE_COLUMNS - 1 && r < EYE_ROWS - 1) {
          tris.set([n, n + 1, n + EYE_ROWS, n + EYE_ROWS, n + 1, n + EYE_ROWS + 1], t);
          t += 6;
        }
      }
    }
    return { rest, now, tris };
  }

  /** Ichki lablar orasining tinch holatga nisbatan ochilishi, og‘iz kengligi ulushida. */
  opening(positions: Float32Array): number {
    let most = 0;
    for (let k = 1; k < UPPER_LIP.length - 1; k++) {
      const u = UPPER_LIP[k] * 2;
      const l = LOWER_LIP[k] * 2;
      const now = Math.hypot(positions[l] - positions[u], positions[l + 1] - positions[u + 1]);
      const was = Math.hypot(this.rest[l] - this.rest[u], this.rest[l + 1] - this.rest[u + 1]);
      most = Math.max(most, now - was);
    }
    return most / (this.mouthWidth || 1);
  }
}
