/** «Yuzni belgilash»: 5 marta bosish, keyin nuqtalarni sudrab tuzatish. */
import { fitTemplate, GROUPS, QUICK_STEPS, TEMPLATE, type Pt, type QuickAnchors } from '../../portret/src/face/template';
import type { Face } from '../core/types';
import { usablePoints } from '../talk/talker';
import { modal } from './dialogs';
import { button, h } from './dom';

/** tahrirlanmaydigan nuqtalar: bo‘yin va ko‘rinmaydigan yordamchilar */
const HIDDEN = new Set(['neck']);

export function faceDialog(bitmap: ImageBitmap, face: Face | undefined, save: (points: Pt[]) => void) {
  let points: Pt[] | null = face && face.points.length === TEMPLATE.length ? face.points.map((p) => ({ ...p })) : null;
  let clicks: Pt[] = [];
  let drag: number | null = null;
  /** kanvasda ko‘rinadigan rasm qismi */
  let view = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const colors = new Map<string, string>(GROUPS.map((g) => [g.id, g.color]));
  const names = new Map<string, string>(GROUPS.map((g) => [g.id, g.label]));

  const canvas = h('canvas', { class: 'face-canvas', id: 'faceCanvas' });
  const prompt = h('p', { id: 'facePrompt' });
  const hint = h('p', { class: 'hint' });

  /** nuqtalar qo‘yilgach yuz yaqinlashtiriladi — sudrash aniqroq bo‘ladi */
  const zoom = () => {
    if (!points) view = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
    else {
      const used = points.filter((_, i) => !HIDDEN.has(TEMPLATE[i].group));
      const xs = used.map((p) => p.x);
      const ys = used.map((p) => p.y);
      const pad = (Math.max(...xs) - Math.min(...xs)) * 0.08;
      const x = Math.max(0, Math.min(...xs) - pad);
      const y = Math.max(0, Math.min(...ys) - pad);
      view = { x, y, w: Math.min(bitmap.width, Math.max(...xs) + pad) - x, h: Math.min(bitmap.height, Math.max(...ys) + pad) - y };
    }
    const k = Math.min(2, 900 / Math.max(view.w, view.h));
    canvas.width = Math.max(1, Math.round(view.w * k));
    canvas.height = Math.max(1, Math.round(view.h * k));
  };

  const draw = () => {
    const g = canvas.getContext('2d')!;
    const k = canvas.width / view.w;
    g.drawImage(bitmap, view.x, view.y, view.w, view.h, 0, 0, canvas.width, canvas.height);
    const radius = canvas.width / Math.max(1, canvas.clientWidth || canvas.width) * 4;
    const dot = (p: Pt, color: string) => {
      g.fillStyle = color;
      g.strokeStyle = '#000';
      g.lineWidth = radius / 3;
      g.beginPath();
      g.arc((p.x - view.x) * k, (p.y - view.y) * k, radius, 0, Math.PI * 2);
      g.stroke();
      g.fill();
    };
    if (points) points.forEach((p, i) => !HIDDEN.has(TEMPLATE[i].group) && dot(p, colors.get(TEMPLATE[i].group)!));
    else for (const p of clicks) dot(p, '#2fd6a4');

    prompt.textContent = points
      ? 'Nuqtalarni sudrab tuzating: lab, qosh va qovoqlar.'
      : `${clicks.length + 1} / ${QUICK_STEPS.length}. ${QUICK_STEPS[clicks.length].label} ustiga bosing.`;
    ok.disabled = !points;
  };

  const at = (e: PointerEvent): Pt => {
    const r = canvas.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.round(Math.max(0, Math.min(max, v)) * 10) / 10;
    return {
      x: clamp(view.x + ((e.clientX - r.left) / r.width) * view.w, bitmap.width),
      y: clamp(view.y + ((e.clientY - r.top) / r.height) * view.h, bitmap.height),
    };
  };
  /** bosilgan joydagi eng yaqin nuqta */
  const nearest = (p: Pt): number | null => {
    const reach = (16 / canvas.getBoundingClientRect().width) * view.w;
    let best: number | null = null;
    let distance = reach;
    points?.forEach((q, i) => {
      if (HIDDEN.has(TEMPLATE[i].group)) return;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < distance) {
        best = i;
        distance = d;
      }
    });
    return best;
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = at(e);
    if (points) {
      drag = nearest(p);
      if (drag !== null) canvas.setPointerCapture(e.pointerId);
      return;
    }
    clicks.push(p);
    if (clicks.length === QUICK_STEPS.length) {
      const anchors = Object.fromEntries(QUICK_STEPS.map((s, i) => [s.key, clicks[i]])) as unknown as QuickAnchors;
      const fitted = fitTemplate(anchors);
      clicks = [];
      if (usablePoints(fitted)) {
        points = fitted;
        hint.textContent = '';
        zoom();
      } else hint.textContent = 'Nuqtalar bir-biriga juda yaqin — qaytadan bosing.';
    }
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = at(e);
    if (drag !== null && points) {
      points[drag] = p;
      draw();
    } else if (points) {
      const i = nearest(p);
      hint.textContent = i === null ? '' : names.get(TEMPLATE[i].group)!;
    }
  });
  const drop = () => (drag = null);
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  const ok = button('Saqlash', () => {
    if (!points || !usablePoints(points)) return;
    save(points);
    dialog.close();
  }, { class: 'primary', id: 'faceSave' });

  const dialog = modal('Yuzni belgilash', prompt, canvas, hint, h('div', { class: 'row end' },
    button('Qaytadan (5 bosish)', () => {
      points = null;
      clicks = [];
      zoom();
      draw();
    }),
    button('Bekor qilish', () => dialog.close()),
    ok));
  dialog.classList.add('face');
  zoom();
  draw();
  // oyna o‘lchami ma’lum bo‘lgach nuqta radiusi to‘g‘rilanadi
  requestAnimationFrame(draw);
}
