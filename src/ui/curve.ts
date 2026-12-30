/** Egri chiziq muharriri: nuqtani suriladi, bo‘sh joyga bosilsa qo‘shiladi, ikki marta bosilsa o‘chadi. */
import type { CurvePoint } from '../core/types';
import { h } from './dom';

export interface CurveOptions {
  /** x va y — 0…1; chap va o‘ng chetdagi nuqtalar joyidan faqat tepaga-pastga suriladi */
  points: CurvePoint[];
  /** nuqtalar orasidagi chiziq; berilmasa to‘g‘ri */
  sample?: (points: CurvePoint[], x: number) => number;
  /** yordamchi chiziq balandligi (masalan 1x) */
  guide?: number;
  color?: string;
  label: string;
  input: (points: CurvePoint[]) => void;
  change: () => void;
}

const SIZE = 220;
const HIT = 14;

export function curveEditor(o: CurveOptions): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'curve', width: SIZE, height: SIZE, role: 'img', 'aria-label': o.label });
  let points = o.points.map((p) => ({ ...p })).sort((a, b) => a.x - b.x);
  const pad = 8;
  const span = SIZE - pad * 2;
  const px = (p: CurvePoint): [number, number] => [pad + p.x * span, pad + (1 - p.y) * span];

  const draw = () => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, SIZE, SIZE);
    g.strokeStyle = 'rgba(152,160,175,0.22)';
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = pad + (i / 4) * span;
      g.beginPath();
      g.moveTo(v, pad);
      g.lineTo(v, pad + span);
      g.moveTo(pad, v);
      g.lineTo(pad + span, v);
      g.stroke();
    }
    if (o.guide !== undefined) {
      g.setLineDash([4, 4]);
      g.strokeStyle = 'rgba(18,184,134,0.7)';
      g.beginPath();
      g.moveTo(pad, pad + (1 - o.guide) * span);
      g.lineTo(pad + span, pad + (1 - o.guide) * span);
      g.stroke();
      g.setLineDash([]);
    }
    g.strokeStyle = o.color ?? '#12b886';
    g.lineWidth = 2;
    g.beginPath();
    if (o.sample) {
      for (let i = 0; i <= 80; i++) {
        const [x, y] = px({ x: i / 80, y: o.sample(points, i / 80) });
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
    } else {
      points.forEach((p, i) => (i ? g.lineTo(...px(p)) : g.moveTo(...px(p))));
    }
    g.stroke();
    g.fillStyle = '#fff';
    for (const p of points) {
      g.beginPath();
      g.arc(...px(p), 5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  };

  const at = (e: MouseEvent): CurvePoint => {
    const box = canvas.getBoundingClientRect();
    const k = SIZE / (box.width || SIZE);
    return {
      x: Math.max(0, Math.min(1, ((e.clientX - box.left) * k - pad) / span)),
      y: Math.max(0, Math.min(1, 1 - ((e.clientY - box.top) * k - pad) / span)),
    };
  };
  const near = (p: CurvePoint) => {
    const [x, y] = px(p);
    return points.findIndex((q) => Math.hypot(px(q)[0] - x, px(q)[1] - y) < HIT);
  };

  canvas.addEventListener('pointerdown', (e) => {
    const start = at(e);
    let index = near(start);
    if (index < 0) {
      if (points.length >= 8) return;
      points = [...points, start].sort((a, b) => a.x - b.x);
      index = points.indexOf(start);
      o.input(points);
      draw();
    }
    canvas.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = at(ev);
      const end = index === 0 || index === points.length - 1;
      const x = end ? points[index].x : Math.max(points[index - 1].x + 0.02, Math.min(points[index + 1].x - 0.02, p.x));
      points[index] = { x, y: p.y };
      moved = true;
      o.input(points);
      draw();
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      if (moved || points.length !== o.points.length) o.change();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  });
  canvas.addEventListener('dblclick', (e) => {
    const index = near(at(e));
    if (index <= 0 || index >= points.length - 1) return;
    points = points.filter((_, i) => i !== index);
    o.input(points);
    o.change();
  });
  draw();
  return canvas;
}
