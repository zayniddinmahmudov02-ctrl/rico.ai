/**
 * Motion grafikalar (Canvas2D): videoning ustiga, yozuv va subtitr ostiga
 * chiziladi. Markazdagi tasvir (yuz, mahsulot) ochiq qoladi.
 */
import type { MotionStyleId } from '../core/types';
import { backOut, clamp, easeOut, glow, rand, type Ctx } from './draw';
import type { Beat, MotionFrame } from './plan';

interface Scene {
  ctx: Ctx;
  w: number;
  h: number;
  t: number;
  total: number;
  accent: string;
  second: string;
  beats: Beat[];
  /** oxirgi voqeadan beri o‘tgan vaqt va o‘sha voqea */
  age: number;
  last: Beat;
}

/** `length` soniya ichida tugagan-tugamagan voqealar */
const recent = (s: Scene, length: number) => s.beats.filter((b) => s.t >= b.t && s.t - b.t < length);

/** oxirgi klip almashishidan (yoki boshidan) beri o‘tgan vaqt */
const sinceCut = (s: Scene) => {
  let at = 0;
  for (const b of s.beats) if (b.kind === 'cut' && b.t <= s.t) at = b.t;
  return s.t - at;
};

const timecode = (t: number) => {
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${pad(Math.floor(t / 60))}:${pad(Math.floor(t) % 60)}:${pad(Math.floor((t % 1) * 30))}`;
};

function path(ctx: Ctx, points: number[][], close = false) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
}

/** uchlari navbat bilan katta va kichik radiusli ko‘pburchak */
function star(ctx: Ctx, x: number, y: number, outer: number, inner: number, tips: number, turn = 0) {
  path(ctx, Array.from({ length: tips * 2 }, (_, i) => {
    const a = turn + (i * Math.PI) / tips;
    const r = i % 2 ? inner : outer;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  }), true);
}

/** chetdan markazga qaragan chiziqlar (markazga yetmaydi) */
function rays(s: Scene, count: number, color: string, alpha: number, seed: number) {
  const { ctx, w, h } = s;
  const far = Math.hypot(w, h) / 2;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    const a = ((i + rand(seed + i)) / count) * Math.PI * 2;
    const inner = far * (0.5 + 0.3 * rand(seed + i * 7));
    const spread = 0.004 + 0.012 * rand(seed + i * 13);
    path(ctx, [
      [w / 2 + Math.cos(a) * inner, h / 2 + Math.sin(a) * inner],
      [w / 2 + Math.cos(a - spread) * far * 1.1, h / 2 + Math.sin(a - spread) * far * 1.1],
      [w / 2 + Math.cos(a + spread) * far * 1.1, h / 2 + Math.sin(a + spread) * far * 1.1],
    ], true);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function futuristik(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  const p = easeOut(t / 0.7);
  const inset = 36 + 16 * Math.exp(-s.age * 7);
  const arm = 110 * p;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  glow(ctx, accent, 18);
  for (const [x, y, dx, dy] of [[inset, inset, 1, 1], [w - inset, inset, -1, 1], [inset, h - inset, 1, -1], [w - inset, h - inset, -1, -1]]) {
    path(ctx, [[x + arm * dx, y], [x, y], [x, y + arm * dy]]);
    ctx.stroke();
  }
  ctx.shadowColor = 'transparent';

  ctx.font = '700 28px Consolas, "Courier New", monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = accent;
  ctx.globalAlpha = p;
  ctx.fillText(`SYS//MOTION  ${timecode(t)}`, inset + 26, inset + 22);
  for (let i = 0; i < 5; i++) {
    const height = 8 + 24 * rand(Math.floor(t * 6) + i);
    ctx.fillRect(w - inset - 30 - i * 16, inset + 50 - height, 9, height);
  }
  ctx.globalAlpha = 1;

  // klip boshida pastga yuguradigan skaner chizig‘i
  const scan = sinceCut(s) / 0.8;
  if (scan < 1) {
    const y = h * scan;
    const band = ctx.createLinearGradient(0, y - 180, 0, y);
    band.addColorStop(0, 'rgba(0,229,255,0)');
    band.addColorStop(1, 'rgba(0,229,255,0.3)');
    ctx.fillStyle = band;
    ctx.fillRect(0, y - 180, w, 180);
    ctx.fillStyle = accent;
    ctx.fillRect(0, y, w, 4);
  }

  for (const b of recent(s, 1.5)) {
    if (b.kind === 'intro') continue;
    const age = t - b.t;
    const x = b.n % 2 ? w * 0.82 : w * 0.18;
    const y = h * (0.2 + 0.14 * rand(b.n));
    const r = 74 * backOut(age / 0.3);
    ctx.globalAlpha = clamp((1.5 - age) / 0.3);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 14]);
    ctx.lineDashOffset = -age * 90;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = second;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.6, age * 4, age * 4 + 4);
    ctx.stroke();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      path(ctx, [[x + dx * r * 0.85, y + dy * r * 0.85], [x + dx * r * 1.3, y + dy * r * 1.3]]);
      ctx.stroke();
    }
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.fillText(`TRK-0${1 + (b.n % 9)}`, x, y + r * 1.35);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  // pastda videoning borishi
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  for (let i = 0; i < 40; i++) ctx.fillRect(inset + 130 + (i * (w - 2 * inset - 260)) / 39, h - inset - 6, 3, i % 5 ? 8 : 16);
  ctx.fillStyle = accent;
  ctx.fillRect(inset + 130, h - inset - 6, (w - 2 * inset - 260) * clamp(t / s.total), 5);
}

