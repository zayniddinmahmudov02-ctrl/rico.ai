/**
 * Markaziy oyna: nuqtalar muharriri ("edit") va 9:16 jonli ko‘rinish
 * ("preview"). Pastda WebGL, ustida 2D qatlam (nuqtalar, to‘r).
 */
import { computeFrame, framing, makeBackdrop } from '../anim/frame';
import { neutralPose } from '../anim/pose';
import {
  BROWS, EYES, fitTemplate, frameOf, GROUPS, HEAD_LOOP, MOUTH, QUICK_STEPS, TEMPLATE,
  type GroupId, type Pt, type QuickAnchors,
} from '../face/template';
import { prepareEyes } from '../gl/layers';
import { Renderer, type View } from '../gl/renderer';
import { deform, type Deformed } from '../mesh/deform';
import { buildMesh, type Mesh } from '../mesh/triangulate';
import { restShape } from '../speech/visemes';
import type { Session } from './app';

export type StageMode = 'edit' | 'preview';

export class Stage {
  mode: StageMode = 'edit';
  mesh: Mesh | null = null;
  showMesh = false;
  moveAll = false;
  hidden = new Set<GroupId>();
  selected = -1;
  private view: View = { scale: 1, x: 0, y: 0 };
  private needsFit = true;
  private hover = -1;
  private quick: Partial<QuickAnchors>[] = [];
  private quickIndex = -1;
  private drag: { kind: 'points' | 'pan'; ids: number[]; start: Pt; origin: Pt[]; view: View; moved: boolean } | null = null;
  private renderer: Renderer;
  private gl: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private backdrop: HTMLCanvasElement | null = null;
  private backdropShown = false;
  private meshKey = '';

  constructor(private root: HTMLElement, private session: Session) {
    this.gl = root.querySelector('#gl')!;
    this.overlay = root.querySelector('#overlay')!;
    this.renderer = new Renderer(this.gl, true);
    this.bind();
    new ResizeObserver(() => {
      this.needsFit = true;
      session.redraw();
    }).observe(root);
  }

  /** Rasm almashganda. */
  setImage() {
    this.renderer.setImage(this.session.source);
    this.backdrop = makeBackdrop(this.session.source);
    this.backdropShown = false;
    this.renderer.setBackdrop(null);
    this.meshKey = '';
    this.needsFit = true;
    this.selected = -1;
    this.cancelQuickFit();
  }

  /** Nuqtalar o‘zgargan bo‘lsa to‘r va qatlamlarni qayta quradi. */
  private ensureMesh() {
    const { points, ring, image } = this.session.store.state;
    if (!image || !points.length) {
      this.mesh = null;
      this.meshKey = '';
      return;
    }
    const key = `${ring}|${points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';')}`;
    if (key === this.meshKey) return;
    this.meshKey = key;
    const { width, height } = this.session.source;
    this.mesh = buildMesh(points, { width, height, ring });
    this.renderer.setMesh(this.mesh, prepareEyes(this.session.source, points));
    this.session.meshWarnings(this.mesh.warnings);
  }

  setMode(mode: StageMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.cancelQuickFit();
    this.needsFit = true;
    this.session.redraw();
  }

  private layout() {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    let w = W;
    let h = H;
    if (this.mode === 'preview') {
      h = Math.max(50, H - 24);
      w = Math.round((h * 9) / 16);
      if (w > W - 24) {
        w = Math.max(30, W - 24);
        h = Math.round((w * 16) / 9);
      }
    }
    const dpr = window.devicePixelRatio || 1;
    for (const c of [this.gl, this.overlay]) {
      const pw = Math.max(1, Math.round(w * dpr));
      const ph = Math.max(1, Math.round(h * dpr));
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      c.style.left = `${Math.round((W - w) / 2)}px`;
      c.style.top = `${Math.round((H - h) / 2)}px`;
    }
    return { w, h, dpr };
  }

  fit() {
    this.needsFit = true;
    this.session.redraw();
  }

  zoom(factor: number, cx = this.gl.clientWidth / 2, cy = this.gl.clientHeight / 2) {
    if (this.mode !== 'edit') return;
    const scale = Math.min(40, Math.max(0.05, this.view.scale * factor));
    const k = scale / this.view.scale;
    this.view = { scale, x: cx - (cx - this.view.x) * k, y: cy - (cy - this.view.y) * k };
    this.session.redraw();
  }

  /** Butun andozani surish / kattalashtirish / burish. */
  transformTemplate(scale: number, angle = 0, dx = 0, dy = 0) {
    const { store } = this.session;
    if (!store.state.points.length) return;
    const f = frameOf(store.state.points);
    const c = { x: f.ox - f.ay * 0.45 * f.s, y: f.oy + f.ax * 0.45 * f.s };
    const cos = Math.cos(angle) * scale;
    const sin = Math.sin(angle) * scale;
    store.state.points = store.state.points.map((p) => ({
      x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin + dx,
      y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos + dy,
    }));
    store.commit();
  }

