/**
 * t vaqtidagi kamera holati va shader effektlari. Toza funksiya: ko‘rish va
 * eksport bir xil kadr beradi.
 */
import type { Beat, MotionFrame } from './plan';

export interface Fx {
  zoom: number;
  /** siljish, kadr ulushida */
  x: number;
  y: number;
  /** burilish, radian */
  angle: number;
  /** qizil/ko‘k kanallar ajralishi, kadr kengligi ulushida */
  rgb: number;
  /** yotiq bo‘laklarning sakrashi, 0…1 */
  slice: number;
  /** yotiq harakat xiraligi, kadr kengligi ulushida */
  blur: number;
  /** ustidan quyiladigan rang: r, g, b, kuchi (0…1) */
  flash: [number, number, number, number];
  grain: number;
  scan: number;
  vignette: number;
  /** tasodifiy effektlar uchun: kadr raqami */
  seed: number;
  /** «Effekt» bo‘limi (render/effects.ts): xiralik radiusi, piksel kataklari, ko‘zgu, markazdan cho‘zilish */
  gauss?: number;
  pixel?: number;
  mirror?: number;
  radial?: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out = (u: number) => 1 - (1 - clamp(u)) ** 3;
/** 1 dan boshlab `length` soniyada 0 ga tushadi */
const fade = (age: number, length: number) => clamp(1 - age / length);

const rgbOf = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

/** `calm` — gapiruvchi video: sekin yaqinlashish va urg‘udagi zoom o‘chiriladi (zoom bitta, sahnada). */
export function cameraAt({ style, beats, total }: MotionFrame, t: number, calm = false): Fx {
  const { camera, look } = style;
  const fx: Fx = {
    zoom: 1, x: 0, y: 0, angle: 0, rgb: look.rgb, slice: 0, blur: 0, flash: [0, 0, 0, 0],
    grain: look.grain, scan: look.scan, vignette: look.vignette, seed: Math.round(t * 30) % 997,
  };

  let cut: Beat | undefined;
  let accent: Beat | undefined;
  let next: Beat | undefined;
  /** shu klipdagi nechanchi urg‘u */
  let count = 0;
  let cuts = 0;
  for (const b of beats) {
    const major = b.kind === 'cut' || b.kind === 'intro';
    if (b.t <= t) {
      if (major) {
        cut = b;
        count = 0;
        cuts++;
      } else {
        accent = b;
        count++;
      }
    } else if (major) {
      next = b;
      break;
    }
  }
  if (!cut) return fx;
  const since = t - cut.t;

  // sekin harakat: kliplar navbat bilan yaqinlashadi va uzoqlashadi
  const u = clamp(since / Math.max(1, (next?.t ?? total) - cut.t));
  if (!calm) fx.zoom = 1 + camera.drift * (cuts % 2 ? u : 1 - u);

  // urg‘uda keskin yaqinlashadi, keyingisida qaytadi
  if (count && accent && !calm) {
    const age = t - accent.t;
    const e = out(age / 0.2);
    fx.zoom *= count % 2 ? 1 + (camera.punch - 1) * e : camera.punch - (camera.punch - 1) * e;
  }

  const hit = count && accent ? t - accent.t : since;
  if (camera.shake && hit < 0.35) {
    const power = camera.shake * fade(hit, 0.35);
    fx.x += power * Math.sin(hit * 83);
    fx.y += power * Math.cos(hit * 67);
  }

  /** keyingi kesishgacha qolgan vaqt */
  const until = next ? next.t - t : Infinity;
  const white = (strength: number) => (fx.flash = [1, 1, 1, clamp(strength)]);
  switch (camera.cut) {
    case 'zoom': {
      const k = 1 - out(since / 0.45);
      fx.zoom *= 1 + 0.35 * k;
      fx.rgb += 0.014 * k;
      if (until < 0.18) fx.zoom *= 1 + 0.25 * (1 - until / 0.18);
      break;
    }
    case 'bounce': {
      const k = Math.exp(-6 * since) * Math.cos(15 * since);
      fx.zoom *= 1 + 0.18 * Math.abs(k);
      fx.angle += 0.05 * Math.exp(-6 * since) * Math.sin(15 * since);
      break;
    }
    case 'glitch': {
      const k = Math.max(fade(since, 0.35), until < 0.12 ? 0.7 : 0);
      fx.slice = k;
      fx.rgb += 0.022 * k;
      break;
    }
    case 'spin': {
      const k = 1 - out(since / 0.45);
      fx.angle += 0.22 * k;
      fx.zoom *= 1 + 0.32 * k;
      if (until < 0.16) {
        const p = 1 - until / 0.16;
        fx.angle -= 0.16 * p;
        fx.zoom *= 1 + 0.22 * p;
      }
      break;
    }
    case 'fade': {
      const k = Math.max(fade(since, 0.55), until < 0.35 ? 1 - until / 0.35 : 0);
      fx.flash = [0, 0, 0, k];
      break;
    }
    case 'whip': {
      const k = 1 - out(since / 0.28);
      fx.x += 0.4 * k;
      fx.blur = 0.09 * k;
      if (until < 0.14) {
        const p = 1 - until / 0.14;
        fx.x -= 0.4 * p * p;
        fx.blur = 0.09 * p;
      }
      white(0.45 * fade(since, 0.14));
      break;
    }
    case 'soft':
      white(0.4 * Math.max(fade(since, 0.35), until < 0.2 ? 1 - until / 0.2 : 0));
      break;
    case 'tape': {
      const k = 1 - out(since / 0.4);
      fx.y += 0.14 * k;
      fx.slice = 0.6 * fade(since, 0.4);
      fx.grain += 0.25 * fade(since, 0.4);
      break;
    }
    case 'punch': {
      fx.zoom *= 1 + 0.42 * (1 - out(since / 0.24));
      if (since < 0.3) fx.x += 0.02 * fade(since, 0.3) * Math.sin(since * 95);
      white(0.6 * fade(since, 0.12));
      break;
    }
    case 'twirl': {
      const k = 1 - out(since / 0.55);
      fx.angle -= 0.14 * k;
      fx.zoom *= 1 + 0.24 * k;
      fx.flash = [...rgbOf(cuts % 2 ? style.accent : style.second), 0.4 * fade(since, 0.3)];
      break;
    }
  }
  // birinchi kadr ijtimoiy tarmoqda muqova bo‘ladi: qora yoki oppoq bo‘lib qolmasin
  if (cut.kind === 'intro') fx.flash[3] *= 0.6;
  return fx;
}
