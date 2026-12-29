/** Sinov uchun chizilgan yuz: andoza nuqtalariga aynan mos keladi. */
import { BROWS, EYES, HEAD_LOOP, IDX, MOUTH, makeTemplate, type Pt } from './template';

export const TEST_W = 900;
export const TEST_H = 1200;
const OX = 450;
const OY = 500;
const S = 220;

export const testPoints = () => makeTemplate(OX, OY, S);

/** Nuqtalar orqali o‘tuvchi silliq (Catmull-Rom) chiziq. */
function spline(ctx: CanvasRenderingContext2D, p: Pt[], move = true) {
  if (move) ctx.moveTo(p[0].x, p[0].y);
  else ctx.lineTo(p[0].x, p[0].y);
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)];
    const b = p[i];
    const c = p[i + 1];
    const d = p[Math.min(p.length - 1, i + 2)];
    ctx.bezierCurveTo(
      b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6,
      c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6,
      c.x, c.y,
    );
  }
}

export function drawTestFace(canvas: HTMLCanvasElement) {
  canvas.width = TEST_W;
  canvas.height = TEST_H;
  const ctx = canvas.getContext('2d')!;
  const pts = testPoints();
  const at = (i: number) => pts[i];
  const P = (name: string) => pts[IDX[name]];
  const U = (x: number, y: number) => ({ x: OX + x * S, y: OY + y * S });

  // Fon: to‘r chiziqlari deformatsiyani sezish uchun
  const bg = ctx.createLinearGradient(0, 0, 0, TEST_H);
  bg.addColorStop(0, '#2b4a6f');
  bg.addColorStop(1, '#6b8f9c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TEST_W, TEST_H);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  for (let x = 30; x < TEST_W; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, TEST_H); ctx.stroke();
  }
  for (let y = 30; y < TEST_H; y += 60) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(TEST_W, y); ctx.stroke();
  }

  // Kiyim
  ctx.fillStyle = '#7b2f45';
  ctx.beginPath();
  ctx.moveTo(40, TEST_H);
  ctx.bezierCurveTo(90, 1030, 260, 990, 310, 970);
  ctx.quadraticCurveTo(450, 1070, 590, 970);
  ctx.bezierCurveTo(640, 990, 810, 1030, 860, TEST_H);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = '#e8c4a0';
  ctx.lineWidth = 7;
  for (let x = -400; x < TEST_W + 400; x += 55) {
    ctx.beginPath(); ctx.moveTo(x, 960); ctx.lineTo(x + 260, TEST_H); ctx.stroke();
  }
  ctx.restore();

  // Orqa soch
  ctx.fillStyle = '#2a1a14';
  ctx.beginPath();
  ctx.ellipse(OX, OY - 0.3 * S, 1.22 * S, 1.3 * S, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bo‘yin
  ctx.fillStyle = '#c98f6d';
  ctx.beginPath();
  const n = [U(-0.56, 1.2), U(-0.62, 2.18), U(0, 2.4), U(0.62, 2.18), U(0.56, 1.2)];
  ctx.moveTo(n[0].x, n[0].y);
  n.slice(1).forEach((q) => ctx.lineTo(q.x, q.y));
  ctx.fill();

  // Quloqlar
  ctx.fillStyle = '#dca17c';
  for (const sx of [-1, 1]) {
    const e = U(sx * 1.08, 0.18);
    ctx.beginPath();
    ctx.ellipse(e.x, e.y, 0.13 * S, 0.24 * S, sx * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Yuz
  const skin = ctx.createRadialGradient(OX, OY + 0.3 * S, S * 0.2, OX, OY + 0.1 * S, S * 1.8);
  skin.addColorStop(0, '#f2bf98');
  skin.addColorStop(1, '#d99a74');
  ctx.fillStyle = skin;
  ctx.beginPath();
  spline(ctx, [...HEAD_LOOP.map(at), at(HEAD_LOOP[0])]);
  ctx.fill();

  // Old soch
  ctx.fillStyle = '#33201a';
  ctx.beginPath();
  spline(ctx, [U(-1.1, -0.35), U(-1.06, -0.9), U(-0.6, -1.36), U(0, -1.47), U(0.6, -1.36), U(1.06, -0.9), U(1.1, -0.35)]);
  spline(ctx, [U(1.1, -0.35), U(0.86, -0.82), U(0.35, -0.95), U(-0.1, -1.05), U(-0.62, -0.88), U(-0.9, -0.66), U(-1.1, -0.35)], false);
  ctx.fill();

  // Yonoq qizilligi
  for (const sx of [-1, 1]) {
    const c = U(sx * 0.66, 0.62);
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, 0.3 * S);
    g.addColorStop(0, 'rgba(220,90,90,0.32)');
    g.addColorStop(1, 'rgba(220,90,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(c.x - S, c.y - S, 2 * S, 2 * S);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Qoshlar
  ctx.strokeStyle = '#3b241a';
  for (const brow of BROWS) {
    ctx.lineWidth = 0.075 * S;
    ctx.beginPath();
    spline(ctx, brow.map(at));
    ctx.stroke();
  }

  // Ko‘zlar
  for (const eye of EYES) {
    const upper = eye.upper.map(at);
    const lower = eye.lower.map(at);
    ctx.save();
    ctx.beginPath();
    spline(ctx, upper);
    spline(ctx, [...lower].reverse(), false);
    ctx.clip();
    ctx.fillStyle = '#f4f1ee';
    ctx.fillRect(upper[0].x - 20, upper[0].y - 60, S * 0.6, 120);
    const c = at(eye.pupil);
    const r = Math.hypot(at(eye.iris).x - c.x, at(eye.iris).y - c.y);
    const ig = ctx.createRadialGradient(c.x, c.y, r * 0.2, c.x, c.y, r);
    ig.addColorStop(0, '#3f7d5a');
    ig.addColorStop(0.8, '#2e5c43');
    ig.addColorStop(1, '#16281d');
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0b0b';
    ctx.beginPath(); ctx.arc(c.x, c.y, r * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(c.x + r * 0.3, c.y - r * 0.3, r * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // Kiprik chizig‘i yuqori qovoq konturidan biroz tepada
    ctx.strokeStyle = '#2a1710';
    ctx.lineWidth = 0.03 * S;
    ctx.beginPath();
    spline(ctx, upper.map((p, i) => ({ x: p.x, y: i === 0 || i === 4 ? p.y : p.y - 0.014 * S })));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,70,50,0.55)';
    ctx.lineWidth = 0.012 * S;
    ctx.beginPath();
    spline(ctx, lower);
    ctx.stroke();
  }

  // Burun
  ctx.strokeStyle = 'rgba(140,80,55,0.45)';
  ctx.lineWidth = 0.03 * S;
  ctx.beginPath();
  spline(ctx, [U(-0.08, 0.08), U(-0.1, 0.38), P('nose.wingL'), U(-0.14, 0.7), P('nose.base'), U(0.14, 0.7), P('nose.wingR')]);
  ctx.stroke();
  ctx.fillStyle = '#6e3a2a';
  for (const name of ['nostrilL', 'nostrilR']) {
    const q = P(name);
    ctx.beginPath();
    ctx.ellipse(q.x, q.y, 0.055 * S, 0.028 * S, name === 'nostrilL' ? -0.3 : 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lablar
  const cl = at(MOUTH.cornerL);
  const cr = at(MOUTH.cornerR);
  const uo = [cl, ...MOUTH.upperOuter.map(at), cr];
  const ui = [cl, ...MOUTH.upperInner.map(at), cr];
  const li = [cl, ...MOUTH.lowerInner.map(at), cr];
  const lo = [cl, ...MOUTH.lowerOuter.map(at), cr];
  ctx.fillStyle = '#b4545a';
  ctx.beginPath();
  spline(ctx, uo);
  spline(ctx, [...ui].reverse(), false);
  ctx.fill();
  ctx.fillStyle = '#c4636a';
  ctx.beginPath();
  spline(ctx, li);
  spline(ctx, [...lo].reverse(), false);
  ctx.fill();
  ctx.strokeStyle = '#6d2a31';
  ctx.lineWidth = 0.014 * S;
  ctx.beginPath();
  spline(ctx, ui.map((p, i) => ({ x: p.x, y: (p.y + li[i].y) / 2 })));
  ctx.stroke();
}
