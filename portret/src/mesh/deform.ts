/**
 * To‘r deformatsiyasi: mimika + og‘iz shakli + bosh harakati → tugun
 * koordinatalari. Barcha siljishlar yuzning mahalliy tizimida (IOD birligi).
 */
import type { Pose } from '../anim/pose';
import type { MouthShape } from '../speech/visemes';
import { BROWS, EYES, IDX, MOUTH, TEMPLATE, toImage, toLocal, type Pt } from '../face/template';
import type { Mesh } from './triangulate';

/** 2×3 affin: [a b c; d e f] */
export type Affine = [number, number, number, number, number, number];

export interface EyeState {
  /** hozirgi pikseldan tinch holat pikseliga */
  inverse: Affine;
  /** qorachiq siljishi, tinch holat piksellarida */
  gaze: Pt;
  /** 0 — asl piksellar, 1 — tozalangan ko‘z oqi + alohida qorachiq */
  clean: number;
}

export interface MouthState {
  upperAnchor: Pt;
  lowerAnchor: Pt;
  axisX: Pt;
  width: number;
}

export interface Deformed {
  positions: Float32Array;
  eyes: EyeState[];
  mouth: MouthState;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const PIVOT_Y = 1.15;
const PIVOT_Z = -0.55;
const DEG = Math.PI / 180;

export interface DeformExtra {
  /** pose.smile ichidagi avtomatik tabassum: lab burchaklarini ko‘taradi, lablarni ochmaydi */
  autoSmile?: number;
  /** −1..1 nafas: bo‘yin asosi (yelka chizig‘i) ko‘tariladi */
  breath?: number;
}

export function deform(
  mesh: Mesh, points: Pt[], pose: Pose, mouth: MouthShape, blink: number, opts: DeformExtra = {},
): Deformed {
  const frame = mesh.frame;
  const L = points.map((p) => toLocal(frame, p));
  const D = L.map((p) => ({ ...p }));
  const move = (i: number, dx: number, dy: number) => {
    D[i].x += dx;
    D[i].y += dy;
  };
  const id = (name: string) => IDX[name];
  const smile = pose.smile;
  const smilePos = Math.max(0, smile);

  // ---------- Qoshlar va peshona ----------
  BROWS.forEach((brow, side) => {
    const raise = side === 0 ? pose.browL : pose.browR;
    const up = raise >= 0 ? raise * 0.13 : raise * 0.065;
    brow.forEach((i, k) => {
      const inner = side === 0 ? k / 4 : 1 - k / 4;
      const toCenter = side === 0 ? 1 : -1;
      move(
        i,
        toCenter * pose.browFurrow * 0.06 * inner,
        -up * (0.8 + 0.2 * Math.sin(Math.PI * (0.2 + 0.6 * inner)))
          - pose.browInner * 0.09 * inner * inner
          + pose.browFurrow * 0.048 * inner * inner,
      );
    });
  });
  const brows = Math.max(0, (pose.browL + pose.browR) / 2);
  const forehead = clamp(pose.forehead + brows * 0.4);
  for (let k = 0; k < 3; k++) move(id(`forehead.${k}`), 0, -0.055 * forehead);
  for (let k = 2; k <= 6; k++) move(id(`head.${k}`), 0, -0.012 * forehead);

  // ---------- Ko‘zlar ----------
  const squint = clamp(pose.lowerLid + pose.cheekRaise * 0.35 + smilePos * 0.2);
  EYES.forEach((eye, side) => {
    const e = side === 0 ? pose.eyeL : pose.eyeR;
    const closed = 1 - (1 - clamp(-e)) * (1 - clamp(blink));
    const widen = clamp(e) * (1 - closed);
    for (let k = 1; k <= 3; k++) {
      const u = eye.upper[k];
      const l = eye.lower[k];
      const middle = k === 2 ? 1 : 0.8;
      const gap = Math.max(0, L[l].y - L[u].y);
      const lowerY = L[l].y - gap * middle * (0.34 * squint + 0.14 * closed);
      let upperY = L[u].y - widen * 0.045 * middle + pose.gazeY * 0.012;
      upperY = lerp(upperY, lowerY, closed);
      D[u].y = Math.min(upperY, lowerY);
      D[l].y = lowerY;
    }
  });

  // ---------- Burun ----------
  const wr = pose.noseWrinkle;
  const flare = pose.nostrilFlare;
  move(id('nose.mid'), 0, -0.022 * wr);
  move(id('nose.tip'), 0, -0.028 * wr);
  move(id('nose.base'), 0, -0.022 * wr);
  move(id('nose.wingL'), -0.04 * flare - 0.014 * smilePos, -0.05 * wr - 0.008 * flare);
  move(id('nose.wingR'), 0.04 * flare + 0.014 * smilePos, -0.05 * wr - 0.008 * flare);
  move(id('nostrilL'), -0.024 * flare - 0.008 * smilePos, -0.042 * wr);
  move(id('nostrilR'), 0.024 * flare + 0.008 * smilePos, -0.042 * wr);

  // ---------- Yonoqlar ----------
  const raise = pose.cheekRaise;
  const puff = pose.cheekPuff;
  for (const [s, dir] of [['L', -1], ['R', 1]] as const) {
    move(id(`cheek${s}.0`), dir * (0.018 * raise + 0.022 * smilePos + 0.055 * puff), -0.07 * raise - 0.03 * smilePos);
    move(id(`cheek${s}.1`), dir * (0.018 * raise + 0.028 * smilePos + 0.085 * puff), -0.06 * raise - 0.05 * smilePos);
    move(id(`jaw.${s}1`), dir * 0.04 * puff, 0);
    move(id(`jaw.${s}2`), dir * 0.035 * puff, 0);
  }

  // ---------- Og‘iz ----------
  const cx = (L[MOUTH.cornerL].x + L[MOUTH.cornerR].x) / 2;
  const half = Math.max(0.1, (L[MOUTH.cornerR].x - L[MOUTH.cornerL].x) / 2);
  const open = Math.max(0, mouth.open + pose.jawOpen);
  // cheklangan: kattaroq ochilish iyak bilan bo‘yin orasidagi terini cho‘zib buzadi
  const extra = Math.min(1.15, open) * 0.25;
  const pressed = clamp(pose.lipPress) * clamp(1 - open * 3);
  const closure = 1 - (1 - clamp(mouth.close)) * (1 - pressed);
  const round = clamp(mouth.round + pose.pucker);
  const upperUp = mouth.upper + pose.upperLip;
  const lowerDown = pose.lowerLip;
  // tabassumda lablar biroz ochiladi — faqat qo‘lda berilgan qismi bilan
  const smileOpen = Math.max(0, smilePos - (opts.autoSmile ?? 0)) * 0.022;
  const thickness = 1 + round * 0.22 - clamp(pose.lipPress) * 0.3 - smilePos * 0.1 - clamp(mouth.close) * 0.06;

  MOUTH.upperInner.forEach((ui, k) => {
    const li = MOUTH.lowerInner[k];
    const uo = MOUTH.upperOuter[k];
    const lo = MOUTH.lowerOuter[k];
    const u = clamp((L[ui].x - cx) / half, -1, 1);
    // O, U da og‘iz teshigi dumaloqroq: chetlar ham ko‘proq ochiladi
    const P = Math.pow(1 - u * u, 0.75 - 0.3 * round);
    let nu = L[ui].y - (extra * 0.12 + upperUp * 0.045 + smileOpen * 0.35) * P;
    let nl = L[li].y + (extra * 0.88 + lowerDown * 0.06 + smileOpen * 0.65) * P;
    // F, V: pastki lab ko‘tarilib yuqori tishlarga tegadi
    nl = lerp(nl, L[li].y - 0.003 * P, clamp(mouth.tuck));
    if (nl < nu) nu = nl = nu * 0.45 + nl * 0.55;
    // To‘liq yopilish: ikkala lab bitta chiziqda uchrashadi
    const seam = L[ui].y * 0.45 + L[li].y * 0.55;
    nu = lerp(nu, seam, closure);
    nl = lerp(nl, seam, closure);
    const thU = L[ui].y - L[uo].y;
    const thL = L[lo].y - L[li].y;
    D[ui].y = nu;
    D[li].y = nl;
    D[uo].y = nu - thU * thickness;
    D[lo].y = nl + thL * (thickness - mouth.tuck * 0.28 * P);
  });

  const widthDelta = mouth.wide * 0.055 + pose.mouthWidth * 0.07 + smilePos * 0.045 - round * 0.11 - extra * 0.055;
  const lipIds = [MOUTH.cornerL, MOUTH.cornerR, ...MOUTH.upperOuter, ...MOUTH.upperInner, ...MOUTH.lowerInner, ...MOUTH.lowerOuter];
  for (const i of lipIds) {
    const u = clamp((L[i].x - cx) / half, -1.1, 1.1);
    move(i, u * widthDelta, -smile * 0.085 * u * u + extra * 0.2 * u * u);
  }

  // yonoqlar lab burchaklariga biroz ergashadi — chetda teri burishib qolmaydi
  for (const [s, dir] of [['L', -1], ['R', 1]] as const) {
    move(id(`cheek${s}.1`), dir * widthDelta * 0.22, 0);
    move(id(`cheek${s}.0`), dir * widthDelta * 0.08, 0);
  }

  // ---------- Jag‘ va iyak ----------
  const midLI = MOUTH.lowerInner[2];
  const jaw = Math.max(0, D[midLI].y - L[midLI].y);
  const jawWeights: [string, number][] = [
    ['chin.mid', 0.93], ['chin.0', 0.82], ['chin.1', 0.84], ['chin.2', 0.82],
    ['jaw.L3', 0.6], ['jaw.R3', 0.6], ['jaw.L2', 0.34], ['jaw.R2', 0.34], ['jaw.L1', 0.13], ['jaw.R1', 0.13],
    ['cheekL.1', 0.17], ['cheekR.1', 0.17], ['cheekL.0', 0.035], ['cheekR.0', 0.035],
    ['neck.0', 0.08], ['neck.2', 0.08],
  ];
  for (const [name, w] of jawWeights) move(id(name), 0, jaw * w);
  move(id('chin.mid'), 0, -0.05 * pose.chinRaise);
  move(id('chin.0'), 0, -0.02 * pose.chinRaise);
  move(id('chin.1'), 0, -0.022 * pose.chinRaise);
  move(id('chin.2'), 0, -0.02 * pose.chinRaise);

  // ---------- Nafas: bo‘yin asosi ----------
  // yelka qo‘zg‘almas (fon cho‘zilmasin), shuning uchun faqat bo‘yinning pastki nuqtalari
  const breath = opts.breath ?? 0;
  for (const name of ['neck.1', 'neck.3', 'neck.4']) move(id(name), 0, -0.008 * breath);

  // ---------- Tugunlar va bosh harakati ----------
  const pitch = clamp(pose.headNod, -1.3, 1.3) * 7 * DEG;
  const yaw = clamp(pose.headTurn, -1.3, 1.3) * 8 * DEG;
  const roll = clamp(pose.headTilt, -1.3, 1.3) * 5 * DEG;
  const shift = clamp(pose.headShift, -1.5, 1.5) * -0.035;
  const [cp, sp, cyw, syw, cr, sr] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw), Math.cos(roll), Math.sin(roll)];

  /** Bosh harakati: (x, y) tinch nuqta atrofida hisoblangan siljish qo‘shiladi. */
  const head = (p: Pt, rest: Pt, depth: number, weight: number): Pt => {
    if (weight === 0) return p;
    const px = rest.x;
    const py = rest.y - PIVOT_Y;
    const pz = depth - PIVOT_Z;
    const y1 = py * cp + pz * sp;
    const z1 = -py * sp + pz * cp;
    const x2 = px * cyw + z1 * syw;
    const x3 = x2 * cr - y1 * sr;
    const y3 = x2 * sr + y1 * cr;
    return { x: p.x + (x3 - px) * weight, y: p.y + (y3 - py + shift) * weight };
  };

  const positions = new Float32Array(mesh.verts.length * 2);
  mesh.verts.forEach((v, n) => {
    let p: Pt;
    if (v.fixed) p = v.fixed;
    else {
      let x = v.du;
      let y = v.dv;
      let rx = v.du;
      let ry = v.dv;
      for (const [i, w] of v.terms) {
        x += D[i].x * w;
        y += D[i].y * w;
        rx += L[i].x * w;
        ry += L[i].y * w;
      }
      p = head({ x, y }, { x: rx, y: ry }, v.depth, v.weight);
    }
    const q = toImage(frame, p.x, p.y);
    positions[n * 2] = q.x;
    positions[n * 2 + 1] = q.y;
  });

  // ---------- Qatlamlar uchun ma’lumot ----------
  const headImage = (local: Pt, depth: number, offset: Pt = local) => {
    const q = head(offset, local, depth, 1);
    return toImage(frame, q.x, q.y);
  };

  const eyes: EyeState[] = EYES.map((eye, side) => {
    const a = L[eye.upper[0]];
    const b = L[eye.upper[4]];
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const depth = TEMPLATE[eye.pupil].depth;
    const src = [c, { x: c.x + 1, y: c.y }, { x: c.x, y: c.y + 1 }];
    const rest = src.map((p) => toImage(frame, p.x, p.y));
    const now = src.map((p) => headImage(p, depth));
    // qorachiq faqat tepaga-pastga siljiydi: yonga qarash yo‘q
    const g = toImage(frame, 0, pose.gazeY * 0.042);
    const widen = clamp(side === 0 ? pose.eyeL : pose.eyeR);
    const clean = clamp(Math.max(widen * 6, Math.abs(pose.gazeY) * 10));
    return { inverse: affineFrom(now, rest), gaze: { x: g.x - frame.ox, y: g.y - frame.oy }, clean };
  });

  const seamY = L[MOUTH.upperInner[2]].y * 0.45 + L[midLI].y * 0.55;
  const center = { x: cx, y: seamY };
  const upperAnchor = headImage(center, 0.25);
  const lowerAnchor = headImage(center, 0.25, { x: cx, y: seamY + jaw });
  const right = headImage({ x: cx + 1, y: seamY }, 0.25);
  const len = Math.hypot(right.x - upperAnchor.x, right.y - upperAnchor.y) || 1;

  return {
    positions,
    eyes,
    mouth: {
      upperAnchor,
      lowerAnchor,
      axisX: { x: (right.x - upperAnchor.x) / len, y: (right.y - upperAnchor.y) / len },
      width: 2 * (half + widthDelta) * frame.s,
    },
  };
}

/** Uchta nuqta juftligidan affin almashtirish (src → dst). */
export function affineFrom(src: Pt[], dst: Pt[]): Affine {
  const [s0, s1, s2] = src;
  const [d0, d1, d2] = dst;
  const ax = s1.x - s0.x;
  const ay = s1.y - s0.y;
  const bx = s2.x - s0.x;
  const by = s2.y - s0.y;
  const det = ax * by - bx * ay || 1e-9;
  const solve = (v0: number, v1: number, v2: number): [number, number, number] => {
    const u = v1 - v0;
    const w = v2 - v0;
    const a = (u * by - w * ay) / det;
    const b = (w * ax - u * bx) / det;
    return [a, b, v0 - a * s0.x - b * s0.y];
  };
  return [...solve(d0.x, d1.x, d2.x), ...solve(d0.y, d1.y, d2.y)];
}
