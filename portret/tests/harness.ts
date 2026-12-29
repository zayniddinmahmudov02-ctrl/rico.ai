/**
 * Brauzerdagi sinov sahifasi: chizilgan yuzni turli holatlarda chizadi va
 * o‘lchovlarni (ag‘darilgan uchburchaklar, lab oralig‘i, fon o‘zgarishi)
 * qaytaradi. e2e.mjs tomonidan ishlatiladi.
 */
import { drawTestFace, testPoints, TEST_H, TEST_W } from '../src/face/testFace';
import { HEAD_LOOP, frameOf, toImage, toLocal } from '../src/face/template';
import { buildMesh, inPolygon } from '../src/mesh/triangulate';
import { deform } from '../src/mesh/deform';
import { prepareEyes } from '../src/gl/layers';
import { Renderer } from '../src/gl/renderer';
import { makePose, PRESETS, type Pose } from '../src/anim/pose';
import { restShape, VISEMES, type MouthShape, type Viseme } from '../src/speech/visemes';

const source = document.createElement('canvas');
drawTestFace(source);
const points = testPoints();
const mesh = buildMesh(points, { width: TEST_W, height: TEST_H, ring: 1.22 });
const gl = document.createElement('canvas');
gl.width = TEST_W;
gl.height = TEST_H;
const renderer = new Renderer(gl, true);
renderer.setImage(source);
renderer.setMesh(mesh, prepareEyes(source, points));

export interface Spec {
  label: string;
  preset?: string;
  pose?: Partial<Pose>;
  viseme?: Viseme;
  blink?: number;
  wire?: boolean;
}

function render(spec: Spec) {
  const preset = PRESETS.find((p) => p.id === spec.preset);
  const pose = makePose({ ...(preset?.values ?? {}), ...(spec.pose ?? {}) });
  const mouth: MouthShape = spec.viseme ? { ...VISEMES[spec.viseme].shape } : restShape();
  const frame = deform(mesh, points, pose, mouth, spec.blink ?? 0);
  renderer.render(frame, mouth, { scale: 1, x: 0, y: 0 });
  return frame;
}

function stats(spec: Spec) {
  const frame = render(spec);
  const p = frame.positions;
  const area = (arr: Float32Array, a: number, b: number, c: number) =>
    (arr[b * 2] - arr[a * 2]) * (arr[c * 2 + 1] - arr[a * 2 + 1]) - (arr[c * 2] - arr[a * 2]) * (arr[b * 2 + 1] - arr[a * 2 + 1]);
  let flipped = 0;
  let worst = 0;
  for (let i = 0; i < mesh.tris.length; i += 3) {
    const [a, b, c] = [mesh.tris[i], mesh.tris[i + 1], mesh.tris[i + 2]];
    const before = area(mesh.rest, a, b, c);
    const after = area(p, a, b, c);
    if (Math.abs(before) > 20 && Math.sign(before) !== Math.sign(after) && Math.abs(after) > 4) {
      flipped++;
      worst = Math.max(worst, Math.abs(after));
    }
  }
  const gaps = mesh.mouth.upper.map((u, i) => {
    const l = mesh.mouth.lower[i];
    return Math.hypot(p[l * 2] - p[u * 2], p[l * 2 + 1] - p[u * 2 + 1]);
  });
  const eyeGaps = mesh.eyes.map((rows) => Math.max(...rows.upper.map((u, i) =>
    Math.abs(p[rows.lower[i] * 2 + 1] - p[u * 2 + 1]))));
  return { flipped, worst, mouthGap: Math.max(...gaps), eyeGaps };
}

/** Himoya halqasidan tashqaridagi piksellar tinch holatdagidan farq qiladimi. */
function backgroundDiff(spec: Spec) {
  const read = () => {
    const c = document.createElement('canvas');
    c.width = TEST_W;
    c.height = TEST_H;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(gl, 0, 0);
    return x.getImageData(0, 0, TEST_W, TEST_H).data;
  };
  render({ label: 'rest' });
  const before = read();
  render(spec);
  const after = read();
  const f = frameOf(points);
  // Halqadan kengroq "harakat zonasi": bosh + bo‘yin
  const zone = [...HEAD_LOOP.map((i) => toLocal(f, points[i])).map((q) => toImage(f, q.x * 1.3, 0.15 + (q.y - 0.15) * 1.3))];
  const neck = [[-1.25, 1.0], [1.25, 1.0], [1.3, 2.55], [-1.3, 2.55]].map(([x, y]) => toImage(f, x, y));
  let outside = 0;
  let changed = 0;
  let max = 0;
  let insideChanged = 0;
  for (let y = 0; y < TEST_H; y += 2) {
    for (let x = 0; x < TEST_W; x += 2) {
      const i = (y * TEST_W + x) * 4;
      const d = Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]);
      if (inPolygon(x, y, zone) || inPolygon(x, y, neck)) {
        if (d > 24) insideChanged++;
        continue;
      }
      outside++;
      if (d > 6) changed++;
      max = Math.max(max, d);
    }
  }
  return { outside, changed, max, insideChanged };
}

/** Tinch holatdagi kadr asl rasmdan qanchalik farq qiladi. */
function neutralDiff() {
  render({ label: 'rest' });
  const c = document.createElement('canvas');
  c.width = TEST_W;
  c.height = TEST_H;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(gl, 0, 0);
  const a = x.getImageData(0, 0, TEST_W, TEST_H).data;
  const b = source.getContext('2d')!.getImageData(0, 0, TEST_W, TEST_H).data;
  let sum = 0;
  let big = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
    sum += d;
    if (d > 25) big++;
  }
  return { mean: sum / (a.length / 4), big };
}

function sheet(specs: Spec[], crop: { x: number; y: number; w: number; h: number }, cols: number, zoom: number) {
  const out = document.getElementById('sheet') as HTMLCanvasElement;
  const w = Math.round(crop.w * zoom);
  const h = Math.round(crop.h * zoom);
  out.width = cols * w;
  out.height = Math.ceil(specs.length / cols) * h;
  const ctx = out.getContext('2d')!;
  specs.forEach((spec, i) => {
    const frame = render(spec);
    const x = (i % cols) * w;
    const y = Math.floor(i / cols) * h;
    ctx.drawImage(gl, crop.x, crop.y, crop.w, crop.h, x, y, w, h);
    if (spec.wire) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.strokeStyle = 'rgba(0,255,170,0.8)';
      ctx.lineWidth = 0.6;
      const P = (v: number) => [x + (frame.positions[v * 2] - crop.x) * zoom, y + (frame.positions[v * 2 + 1] - crop.y) * zoom] as const;
      for (let t = 0; t < mesh.tris.length; t += 3) {
        ctx.beginPath();
        ctx.moveTo(...P(mesh.tris[t]));
        ctx.lineTo(...P(mesh.tris[t + 1]));
        ctx.lineTo(...P(mesh.tris[t + 2]));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x, y, ctx.measureText(spec.label).width * 2 + 16, 24);
    ctx.fillStyle = '#fff';
    ctx.font = '16px sans-serif';
    ctx.fillText(spec.label, x + 6, y + 17);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(x, y, w, h);
  });
}

Object.assign(window, {
  harness: {
    sheet, stats, backgroundDiff, neutralDiff,
    info: { verts: mesh.verts.length, tris: mesh.tris.length / 3, warnings: mesh.warnings },
  },
});
