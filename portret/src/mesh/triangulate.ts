/**
 * Nuqtalardan majburiy qirrali Delaunay to‘ri.
 *
 * Og‘iz va ko‘zlar to‘rda teshik bo‘lib qoladi (orqasida alohida qatlamlar).
 * Rasmda og‘iz yopiq bo‘lsa ichki lab nuqtalari ustma-ust tushadi, shuning
 * uchun uchburchaklash "virtual ochilgan" nusxada bajariladi: topologiya shu
 * nusxadan, koordinatalar esa haqiqiy nuqtalardan olinadi.
 */
import Delaunator from 'delaunator';
import Constrainautor from '@kninnug/constrainautor';
import {
  BROWS, EYES, HEAD_LOOP, IDX, MOUTH, NON_MESH, TEMPLATE, frameOf, toImage, toLocal,
  type FaceFrame, type Pt,
} from '../face/template';

/** Tugun = nazorat nuqtalarining chiziqli kombinatsiyasi + siljish, yoki qo‘zg‘almas. */
export interface Vertex {
  terms: [number, number][];
  du: number;
  dv: number;
  depth: number;
  weight: number;
  /** qo‘zg‘almas tugun uchun mahalliy koordinata */
  fixed?: Pt;
}

export interface Rows {
  upper: number[];
  lower: number[];
}

export interface Mesh {
  frame: FaceFrame;
  verts: Vertex[];
  /** teri uchburchaklari */
  tris: Uint32Array;
  eyes: Rows[];
  mouth: Rows;
  /** tinch holatdagi piksel koordinatalari */
  rest: Float32Array;
  warnings: string[];
}

export interface MeshOptions {
  width: number;
  height: number;
  /** himoya halqasining kattaligi */
  ring: number;
}

const SUB = 3;

