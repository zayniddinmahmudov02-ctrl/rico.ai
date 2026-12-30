/**
 * Bosh va yelka harakati — butun rasm ustidagi silliq maydon: soch va quloq bosh
 * bilan birga yuradi, bo‘yindan pastda harakat so‘nadi, yelka nafas oladi,
 * rasm chetlari joyida qoladi. Faqat matematika.
 */

export interface HeadShape {
  /** ko‘zlar o‘rtasi va ko‘zlar bo‘ylab birlik vektor, rasm pikselida */
  origin: [number, number];
  u: [number, number];
  /** ko‘zlar orasi */
  iod: number;
  /** yuz: o‘rtasi (mahalliy a), kengligi, peshona va iyak (mahalliy b) */
  center: number;
  width: number;
  top: number;
  chin: number;
  /** rasm o‘lchami */
  image: [number, number];
}

export interface HeadMove {
  /** radian: + o‘ngga, + pastga, + soat strelkasi bo‘yicha */
  yaw: number;
  pitch: number;
  roll: number;
  /** nafas −1…1 */
  breath: number;
}

/** yelka ko‘tarilishi va bosh unga ergashishi, ko‘zlar orasi ulushida */
const LIFT = 0.022;
const HEAD_LIFT = 0.6;

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * Rasmning (x, y) nuqtasi qayoqqa siljiydi. `depth` — nuqtaning yuz chetiga
 * nisbatan oldinga chiqqani (burun musbat): burilganda u ko‘proq suriladi.
 */
export function headShift(s: HeadShape, x: number, y: number, depth: number, m: HeadMove): [number, number] {
  const dx = x - s.origin[0];
  const dy = y - s.origin[1];
  const a = dx * s.u[0] + dy * s.u[1] - s.center;
  const b = dy * s.u[0] - dx * s.u[1];
  const height = s.chin - s.top;

  const side = 1 - smooth((Math.abs(a) - 0.62 * s.width) / (0.33 * s.width));
  const above = smooth((b - (s.top - 0.7 * height)) / (0.4 * height));
  const neck = 1 - smooth((b - (s.chin - 0.1 * height)) / (0.55 * height));
  const head = side * above * neck;

  // og‘ish o‘qi bo‘yin tepasida
  const rb = b - (s.chin + 0.15 * height);
  const cos = Math.cos(m.roll) - 1;
  const sin = Math.sin(m.roll);
  let la = head * (a * cos - rb * sin + Math.sin(m.yaw) * (0.9 * s.iod + depth));
  let lb = head * (a * sin + rb * cos + Math.sin(m.pitch) * (0.9 * s.iod + depth));

  // nafas: yelka ko‘tariladi va biroz kengayadi, bosh unga qisman ergashadi
  const below = smooth((b - (s.chin + 0.05 * height)) / (0.5 * height)) * (1 - smooth((Math.abs(a) - 1.4 * s.width) / (0.6 * s.width)));
  lb -= m.breath * LIFT * s.iod * (HEAD_LIFT * side * above * (1 - below) + below);
  la += m.breath * 0.012 * a * below;

  const edge = 0.3 * s.iod;
  return [
    (la * s.u[0] - lb * s.u[1]) * smooth(Math.min(x, s.image[0] - x) / edge),
    (la * s.u[1] + lb * s.u[0]) * smooth(Math.min(y, s.image[1] - y) / edge),
  ];
}