  startQuickFit() {
    this.setMode('edit');
    this.quick = [{}];
    this.quickIndex = 0;
    this.fit();
  }

  cancelQuickFit() {
    this.quickIndex = -1;
    this.quick = [];
    this.session.quickHint(null);
  }

  // ---------- Chizish ----------

  render(t: number) {
    const { w, h, dpr } = this.layout();
    const state = this.session.store.state;
    const ctx = this.overlay.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.ensureMesh();
    if (!this.mesh) {
      this.renderer.render(null, restShape(), this.view);
      return;
    }
    const { width, height } = this.session.source;
    let frame: Deformed;
    let view: View;
    if (this.mode === 'edit') {
      if (this.needsFit) {
        const scale = Math.min(w / width, h / height) * 0.94;
        this.view = { scale, x: (w - width * scale) / 2, y: (h - height * scale) / 2 };
        this.needsFit = false;
      }
      view = this.view;
      if (this.backdropShown) {
        this.renderer.setBackdrop(null);
        this.backdropShown = false;
      }
      const mouth = restShape();
      frame = deform(this.mesh, state.points, neutralPose(), mouth, 0);
      this.renderer.render(frame, mouth, { scale: view.scale * dpr, x: view.x * dpr, y: view.y * dpr });
    } else {
      const fr = framing(width, height, state.points, state.framing, w, h);
      view = fr.view;
      if (fr.contain !== this.backdropShown) {
        this.renderer.setBackdrop(fr.contain ? this.backdrop : null);
        this.backdropShown = fr.contain;
      }
      const result = computeFrame(this.mesh, state, this.session.motion, this.session.analysis, t);
      frame = result.deformed;
      this.renderer.render(frame, result.mouth, { scale: view.scale * dpr, x: view.x * dpr, y: view.y * dpr });
    }
    if (this.showMesh) this.drawWire(ctx, frame.positions, view);
    if (this.mode === 'edit') this.drawPoints(ctx, view, state.points);
  }