function animatik(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  // qo‘lda chizilgandek hoshiya: chiziq sekundiga 8 marta «qaynaydi»
  const boil = Math.floor(t * 8);
  const frame = (seed: number) => {
    const m = 30;
    const points: number[][] = [];
    const side = (x0: number, y0: number, x1: number, y1: number, k: number) => {
      const steps = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 110));
      for (let i = 0; i < steps; i++) {
        const n = seed + boil * 97 + k * 31 + i;
        points.push([x0 + ((x1 - x0) * i) / steps + (rand(n) - 0.5) * 13, y0 + ((y1 - y0) * i) / steps + (rand(n + 5) - 0.5) * 13]);
      }
    };
    side(m, m, w - m, m, 0);
    side(w - m, m, w - m, h - m, 1);
    side(w - m, h - m, m, h - m, 2);
    side(m, h - m, m, m, 3);
    path(ctx, points, true);
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  frame(1);
  ctx.strokeStyle = '#1c1230';
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.stroke();

  const doodle = (kind: number, r: number) => {
    ctx.beginPath();
    if (kind === 0) star(ctx, 0, 0, r, r * 0.45, 5, -Math.PI / 2);
    else if (kind === 1) {
      // qayrilgan strelka
      ctx.moveTo(-r, r * 0.6);
      ctx.quadraticCurveTo(-r * 0.2, -r, r * 0.8, -r * 0.2);
      ctx.moveTo(r * 0.3, -r * 0.6);
      ctx.lineTo(r * 0.85, -r * 0.18);
      ctx.lineTo(r * 0.25, r * 0.15);
    } else if (kind === 2) {
      for (let a = 0; a < Math.PI * 5; a += 0.25) {
        const d = (r * a) / (Math.PI * 5);
        if (a) ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        else ctx.moveTo(0, 0);
      }
    } else if (kind === 3) {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.moveTo(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
    } else path(ctx, [[r * 0.2, -r], [-r * 0.55, r * 0.15], [-r * 0.02, r * 0.15], [-r * 0.25, r], [r * 0.6, -r * 0.2], [r * 0.05, -r * 0.2]], true);
  };

  for (const b of recent(s, 1.9)) {
    const age = t - b.t;
    for (let i = 0; i < 2; i++) {
      const n = b.n * 2 + i;
      const left = (b.n + i) % 2 === 0;
      const x = left ? w * 0.14 : w * 0.86;
      const y = h * (i ? 0.56 : 0.2) + (rand(n + 3) - 0.5) * h * 0.1;
      const size = backOut((age - i * 0.12) / 0.3) * clamp((1.9 - age) / 0.25);
      if (age < i * 0.12 || size <= 0) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 6 + n) * 0.14);
      ctx.scale(size, size);
      const kind = n % 5;
      doodle(kind, 72);
      if (kind === 0 || kind === 4) {
        ctx.fillStyle = i ? second : accent;
        ctx.fill();
      }
      ctx.strokeStyle = '#1c1230';
      ctx.lineWidth = 17;
      ctx.stroke();
      ctx.strokeStyle = kind === 0 || kind === 4 ? '#ffffff' : i ? second : accent;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.restore();
    }
  }
  const cut = sinceCut(s);
  if (cut < 0.3) rays(s, 34, '#ffffff', 0.8 * (1 - cut / 0.3), boil * 41);
}

