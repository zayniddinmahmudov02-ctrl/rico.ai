/**
 * Yuz nuqtalari andozasi.
 *
 * Koordinatalar "IOD birligi"da: 1 birlik = qorachiqlar orasidagi masofa,
 * (0, 0) = ikki ko‘z o‘rtasi, y pastga qaragan.
 * "L"/"R" — ekrandagi chap va o‘ng tomon.
 */

export interface Pt {
  x: number;
  y: number;
}

export const GROUPS = [
  { id: 'browL', label: 'Chap qosh', color: '#f6c445' },
  { id: 'browR', label: 'O‘ng qosh', color: '#ff9f43' },
  { id: 'upperLid', label: 'Yuqori qovoqlar', color: '#4cd4ff' },
  { id: 'lowerLid', label: 'Pastki qovoqlar', color: '#2f8cff' },
  { id: 'pupils', label: 'Qorachiqlar', color: '#ffffff' },
  { id: 'nose', label: 'Burun', color: '#9be15d' },
  { id: 'nostrils', label: 'Burun teshiklari', color: '#3fbf7f' },
  { id: 'cheeks', label: 'Yonoqlar', color: '#ff8fb1' },
  { id: 'upperOuter', label: 'Yuqori lab (tashqi)', color: '#ff5d73' },
  { id: 'upperInner', label: 'Yuqori lab (ichki)', color: '#ff2d96' },
  { id: 'lowerInner', label: 'Pastki lab (ichki)', color: '#c86bff' },
  { id: 'lowerOuter', label: 'Pastki lab (tashqi)', color: '#8d6bff' },
  { id: 'corners', label: 'Lab burchaklari', color: '#ffffa8' },
  { id: 'jaw', label: 'Jag‘', color: '#59e3c2' },
  { id: 'chin', label: 'Iyak', color: '#22b8a0' },
  { id: 'forehead', label: 'Peshona', color: '#d6b3ff' },
  { id: 'head', label: 'Bosh konturi', color: '#a9b4c9' },
  { id: 'neck', label: 'Bo‘yin', color: '#c99a6b' },
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

export interface TemplatePoint {
  id: string;
  group: GroupId;
  x: number;
  y: number;
  /** Boshni 3D burishda ishlatiladigan chuqurlik (old tomon musbat). */
  depth: number;
  /** Bosh harakatiga qo‘shilish darajasi (0..1). */
  weight: number;
}

export const TEMPLATE: TemplatePoint[] = [];
export const IDX: Record<string, number> = {};

function add(id: string, group: GroupId, x: number, y: number, depth = 0, weight = 1) {
  IDX[id] = TEMPLATE.length;
  TEMPLATE.push({ id, group, x, y, depth, weight });
}

for (const [side, cx] of [['L', -0.5], ['R', 0.5]] as const) {
  add(`eye${side}.a`, 'upperLid', cx - 0.22, 0.012, 0);
  add(`eye${side}.u0`, 'upperLid', cx - 0.12, -0.068, 0.08);
  add(`eye${side}.u1`, 'upperLid', cx, -0.095, 0.1);
  add(`eye${side}.u2`, 'upperLid', cx + 0.12, -0.068, 0.08);
  add(`eye${side}.b`, 'upperLid', cx + 0.22, 0.012, 0);
  add(`eye${side}.l0`, 'lowerLid', cx - 0.12, 0.062, 0.06);
  add(`eye${side}.l1`, 'lowerLid', cx, 0.08, 0.07);
  add(`eye${side}.l2`, 'lowerLid', cx + 0.12, 0.062, 0.06);
  add(`pupil${side}`, 'pupils', cx, -0.005, 0.1);
  add(`iris${side}`, 'pupils', cx + 0.095, -0.005, 0.1);
}

const BROW: [number, number][] = [[-0.8, -0.26], [-0.66, -0.34], [-0.51, -0.37], [-0.36, -0.355], [-0.22, -0.31]];
BROW.forEach(([x, y], i) => add(`browL.${i}`, 'browL', x, y, 0.14));
[...BROW].reverse().forEach(([x, y], i) => add(`browR.${i}`, 'browR', -x, y, 0.14));

add('nose.bridge', 'nose', 0, 0.03, 0.2);
add('nose.mid', 'nose', 0, 0.3, 0.35);
add('nose.tip', 'nose', 0, 0.55, 0.52);
add('nose.base', 'nose', 0, 0.73, 0.36);
add('nose.wingL', 'nose', -0.23, 0.6, 0.26);
add('nose.wingR', 'nose', 0.23, 0.6, 0.26);
add('nostrilL', 'nostrils', -0.11, 0.66, 0.34);
add('nostrilR', 'nostrils', 0.11, 0.66, 0.34);

add('cheekL.0', 'cheeks', -0.72, 0.48, 0.04);
add('cheekL.1', 'cheeks', -0.68, 0.92, 0.04);
add('cheekR.0', 'cheeks', 0.72, 0.48, 0.04);
add('cheekR.1', 'cheeks', 0.68, 0.92, 0.04);

add('mouth.cornerL', 'corners', -0.44, 1.05, 0.14);
add('mouth.cornerR', 'corners', 0.44, 1.05, 0.14);

const LIP_X = [-0.29, -0.13, 0, 0.13, 0.29];
[[-0.29, 0.975], [-0.11, 0.925], [0, 0.95], [0.11, 0.925], [0.29, 0.975]].forEach(([x, y], i) =>
  add(`lipUO.${i}`, 'upperOuter', x, y, 0.28));
[1.044, 1.047, 1.048, 1.047, 1.044].forEach((y, i) => add(`lipUI.${i}`, 'upperInner', LIP_X[i], y, 0.25));
[1.052, 1.055, 1.056, 1.055, 1.052].forEach((y, i) => add(`lipLI.${i}`, 'lowerInner', LIP_X[i], y, 0.25));
[1.14, 1.19, 1.2, 1.19, 1.14].forEach((y, i) => add(`lipLO.${i}`, 'lowerOuter', LIP_X[i], y, 0.25));

const JAW: [number, number, number][] = [[-1.03, 0.36, -0.3], [-0.95, 0.76, -0.2], [-0.78, 1.15, -0.1], [-0.5, 1.47, 0.02]];
JAW.forEach(([x, y, z], i) => add(`jaw.L${i}`, 'jaw', x, y, z));
JAW.forEach(([x, y, z], i) => add(`jaw.R${i}`, 'jaw', -x, y, z));

add('chin.0', 'chin', -0.24, 1.64, 0.12);
add('chin.1', 'chin', 0, 1.69, 0.14);
add('chin.2', 'chin', 0.24, 1.64, 0.12);
add('chin.mid', 'chin', 0, 1.42, 0.2);

add('forehead.0', 'forehead', -0.55, -0.72, 0.1);
add('forehead.1', 'forehead', 0, -0.78, 0.18);
add('forehead.2', 'forehead', 0.55, -0.72, 0.1);

const HEAD: [number, number, number][] = [
  [-1.08, -0.05, -0.35], [-1.1, -0.55, -0.28], [-0.9, -1.03, -0.25], [-0.52, -1.33, -0.22], [0, -1.43, -0.18],
  [0.52, -1.33, -0.22], [0.9, -1.03, -0.25], [1.1, -0.55, -0.28], [1.08, -0.05, -0.35],
];
HEAD.forEach(([x, y, z], i) => add(`head.${i}`, 'head', x, y, z));

add('neck.0', 'neck', -0.62, 1.8, -0.3, 0.45);
add('neck.1', 'neck', -0.66, 2.2, -0.3, 0.08);
add('neck.2', 'neck', 0.62, 1.8, -0.3, 0.45);
add('neck.3', 'neck', 0.66, 2.2, -0.3, 0.08);
add('neck.4', 'neck', 0, 2.14, -0.2, 0.3);

// ---------- Konturlar (indekslar) ----------

const ids = (...names: string[]) => names.map((n) => {
  const i = IDX[n];
  if (i === undefined) throw new Error(`Noma’lum nuqta: ${n}`);
  return i;
});
const seq = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

export const EYES = (['L', 'R'] as const).map((s) => ({
  side: s,
  upper: ids(`eye${s}.a`, `eye${s}.u0`, `eye${s}.u1`, `eye${s}.u2`, `eye${s}.b`),
  lower: ids(`eye${s}.a`, `eye${s}.l0`, `eye${s}.l1`, `eye${s}.l2`, `eye${s}.b`),
  pupil: IDX[`pupil${s}`],
  iris: IDX[`iris${s}`],
}));

export const BROWS = [ids(...seq('browL.', 5)), ids(...seq('browR.', 5))];

export const MOUTH = {
  cornerL: IDX['mouth.cornerL'],
  cornerR: IDX['mouth.cornerR'],
  upperOuter: ids(...seq('lipUO.', 5)),
  upperInner: ids(...seq('lipUI.', 5)),
  lowerInner: ids(...seq('lipLI.', 5)),
  lowerOuter: ids(...seq('lipLO.', 5)),
};

export const HEAD_LOOP = ids(
  ...seq('head.', 9), ...seq('jaw.R', 4), 'chin.2', 'chin.1', 'chin.0', 'jaw.L3', 'jaw.L2', 'jaw.L1', 'jaw.L0',
);

/** Mesh tugunlari bo‘lmaydigan nuqtalar (ko‘z teshigi ichida yotadi). */
export const NON_MESH = new Set([IDX['pupilL'], IDX['pupilR'], IDX['irisL'], IDX['irisR']]);

// ---------- Yuz koordinatalar tizimi ----------

export interface FaceFrame {
  ox: number;
  oy: number;
  /** ko‘zlar chizig‘i bo‘ylab birlik vektor */
  ax: number;
  ay: number;
  /** IOD piksellarda */
  s: number;
}

export function faceFrame(eyeL: Pt, eyeR: Pt): FaceFrame {
  const dx = eyeR.x - eyeL.x;
  const dy = eyeR.y - eyeL.y;
  const s = Math.max(1, Math.hypot(dx, dy));
  return { ox: (eyeL.x + eyeR.x) / 2, oy: (eyeL.y + eyeR.y) / 2, ax: dx / s, ay: dy / s, s };
}

export const frameOf = (points: Pt[]) => faceFrame(points[IDX['pupilL']], points[IDX['pupilR']]);

export function toLocal(f: FaceFrame, p: Pt): Pt {
  const dx = p.x - f.ox;
  const dy = p.y - f.oy;
  return { x: (dx * f.ax + dy * f.ay) / f.s, y: (-dx * f.ay + dy * f.ax) / f.s };
}

export function toImage(f: FaceFrame, x: number, y: number): Pt {
  return { x: f.ox + (x * f.ax - y * f.ay) * f.s, y: f.oy + (x * f.ay + y * f.ax) * f.s };
}

// ---------- Joylashtirish ----------

export function makeTemplate(ox: number, oy: number, s: number): Pt[] {
  return TEMPLATE.map((p) => ({ x: ox + p.x * s, y: oy + p.y * s }));
}

export interface QuickAnchors {
  eyeL: Pt;
  eyeR: Pt;
  mouthL: Pt;
  mouthR: Pt;
  chin: Pt;
}

export const QUICK_STEPS: { key: keyof QuickAnchors; label: string }[] = [
  { key: 'eyeL', label: 'Chapdagi ko‘z qorachig‘i' },
  { key: 'eyeR', label: 'O‘ngdagi ko‘z qorachig‘i' },
  { key: 'mouthL', label: 'Og‘izning chap burchagi' },
  { key: 'mouthR', label: 'Og‘izning o‘ng burchagi' },
  { key: 'chin', label: 'Iyakning eng pastki nuqtasi' },
];

/** Besh bosish bo‘yicha andozani yuz nisbatlariga moslaydi. */
export function fitTemplate(a: QuickAnchors): Pt[] {
  const f = faceFrame(a.eyeL, a.eyeR);
  const ml = toLocal(f, a.mouthL);
  const mr = toLocal(f, a.mouthR);
  const chin = toLocal(f, a.chin);
  const mouthX = (ml.x + mr.x) / 2;
  const mouthY = Math.max(0.5, (ml.y + mr.y) / 2);
  const chinY = Math.max(mouthY + 0.25, chin.y);
  const widthK = Math.max(0.4, Math.hypot(mr.x - ml.x, mr.y - ml.y) / 0.88);
  const lowerK = (chinY - mouthY) / (1.69 - 1.05);
  const mapY = (y: number) => {
    if (y <= 0) return y;
    if (y <= 1.05) return (y * mouthY) / 1.05;
    return mouthY + (y - 1.05) * lowerK;
  };
  const shiftX = (y: number) => {
    if (y <= 0) return 0;
    if (y <= 1.05) return (mouthX * y) / 1.05;
    const t = Math.min(1, (y - 1.05) / 0.64);
    return mouthX + (chin.x - mouthX) * t;
  };
  const isLip = new Set<GroupId>(['upperOuter', 'upperInner', 'lowerInner', 'lowerOuter', 'corners']);
  return TEMPLATE.map((p) => {
    if (isLip.has(p.group)) {
      const tilt = ((mr.y - ml.y) / Math.max(0.1, mr.x - ml.x)) * p.x * widthK;
      return toImage(f, mouthX + p.x * widthK, mouthY + (p.y - 1.05) * Math.min(widthK, lowerK * 1.2) + tilt);
    }
    return toImage(f, p.x + shiftX(p.y), mapY(p.y));
  });
}