  private drawWire(ctx: CanvasRenderingContext2D, pos: Float32Array, view: View) {
    const mesh = this.mesh!;
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.55)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let i = 0; i < mesh.tris.length; i += 3) {
      for (let k = 0; k <= 3; k++) {
        const v = mesh.tris[i + (k % 3)];
        const x = view.x + pos[v * 2] * view.scale;
        const y = view.y + pos[v * 2 + 1] * view.scale;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  private drawPoints(ctx: CanvasRenderingContext2D, view: View, points: Pt[]) {
    const S = (p: Pt) => [view.x + p.x * view.scale, view.y + p.y * view.scale] as const;
    const line = (ids: number[], group: GroupId, closed = false) => {
      if (this.hidden.has(group)) return;
      ctx.strokeStyle = GROUPS.find((g) => g.id === group)!.color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ids.forEach((i, k) => (k ? ctx.lineTo(...S(points[i])) : ctx.moveTo(...S(points[i]))));
      if (closed) ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    const { cornerL, cornerR } = MOUTH;
    line([cornerL, ...MOUTH.upperOuter, cornerR], 'upperOuter');
    line([cornerL, ...MOUTH.upperInner, cornerR], 'upperInner');
    line([cornerL, ...MOUTH.lowerInner, cornerR], 'lowerInner');
    line([cornerL, ...MOUTH.lowerOuter, cornerR], 'lowerOuter');
    for (const e of EYES) {
      line(e.upper, 'upperLid');
      line(e.lower, 'lowerLid');
      if (!this.hidden.has('pupils')) {
        const c = points[e.pupil];
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(...S(c), Math.hypot(points[e.iris].x - c.x, points[e.iris].y - c.y) * view.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    line(BROWS[0], 'browL');
    line(BROWS[1], 'browR');
    line(HEAD_LOOP, 'head', true);

    const radius = Math.min(5, Math.max(2.4, 2.2 + view.scale * 1.4));
    TEMPLATE.forEach((t, i) => {
      if (this.hidden.has(t.group)) return;
      const [x, y] = S(points[i]);
      const active = i === this.selected || i === this.hover;
      ctx.beginPath();
      ctx.arc(x, y, active ? radius + 2.5 : radius, 0, Math.PI * 2);
      ctx.fillStyle = GROUPS.find((g) => g.id === t.group)!.color;
      ctx.fill();
      ctx.lineWidth = active ? 2 : 1;
      ctx.strokeStyle = active ? '#fff' : 'rgba(0,0,0,0.75)';
      ctx.stroke();
    });
    for (const [key, p] of Object.entries(this.quick[0] ?? {})) {
      const [x, y] = S(p as Pt);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(QUICK_STEPS.findIndex((s) => s.key === key) + 1), x + 9, y - 6);
    }
    if (this.quickIndex >= 0) {
      this.session.quickHint(`${this.quickIndex + 1}/${QUICK_STEPS.length}: ${QUICK_STEPS[this.quickIndex].label} ustiga bosing (Esc — bekor qilish)`);
    }
  }

  // ---------- Boshqaruv ----------

  private hit(x: number, y: number): number {
    const points = this.session.store.state.points;
    let best = -1;
    let dist = 11;
    points.forEach((p, i) => {
      if (this.hidden.has(TEMPLATE[i].group)) return;
      const d = Math.hypot(this.view.x + p.x * this.view.scale - x, this.view.y + p.y * this.view.scale - y);
      // ustma-ust tushgan nuqtalarda tanlangani ustun
      if (d < dist - (i === this.selected ? -0.5 : 0)) {
        dist = d;
        best = i;
      }
    });
    return best;
  }

  private bind() {
    const el = this.overlay;
    const at = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const image = (p: Pt) => ({ x: (p.x - this.view.x) / this.view.scale, y: (p.y - this.view.y) / this.view.scale });

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode !== 'edit') return;
      const p = at(e);
      this.zoom(Math.exp(-e.deltaY * 0.0016), p.x, p.y);
    }, { passive: false });

    el.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'edit' || !this.mesh) return;
      const p = at(e);
      const points = this.session.store.state.points;
      if (this.quickIndex >= 0 && e.button === 0) {
        (this.quick[0] as Record<string, Pt>)[QUICK_STEPS[this.quickIndex].key] = image(p);
        this.quickIndex++;
        if (this.quickIndex >= QUICK_STEPS.length) {
          this.session.store.state.points = fitTemplate(this.quick[0] as QuickAnchors);
          this.cancelQuickFit();
          this.session.store.commit();
          this.session.toast('Andoza moslandi. Endi nuqtalarni surib aniqlang.');
        }
        this.session.redraw();
        return;
      }
      el.setPointerCapture(e.pointerId);
      const hit = e.button === 0 ? this.hit(p.x, p.y) : -1;
      let ids: number[] = [];
      if (e.button === 0 && this.moveAll) ids = TEMPLATE.map((_, i) => i);
      else if (hit >= 0) {
        this.selected = hit;
        const group = TEMPLATE[hit].group;
        ids = e.shiftKey ? TEMPLATE.map((t, i) => (t.group === group ? i : -1)).filter((i) => i >= 0) : [hit];
        // qorachiq surilsa, iris radiusi nuqtasi ham birga yuradi
        for (const eye of EYES) if (ids.includes(eye.pupil) && !ids.includes(eye.iris)) ids.push(eye.iris);
      }
      this.drag = {
        kind: ids.length ? 'points' : 'pan', ids, start: p, view: { ...this.view },
        origin: points.map((q) => ({ ...q })), moved: false,
      };
      this.session.redraw();
    });

    el.addEventListener('pointermove', (e) => {
      if (this.mode !== 'edit' || !this.mesh) return;
      const p = at(e);
      const d = this.drag;
      if (!d) {
        const hover = this.quickIndex >= 0 ? -1 : this.hit(p.x, p.y);
        el.style.cursor = this.quickIndex >= 0 ? 'crosshair' : hover >= 0 || this.moveAll ? 'move' : 'grab';
        el.title = hover >= 0 ? `${GROUPS.find((g) => g.id === TEMPLATE[hover].group)!.label} · ${TEMPLATE[hover].id}` : '';
        if (hover !== this.hover) {
          this.hover = hover;
          this.session.redraw();
        }
        return;
      }
      const dx = p.x - d.start.x;
      const dy = p.y - d.start.y;
      d.moved ||= Math.hypot(dx, dy) > 1;
      if (d.kind === 'pan') this.view = { ...d.view, x: d.view.x + dx, y: d.view.y + dy };
      else if (d.moved) {
        const points = this.session.store.state.points;
        for (const i of d.ids) {
          points[i] = { x: d.origin[i].x + dx / this.view.scale, y: d.origin[i].y + dy / this.view.scale };
        }
      }
      this.session.redraw();
    });

    const finish = () => {
      const d = this.drag;
      this.drag = null;
      if (d?.kind === 'points' && d.moved) this.session.store.commit();
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
  }

  /** Klaviatura strelkalari bilan tanlangan nuqtani surish. */
  nudge(dx: number, dy: number): boolean {
    const { store } = this.session;
    const p = store.state.points[this.selected];
    if (this.mode !== 'edit' || !p) return false;
    store.state.points[this.selected] = { x: p.x + dx, y: p.y + dy };
    store.commit();
    return true;
  }
}