function glitch(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  const frame = Math.floor(t * 30);
  if (s.age < 0.32) {
    const colors = [accent, second, '#ffffff'];
    ctx.globalAlpha = 0.8 * (1 - s.age / 0.32);
    for (let i = 0; i < 16; i++) {
      const n = frame * 53 + i;
      ctx.fillStyle = colors[i % 3];
      ctx.fillRect(rand(n) * w - 100, rand(n + 1) * h, 50 + rand(n + 2) * 420, 3 + rand(n + 3) ** 3 * 46);
    }
    ctx.globalAlpha = 1;
  }
  const slow = Math.floor(t * 7);
  if (rand(slow) > 0.72) {
    ctx.fillStyle = rand(slow + 1) > 0.5 ? accent : second;
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, rand(slow + 2) * h, w, 3);
    ctx.globalAlpha = 1;
  }
  // chetdagi kichik kvadratlar
  for (let i = 0; i < 10; i++) {
    if (rand(slow * 11 + i) < 0.5) continue;
    ctx.fillStyle = i % 2 ? accent : second;
    ctx.fillRect(i < 5 ? 26 : w - 44, h * (0.12 + 0.07 * (i % 5)), 18, 18);
  }
  ctx.font = '900 32px Consolas, "Courier New", monospace';
  ctx.textBaseline = 'top';
  const text = `◢ SIGNAL_0x${(10 + s.last.n * 7).toString(16).toUpperCase()}  ${timecode(t)}`;
  const dx = s.age < 0.25 ? (rand(frame) - 0.5) * 24 : 3;
  for (const [color, shift] of [[second, -dx], [accent, dx], ['#ffffff', 0]] as const) {
    ctx.fillStyle = color;
    ctx.fillText(text, 48 + shift, 48);
  }
}