export function buildMesh(points: Pt[], opt: MeshOptions): Mesh {
  const frame = frameOf(points);
  const local = points.map((p) => toLocal(frame, p));
  const warnings: string[] = [];

  const verts: Vertex[] = TEMPLATE.map((t, i) => ({
    terms: [[i, 1]], du: 0, dv: 0, depth: t.depth, weight: t.weight,
  }));

  const derived = (terms: [number, number][], du = 0, dv = 0): number => {
    let depth = 0;
    let weight = 0;
    for (const [i, w] of terms) {
      depth += TEMPLATE[i].depth * w;
      weight += TEMPLATE[i].weight * w;
    }
    verts.push({ terms, du, dv, depth, weight: Math.min(1, Math.max(0, weight)) });
    return verts.length - 1;
  };

  /** Nazorat nuqtalari qatorini Catmull-Rom bo‘yicha zichlaydi. */
  const splineRow = (ctrl: number[]): number[] => {
    const out: number[] = [ctrl[0]];
    const at = (i: number) => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
    for (let i = 0; i < ctrl.length - 1; i++) {
      for (let k = 1; k < SUB; k++) {
        const t = k / SUB;
        const t2 = t * t;
        const t3 = t2 * t;
        const map = new Map<number, number>();
        const add = (j: number, w: number) => map.set(j, (map.get(j) ?? 0) + w);
        add(at(i - 1), -0.5 * t3 + t2 - 0.5 * t);
        add(at(i), 1.5 * t3 - 2.5 * t2 + 1);
        add(at(i + 1), -1.5 * t3 + 2 * t2 + 0.5 * t);
        add(at(i + 2), 0.5 * t3 - 0.5 * t2);
        out.push(derived([...map]));
      }
      out.push(ctrl[i + 1]);
    }
    return out;
  };

  const { cornerL, cornerR } = MOUTH;
  const eyes: Rows[] = EYES.map((e) => ({ upper: splineRow(e.upper), lower: splineRow(e.lower) }));
  const mouth: Rows = {
    upper: splineRow([cornerL, ...MOUTH.upperInner, cornerR]),
    lower: splineRow([cornerL, ...MOUTH.lowerInner, cornerR]),
  };
  const outerUpper = splineRow([cornerL, ...MOUTH.upperOuter, cornerR]);
  const outerLower = splineRow([cornerL, ...MOUTH.lowerOuter, cornerR]);

  // Yordamchi tugunlar: kiprik va qosh qalinligi saqlanadi
  for (const rows of eyes) {
    for (const i of rows.upper.slice(1, -1)) derived(verts[i].terms, 0, -0.04);
  }
  for (const eye of EYES) for (const i of eye.lower.slice(1, -1)) derived([[i, 1]], 0, 0.065);
  for (const brow of BROWS) for (const i of brow) derived([[i, 1]], 0, 0.048);

  const mid = (a: string, b: string) => derived([[IDX[a], 0.5], [IDX[b], 0.5]]);
  mid('nose.base', 'lipUO.2');
  mid('nostrilL', 'lipUO.1');
  mid('nostrilR', 'lipUO.3');
  mid('lipLO.2', 'chin.mid');
  mid('lipLO.0', 'jaw.L3');
  mid('lipLO.4', 'jaw.R3');
  mid('mouth.cornerL', 'cheekL.1');
  mid('mouth.cornerR', 'cheekR.1');
  mid('nose.wingL', 'cheekL.0');
  mid('nose.wingR', 'cheekR.0');
  mid('head.0', 'eyeL.a');
  mid('head.8', 'eyeR.b');

  // Qo‘zg‘almas tugunlar: himoya halqasi, yelka, rasm chegarasi
  const { width, height } = opt;
  const minGap = 0.09 * frame.s;
  const placed: Pt[] = points.filter((_, i) => !NON_MESH.has(i));
  const addFixed = (p: Pt) => {
    const q = { x: Math.min(width, Math.max(0, p.x)), y: Math.min(height, Math.max(0, p.y)) };
    if (placed.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < minGap)) return;
    placed.push(q);
    verts.push({ terms: [], du: 0, dv: 0, depth: 0, weight: 0, fixed: toLocal(frame, q) });
  };

  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  for (const c of corners) addFixed(c);

  const cy = 0.15;
  const ringIds = [...Array.from({ length: 9 }, (_, i) => `head.${i}`), 'jaw.L0', 'jaw.L1', 'jaw.L2', 'jaw.R0', 'jaw.R1', 'jaw.R2'];
  for (const id of ringIds) {
    const p = local[IDX[id]];
    addFixed(toImage(frame, p.x * opt.ring, cy + (p.y - cy) * opt.ring));
  }
  for (const [x, y] of [[-1.05, 1.82], [1.05, 1.82], [-1.15, 2.4], [1.15, 2.4], [0, 2.55], [-0.6, 2.52], [0.6, 2.52]]) {
    addFixed(toImage(frame, x, y));
  }
  const nx = Math.max(2, Math.round(width / (0.9 * frame.s)));
  const ny = Math.max(2, Math.round(height / (0.9 * frame.s)));
  for (let i = 1; i < nx; i++) {
    addFixed({ x: (width * i) / nx, y: 0 });
    addFixed({ x: (width * i) / nx, y: height });
  }
  for (let i = 1; i < ny; i++) {
    addFixed({ x: 0, y: (height * i) / ny });
    addFixed({ x: width, y: (height * i) / ny });
  }

  // Virtual ochilgan nusxa
  const virt = local.map((p) => ({ ...p }));
  MOUTH.upperInner.forEach((ui, k) => {
    const li = MOUTH.lowerInner[k];
    const thU = Math.max(0, local[ui].y - local[MOUTH.upperOuter[k]].y);
    const thL = Math.max(0, local[MOUTH.lowerOuter[k]].y - local[li].y);
    if (local[li].y - local[ui].y < 0.3 * (thU + thL)) {
      virt[ui].y -= 0.35 * thU;
      virt[li].y += 0.35 * thL;
    }
  });
  for (const e of EYES) {
    for (let k = 1; k <= 3; k++) {
      const u = e.upper[k];
      const l = e.lower[k];
      if (local[l].y - local[u].y < 0.08) {
        virt[u].y -= 0.04;
        virt[l].y += 0.04;
      }
    }
  }

  const position = (v: Vertex, src: Pt[]): Pt => {
    if (v.fixed) return v.fixed;
    let x = v.du;
    let y = v.dv;
    for (const [i, w] of v.terms) {
      x += src[i].x * w;
      y += src[i].y * w;
    }
    return { x, y };
  };

  const used = verts.map((_, i) => i).filter((i) => !NON_MESH.has(i));
  const slot = new Int32Array(verts.length).fill(-1);
  const coords = new Float64Array(used.length * 2);
  const seen = new Set<string>();
  used.forEach((vi, k) => {
    slot[vi] = k;
    const l = position(verts[vi], virt);
    const p = toImage(frame, l.x, l.y);
    let { x, y } = p;
    let key = `${Math.round(x * 20)},${Math.round(y * 20)}`;
    for (let n = 1; seen.has(key); n++) {
      x = p.x + 0.11 * n;
      y = p.y + 0.07 * n;
      key = `${Math.round(x * 20)},${Math.round(y * 20)}`;
    }
    seen.add(key);
    coords[k * 2] = x;
    coords[k * 2 + 1] = y;
  });

  const del = new Delaunator(coords);
  const con = new Constrainautor(del);
  let failed = 0;
  const chain = (row: number[], closed = false) => {
    for (let i = 0; i < row.length - (closed ? 0 : 1); i++) {
      const a = slot[row[i]];
      const b = slot[row[(i + 1) % row.length]];
      try {
        con.constrainOne(a, b);
      } catch {
        failed++;
      }
    }
  };
  const loopOf = (r: Rows) => [...r.upper, ...r.lower.slice(1, -1).reverse()];
  const holes = [loopOf(mouth), ...eyes.map(loopOf)];
  for (const h of holes) chain(h, true);
  chain(outerUpper);
  chain(outerLower);
  chain(HEAD_LOOP, true);
  for (const b of BROWS) chain(b);
  if (failed) warnings.push(`Nuqtalar kesishib qolgan (${failed} ta qirra). Konturlarni tekshiring.`);

  const holePolys = holes.map((h) => h.map((vi) => ({ x: coords[slot[vi] * 2], y: coords[slot[vi] * 2 + 1] })));
  const tris: number[] = [];
  const t = del.triangles;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i], t[i + 1], t[i + 2]];
    const x = (coords[a * 2] + coords[b * 2] + coords[c * 2]) / 3;
    const y = (coords[a * 2 + 1] + coords[b * 2 + 1] + coords[c * 2 + 1]) / 3;
    if (holePolys.some((poly) => inPolygon(x, y, poly))) continue;
    tris.push(used[a], used[b], used[c]);
  }

  const rest = new Float32Array(verts.length * 2);
  verts.forEach((v, i) => {
    const l = position(v, local);
    const p = toImage(frame, l.x, l.y);
    rest[i * 2] = p.x;
    rest[i * 2 + 1] = p.y;
  });

  return { frame, verts, tris: Uint32Array.from(tris), eyes, mouth, rest, warnings };
}

export function inPolygon(x: number, y: number, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