function neon(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  const m = 34;
  const length = 2 * (w - 2 * m + (h - 2 * m));
  ctx.lineCap = 'round';
  const frame = () => {
    ctx.beginPath();
    ctx.roundRect(m, m, w - 2 * m, h - 2 * m, 56);
  };
  frame();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.45;
  ctx.stroke();
  ctx.globalAlpha = 1;
  const grow = easeOut(t / 1);
  ctx.lineWidth = 8;
  ctx.setLineDash([length * 0.22 * grow + 1, length]);
  for (const [color, offset] of [[accent, 0], [second, length / 2]] as const) {
    frame();
    ctx.strokeStyle = color;
    glow(ctx, color, 30);
    ctx.lineDashOffset = -(t * length * 0.16 + offset) % length;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // chetlarda suzib yuradigan shakllar
  for (let i = 0; i < 6; i++) {
    const x = i % 2 ? w * 0.89 : w * 0.11;
    const y = h * (0.14 + 0.13 * i) + Math.sin(t * 1.4 + i * 2) * 26;
    const r = (30 + 22 * rand(i + 5)) * backOut((t - i * 0.12) / 0.5);
    if (r <= 0) continue;
    const color = i % 3 ? second : accent;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (i % 2 ? 0.6 : -0.8) + i);
    ctx.beginPath();
    if (i % 3 === 0) path(ctx, [[0, -r], [r * 0.87, r * 0.5], [-r * 0.87, r * 0.5]], true);
    else if (i % 3 === 1) ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
    else ctx.rect(-r * 0.65, -r * 0.65, r * 1.3, r * 1.3);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    glow(ctx, color, 22);
    ctx.stroke();
    ctx.restore();
  }
  for (const b of recent(s, 0.9)) {
    const age = t - b.t;
    ctx.globalAlpha = 1 - age / 0.9;
    ctx.strokeStyle = b.n % 2 ? accent : second;
    glow(ctx, ctx.strokeStyle, 26);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(b.n % 2 ? w * 0.8 : w * 0.2, h * 0.2, 40 + 280 * easeOut(age / 0.9), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function kino(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  const since = sinceCut(s);
  // issiq yorug‘lik dog‘i klip almashganda kadr bo‘ylab o‘tadi
  if (since < 1.6) {
    const u = since / 1.6;
    const x = w * (-0.2 + 1.4 * u);
    const y = h * 0.28;
    const leak = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.55);
    const a = Math.sin(Math.PI * u);
    leak.addColorStop(0, `rgba(255,154,60,${0.42 * a})`);
    leak.addColorStop(0.5, `rgba(255,92,60,${0.16 * a})`);
    leak.addColorStop(1, 'rgba(255,92,60,0)');
    ctx.fillStyle = leak;
    ctx.fillRect(0, 0, w, h);
  }
  for (const b of recent(s, 1.1)) {
    const age = t - b.t;
    const y = h * (0.24 + 0.1 * rand(b.n));
    const flare = ctx.createLinearGradient(0, 0, w, 0);
    const mid = clamp(0.2 + 0.6 * easeOut(age / 1.1));
    flare.addColorStop(0, 'rgba(160,200,255,0)');
    flare.addColorStop(mid, `rgba(190,215,255,${0.75 * Math.sin(Math.PI * (age / 1.1))})`);
    flare.addColorStop(1, 'rgba(160,200,255,0)');
    ctx.fillStyle = flare;
    ctx.fillRect(0, y, w, 4);
  }
  // suzib yuradigan chang zarralari
  ctx.fillStyle = second;
  for (let i = 0; i < 24; i++) {
    const x = (rand(i) * w + t * (8 + 14 * rand(i + 40))) % w;
    const y = (rand(i + 80) * h - t * (10 + 20 * rand(i + 120)) + h * 20) % h;
    ctx.globalAlpha = 0.14 + 0.22 * Math.abs(Math.sin(t + i));
    ctx.beginPath();
    ctx.arc(x, y, 2 + 4 * rand(i + 160), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const bar = h * (h > w ? 0.075 : 0.1) * easeOut(t / 1.1);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, bar);
  ctx.fillRect(0, h - bar, w, bar);
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.8;
  const line = w * 0.22 * easeOut((t - 0.5) / 1.2);
  ctx.fillRect((w - line) / 2, bar + 16, line, 3);
  ctx.fillRect((w - line) / 2, h - bar - 19, line, 3);
  ctx.globalAlpha = 1;
}

function dinamik(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  if (s.age < 0.45) rays(s, 56, '#ffffff', 0.85 * (1 - s.age / 0.45), Math.floor(t * 30) * 29);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(0, 0, w, 18);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w * clamp(t / s.total), 18);
  for (const b of recent(s, 0.8)) {
    const age = t - b.t;
    const left = b.n % 2 === 0;
    const head = easeOut(age / 0.8) * (w * 0.5);
    const y = h * 0.14;
    ctx.globalAlpha = clamp((0.8 - age) / 0.25);
    ctx.lineJoin = 'miter';
    for (let i = 0; i < 3; i++) {
      const x = left ? head - i * 58 : w - head + i * 58;
      const d = left ? 1 : -1;
      path(ctx, [[x - 34 * d, y - 52], [x + 16 * d, y], [x - 34 * d, y + 52]]);
      ctx.strokeStyle = '#0c0c10';
      ctx.lineWidth = 36;
      ctx.stroke();
      ctx.strokeStyle = i ? second : accent;
      ctx.lineWidth = 20;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function minimal(s: Scene) {
  const { ctx, w, h, t, accent } = s;
  const m = 48;
  const length = 2 * (w - 2 * m + (h - 2 * m));
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 3;
  ctx.setLineDash([length * easeOut(t / 1.4), length]);
  ctx.strokeRect(m, m, w - 2 * m, h - 2 * m);
  ctx.setLineDash([]);

  // burchakdagi kvadrat har voqeada buriladi
  const turns = s.last.n + easeOut(s.age / 0.5);
  ctx.save();
  ctx.translate(m, m);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.fillStyle = accent;
  const r = 16 * backOut(t / 0.5);
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.restore();

  for (const b of recent(s, 0.9)) {
    const age = t - b.t;
    const u = easeOut(age / 0.9);
    if (b.kind === 'cut') {
      ctx.fillStyle = accent;
      ctx.fillRect(w * u - 4, 0, 8, h);
      continue;
    }
    ctx.globalAlpha = 1 - age / 0.9;
    ctx.strokeStyle = b.n % 2 ? accent : '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(b.n % 2 ? w * 0.84 : w * 0.16, h * 0.22, 20 + 120 * u, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = accent;
  ctx.fillRect(m, h - m - 3, (w - 2 * m) * clamp(t / s.total), 6);
}

function retro(s: Scene) {
  const { ctx, w, h, t, accent } = s;
  const osd = (text: string, x: number, y: number, color = '#f4f4f4') => {
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(text, x + 4, y + 4);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  ctx.font = '700 46px Consolas, "Courier New", monospace';
  ctx.textBaseline = 'top';
  osd('PLAY ▶', 54, 54);
  ctx.textAlign = 'right';
  if (t % 1.2 < 0.75) osd('● REC', w - 54, 54, '#ff3b30');
  ctx.textAlign = 'left';
  osd(`SP ${timecode(t)}`, 54, h - 104, accent);

  // lenta shovqini: sekin pastga siljiydigan yo‘l
  const cut = sinceCut(s);
  const band = (y: number, height: number, seed: number) => {
    const frame = Math.floor(t * 30);
    for (let i = 0; i < height / 3; i++) {
      for (let k = 0; k < 9; k++) {
        const n = seed + frame * 131 + i * 11 + k;
        ctx.fillStyle = `rgba(255,255,255,${0.12 + 0.45 * rand(n + 2)})`;
        ctx.fillRect(rand(n) * w, y + i * 3 + rand(n + 1) * 2, 20 + rand(n + 3) * 130, 2);
      }
    }
  };
  band((((t * 0.21) % 1.3) - 0.15) * h, 36, 1);
  if (cut < 0.4) band(h * (1 - cut / 0.4) - 100, 190, 2);
}

function komiks(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  // burchaklarda nuqtali fon
  const dots = (cx: number, cy: number, color: string) => {
    ctx.fillStyle = color;
    const reach = Math.min(w, h) * 0.3;
    for (let row = 0; row * 26 < reach; row++) {
      for (let col = 0; col * 26 < reach; col++) {
        const x = col * 26 + (row % 2) * 13;
        const r = 11 * (1 - Math.hypot(x, row * 26) / reach);
        if (r < 1) continue;
        ctx.beginPath();
        ctx.arc(cx + (cx ? -x : x), cy + (cy ? -row * 26 : row * 26), r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };
  dots(0, 0, second);
  dots(w, h, accent);
  ctx.strokeStyle = '#15121c';
  ctx.lineWidth = 36;
  ctx.strokeRect(0, 0, w, h);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  const WORDS = ['BUM!', 'ZO‘R!', 'VOY!', 'SUPER!', 'WOW!'];
  for (const b of recent(s, 1.25)) {
    const age = t - b.t;
    const scale = backOut(age / 0.25) * clamp((1.25 - age) / 0.15);
    if (scale <= 0) continue;
    const left = b.n % 2 === 0;
    ctx.save();
    ctx.translate(left ? w * 0.25 : w * 0.75, h * 0.18);
    ctx.rotate(left ? -0.18 : 0.18);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'miter';
    star(ctx, 0, 0, 190, 120, 11, b.n);
    ctx.fillStyle = b.n % 3 ? accent : second;
    ctx.fill();
    ctx.strokeStyle = '#15121c';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.font = 'italic 900 74px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    const word = WORDS[b.n % WORDS.length];
    ctx.strokeText(word, 0, 0, 260);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(word, 0, 0, 260);
    ctx.restore();
  }
  if (s.age < 0.3) rays(s, 30, '#15121c', 0.75 * (1 - s.age / 0.3), s.last.n * 97);
}

function bayram(s: Scene) {
  const { ctx, w, h, t, accent, second } = s;
  const colors = [accent, second, '#ffd166', '#80ed99', '#c77dff', '#ffffff'];
  const piece = (x: number, y: number, i: number, size: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (2 + rand(i + 9) * 4) + i);
    ctx.fillStyle = colors[i % colors.length];
    // aylanayotgan qog‘ozdek eni o‘zgarib turadi
    const flip = Math.abs(Math.sin(t * 5 + i));
    ctx.fillRect((-size * flip) / 2, -size * 0.8, size * flip + 2, size * 1.6);
    ctx.restore();
  };
  // yog‘ayotgan konfetti
  for (let i = 0; i < 46; i++) {
    const y = ((rand(i + 100) + t * (0.07 + rand(i + 200) * 0.09)) % 1.1) - 0.05;
    piece(rand(i) * w + Math.sin(t * 2 + i) * 34, y * h, i, 11);
  }
  // voqeada pastki ikki burchakdan otiladi
  for (const b of recent(s, 1.4)) {
    const age = t - b.t;
    for (let i = 0; i < 44; i++) {
      const n = b.n * 100 + i;
      const left = i % 2 === 0;
      const vx = (0.15 + 0.55 * rand(n)) * w * (left ? 1 : -1);
      const vy = -(0.55 + 0.75 * rand(n + 1)) * h;
      piece((left ? 0 : w) + vx * age, h + vy * age + 0.62 * h * age * age, n, 15);
    }
    if (b.kind === 'intro') continue;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const n = b.n * 7 + i;
      const r = 46 * Math.sin(Math.PI * clamp((age - i * 0.1) / 0.8));
      if (r <= 0) continue;
      star(ctx, i % 2 ? w * (0.78 + 0.14 * rand(n)) : w * (0.08 + 0.14 * rand(n)), h * (0.1 + 0.5 * rand(n + 1)), r, r * 0.18, 4);
      glow(ctx, colors[n % 5], 24);
      ctx.fill();
      ctx.shadowColor = 'transparent';
    }
  }
}

const DRAW: Record<MotionStyleId, (s: Scene) => void> = {
  futuristik, animatik, glitch, neon, kino, dinamik, minimal, retro, komiks, bayram,
};

/** `w`, `h` — joylashuv o‘lchami (qisqa tomoni 1080). */
export function drawGraphics(ctx: Ctx, w: number, h: number, t: number, motion: MotionFrame) {
  const { style, beats, total } = motion;
  let last = beats[0];
  for (const b of beats) if (b.t <= t) last = b;
  if (!last) return;
  ctx.save();
  DRAW[style.id]({ ctx, w, h, t, total, beats, last, age: Math.max(0, t - last.t), accent: style.accent, second: style.second });
  ctx.restore();
}
