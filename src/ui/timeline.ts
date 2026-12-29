/** Vaqt chizig‘i: to‘lqin shakli, tovushlar, so‘z urg‘usi va mimika holatlari. */
import { PRESETS } from '../anim/pose';
import { VISEMES, type TimedPhone, type Viseme } from '../speech/visemes';
import type { Session } from './app';
import { Touches } from './gesture';

const RULER = 22;
const WAVE = 68;
const PHONE_Y = RULER + WAVE;
const PHONE_H = 36;
const WORD_Y = PHONE_Y + PHONE_H;
const WORD_H = 24;
const KEY_Y = WORD_Y + WORD_H;
const KEY_H = 30;
export const TIMELINE_HEIGHT = KEY_Y + KEY_H;
const MIN_PHONE = 0.02;
const FONT = '11px system-ui, sans-serif';

/** Ranglar izohi: tovushlar lab va til holati bo‘yicha guruhlangan. */
const LEGEND: [string, Viseme[]][] = [
  ['Unlilar — og‘iz ochiladi', ['A', 'E', 'I', 'O', 'OO', 'U']],
  ['Lablar to‘liq yopiladi', ['MBP']],
  ['Pastki lab tishga tegadi', ['FV']],
  ['Til ishlaydi', ['TDN', 'L', 'R', 'SZ', 'SH', 'Y']],
  ['Tomoq tovushlari', ['KG', 'NG', 'QX', 'H']],
  ['Og‘iz yopiq', ['SIL']],
];

type Drag =
  | { kind: 'seek'; id: number }
  | { kind: 'pan'; id: number; x: number; y: number; scroll: number; moved: boolean }
  | {
    kind: 'left' | 'right' | 'move' | 'ripple'; id: number; index: number; x: number; origin: TimedPhone[];
    moved: boolean; threshold: number;
  }
  | { kind: 'key'; id: number; keyId: number; x: number; t: number; moved: boolean; threshold: number };

export class Timeline {
  pxPerSec = 120;
  scroll = 0;
  selected: { type: 'phone' | 'key'; id: number } | null = null;
  private drag: Drag | null = null;
  private touches = new Touches();
  private pinch: { dist: number; time: number; pps: number } | null = null;
  private blocked = false;
  /** keyingi chizishda moslashtirish: true — hammasi sig‘sin */
  private pendingFit: boolean | null = null;
  /** sig‘magan so‘z yoki tovush uchun yozuv */
  private tip = document.createElement('div');

  constructor(private canvas: HTMLCanvasElement, private inspector: HTMLElement, private session: Session) {
    this.tip.className = 'tl-tip';
    this.tip.hidden = true;
    this.tip.setAttribute('role', 'tooltip');
    document.body.append(this.tip);
    this.bind();
    this.buildInspector();
    new ResizeObserver(() => session.redraw()).observe(canvas.parentElement!);
  }

  private get state() {
    return this.session.store.state;
  }

  private x = (t: number) => (t - this.scroll) * this.pxPerSec;
  private time = (x: number) => x / this.pxPerSec + this.scroll;

  fit(all = false) {
    this.pendingFit = all;
    this.session.redraw();
  }

  zoom(factor: number, x = this.canvas.clientWidth / 2) {
    const t = this.time(x);
    this.pxPerSec = Math.min(900, Math.max(15, this.pxPerSec * factor));
    this.scroll = t - x / this.pxPerSec;
    this.clampScroll();
    this.session.redraw();
  }

  private clampScroll() {
    const max = Math.max(0, this.session.duration + 0.5 - this.canvas.clientWidth / this.pxPerSec);
    this.scroll = Math.min(max, Math.max(0, this.scroll));
  }

  follow(t: number) {
    const view = this.canvas.clientWidth / this.pxPerSec;
    if (!view) return;
    if (t < this.scroll || t > this.scroll + view * 0.9) {
      this.scroll = t - view * 0.1;
      this.clampScroll();
    }
  }

  // ---------- Chizish ----------

  render(playhead: number) {
    const w = this.canvas.parentElement!.clientWidth;
    const h = TIMELINE_HEIGHT;
    // yashirin bo‘lim (telefonda) — faqat tahrirlash qatori yangilanadi
    if (w === 0) return this.syncInspector();
    if (this.pendingFit !== null) {
      // tor ekranda bloklar juda mayda bo‘lib qolmasin
      const min = this.session.compact && !this.pendingFit ? 130 : 20;
      this.pxPerSec = Math.min(400, Math.max(min, w / Math.max(1, this.session.duration + 0.3)));
      this.scroll = 0;
      this.pendingFit = null;
    }
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0f1118';
    ctx.fillRect(0, 0, w, h);
    ctx.font = FONT;
    ctx.textBaseline = 'middle';

    // o‘lchov chizg‘ichi
    ctx.fillStyle = '#171a24';
    ctx.fillRect(0, 0, w, RULER);
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60].find((s) => s * this.pxPerSec >= 56) ?? 120;
    for (let i = Math.floor(this.scroll / step); i * step <= this.time(w); i++) {
      const x = this.x(i * step);
      ctx.fillStyle = '#2a2f3d';
      ctx.fillRect(x, RULER - 6, 1, h);
      ctx.fillStyle = '#b4bccd';
      ctx.fillText(`${(i * step).toFixed(step < 1 ? 1 : 0)} s`, x + 3, RULER / 2);
    }

    const a = this.session.analysis;
    if (a) {
      const mid = RULER + WAVE / 2;
      ctx.fillStyle = 'rgba(99, 102, 241, 0.12)';
      for (const [s, e] of a.segments) ctx.fillRect(this.x(s), RULER, this.x(e) - this.x(s), WAVE);
      ctx.fillStyle = '#818cf8';
      for (let px = 0; px < w; px++) {
        const from = Math.max(0, Math.floor(this.time(px) / a.peakStep));
        const to = Math.min(a.peaks.length, Math.max(from + 1, Math.floor(this.time(px + 1) / a.peakStep)));
        let v = 0;
        for (let i = from; i < to; i++) v = Math.max(v, a.peaks[i]);
        if (from < a.peaks.length) ctx.fillRect(px, mid - v * (WAVE / 2 - 3), 1, Math.max(1, v * (WAVE - 6)));
      }
    } else {
      ctx.fillStyle = '#a9b1c3';
      ctx.fillText('Ovoz yuklanmagan — "2 Ovoz" qadamida yuklang', 10, RULER + WAVE / 2);
    }

    // tovushlar
    for (const p of this.state.phones) {
      const x = this.x(p.start);
      const width = this.x(p.end) - x;
      if (x + width < 0 || x > w) continue;
      const v = VISEMES[p.viseme];
      ctx.fillStyle = v.color;
      ctx.fillRect(x + 0.5, PHONE_Y + 3, Math.max(1, width - 1), PHONE_H - 6);
      // blok chegarasi to‘lqin ustida ham ko‘rinadi
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.fillRect(x, RULER, 1, WAVE);
      if (width > 9) {
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.fillText(p.ch || v.label, x + width / 2, PHONE_Y + PHONE_H / 2, width - 2);
        ctx.textAlign = 'left';
      }
      if (this.selected?.type === 'phone' && this.selected.id === p.id) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, PHONE_Y + 2, Math.max(2, width - 2), PHONE_H - 4);
        if (this.session.compact || matchMedia('(pointer: coarse)').matches) {
          // barmoq uchun tutqichlar
          ctx.fillStyle = '#fff';
          ctx.fillRect(x - 6, PHONE_Y + 8, 5, PHONE_H - 16);
          ctx.fillRect(x + width + 1, PHONE_Y + 8, 5, PHONE_H - 16);
        }
      }
    }

    // so‘zlar
    this.state.words.forEach((word, i) => {
      const [s, e] = this.wordSpan(i);
      if (e <= s) return;
      const x = this.x(s);
      const width = this.x(e) - x;
      ctx.fillStyle = word.emphasis > 0 ? `rgba(250, 204, 21, ${0.18 + 0.3 * word.emphasis})` : '#1d2130';
      ctx.fillRect(x + 1, WORD_Y + 2, Math.max(1, width - 2), WORD_H - 4);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 2, WORD_Y, Math.max(0, width - 4), WORD_H);
      ctx.clip();
      ctx.fillStyle = word.emphasis > 0 ? '#fde68a' : '#c3c9d8';
      ctx.fillText(`${word.emphasis > 0 ? '★ ' : ''}${word.text}`, x + 5, WORD_Y + WORD_H / 2);
      ctx.restore();
    });

    // mimika holatlari
    ctx.fillStyle = '#141722';
    ctx.fillRect(0, KEY_Y, w, KEY_H);
    for (const k of this.state.keyframes) {
      const x = this.x(k.t);
      const end = this.x(k.t + k.transition);
      const grad = ctx.createLinearGradient(x, 0, end, 0);
      grad.addColorStop(0, 'rgba(45, 212, 191, 0)');
      grad.addColorStop(1, 'rgba(45, 212, 191, 0.35)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, KEY_Y + 5, end - x, KEY_H - 10);
      const active = this.selected?.type === 'key' && this.selected.id === k.id;
      ctx.fillStyle = active ? '#fff' : '#2dd4bf';
      ctx.beginPath();
      const cy = KEY_Y + KEY_H / 2;
      ctx.moveTo(x, cy - 8); ctx.lineTo(x + 7, cy); ctx.lineTo(x, cy + 8); ctx.lineTo(x - 7, cy);
      ctx.fill();
      ctx.fillStyle = '#d5fbf5';
      ctx.fillText(PRESETS.find((p) => p.id === k.preset)?.label ?? k.preset, x + 11, cy);
    }
    if (!this.state.keyframes.length) {
      ctx.fillStyle = '#a9b1c3';
      ctx.fillText('Mimika holatlari: "4 Jonlantirish" → "Avto mimika" yoki "Shu vaqtga holat qo‘shish"', 10, KEY_Y + KEY_H / 2);
    }

    const px = this.x(playhead);
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(px - 0.75, 0, 1.5, h);
    ctx.beginPath();
    ctx.moveTo(px - 6, 0); ctx.lineTo(px + 6, 0); ctx.lineTo(px, 9);
    ctx.fill();
    this.syncInspector();
  }

  private wordSpan(i: number): [number, number] {
    let s = Infinity;
    let e = -Infinity;
    for (const p of this.state.phones) {
      if (p.word !== i) continue;
      s = Math.min(s, p.start);
      e = Math.max(e, p.end);
    }
    return [s, e];
  }

  /** Ranglar izohini to‘ldiradi (bir marta). */
  buildLegend(root: HTMLElement) {
    const chip = (color: string, label: string, extra = '') =>
      `<span class="chip"><i style="background:${color}${extra}"></i>${label}</span>`;
    root.innerHTML = LEGEND.map(([title, ids]) =>
      `<div><b>${title}</b>${ids.map((id) => chip(VISEMES[id].color, VISEMES[id].label)).join('')}</div>`).join('')
      + `<div><b>Boshqa qatorlar</b>${chip('rgba(250, 204, 21, 0.6)', '★ urg‘uli so‘z')}${chip('#2dd4bf', 'mimika holati', ';transform:rotate(45deg);border-radius:1px')}${chip('rgba(99, 102, 241, 0.5)', 'ovozli bo‘lak')}</div>`;
  }

  /** Sig‘magan so‘z yoki tovush ustida to‘liq yozuv (null — hammasi ko‘rinib turibdi). */
  private tipText(x: number, y: number): string | null {
    const ctx = this.canvas.getContext('2d')!;
    ctx.font = FONT;
    if (y >= PHONE_Y && y < WORD_Y) {
      const t = this.time(x);
      const p = this.state.phones.find((q) => t >= q.start && t < q.end);
      if (!p) return null;
      const width = (p.end - p.start) * this.pxPerSec;
      const v = VISEMES[p.viseme];
      const label = p.ch || v.label;
      if (width > 9 && ctx.measureText(label).width <= width - 2) return null;
      return `${label} · ${v.label} · ${p.start.toFixed(2)}–${p.end.toFixed(2)} s`;
    }
    if (y >= WORD_Y && y < KEY_Y) {
      const i = this.wordAt(x);
      if (i < 0) return null;
      const word = this.state.words[i];
      const [s, e] = this.wordSpan(i);
      const text = `${word.emphasis > 0 ? '★ ' : ''}${word.text}`;
      if (ctx.measureText(text).width <= (e - s) * this.pxPerSec - 7) return null;
      return word.emphasis > 0 ? `${text} (urg‘u)` : text;
    }
    return null;
  }

  private showTip(text: string | null, clientX = 0, clientY = 0) {
    this.tip.hidden = !text;
    if (!text) return;
    this.tip.textContent = text;
    const w = this.tip.offsetWidth;
    this.tip.style.left = `${Math.max(4, Math.min(innerWidth - w - 4, clientX - w / 2))}px`;
    this.tip.style.top = `${clientY - 34}px`;
  }

  // ---------- Sichqoncha va barmoq ----------

  private phoneAt(x: number) {
    const phones = this.state.phones;
    const t = this.time(x);
    const edge = 5 / this.pxPerSec;
    // tanlangan blok chetlari ustun
    const isSelected = (i: number) => Number(phones[i].id === this.selected?.id);
    const order = phones.map((_, i) => i).sort((a, b) => isSelected(b) - isSelected(a));
    for (const i of order) {
      const p = phones[i];
      const near = Math.min(edge, (p.end - p.start) / 3);
      if (Math.abs(t - p.end) <= Math.max(near, 2 / this.pxPerSec)) return { index: i, part: 'right' as const };
      if (Math.abs(t - p.start) <= Math.max(near, 2 / this.pxPerSec)) return { index: i, part: 'left' as const };
    }
    const index = phones.findIndex((p) => t >= p.start && t < p.end);
    return index >= 0 ? { index, part: 'move' as const } : null;
  }

  /** Tanlangan blokning barmoqqa mos keng tutqichlari. */
  private handleAt(x: number) {
    const sel = this.selected;
    const index = sel?.type === 'phone' ? this.state.phones.findIndex((p) => p.id === sel.id) : -1;
    if (index < 0) return null;
    const a = this.x(this.state.phones[index].start);
    const b = this.x(this.state.phones[index].end);
    const inner = Math.min(14, (b - a) * 0.25);
    if (x >= a - 22 && x <= a + inner) return { index, part: 'left' as const };
    if (x >= b - inner && x <= b + 22) return { index, part: 'right' as const };
    return x > a && x < b ? { index, part: 'move' as const } : null;
  }

  private keyAt(x: number, reach = 9) {
    return this.state.keyframes.find((k) => Math.abs(this.x(k.t) - x) <= reach);
  }

  private wordAt(x: number) {
    const t = this.time(x);
    return this.state.words.findIndex((_, w) => {
      const [s, end] = this.wordSpan(w);
      return t >= s && t < end;
    });
  }

  private toggleWord(i: number) {
    this.state.words[i].emphasis = this.state.words[i].emphasis > 0 ? 0 : 1;
    this.session.store.commit();
  }

  private selectKey(key: { id: number; t: number; transition: number }) {
    this.selected = { type: 'key', id: key.id };
    this.session.seek(key.t + key.transition);
  }

  private startPhoneDrag(index: number, kind: 'left' | 'right' | 'move' | 'ripple', x: number, id: number, threshold: number) {
    this.selected = { type: 'phone', id: this.state.phones[index].id };
    this.drag = { kind, id, index, x, origin: this.state.phones.map((p) => ({ ...p })), moved: false, threshold };
    this.session.redraw();
  }

  /** Barmoq surilmasdan ko‘tarilganda. */
  private tap(x: number, y: number) {
    if (y >= PHONE_Y && y < WORD_Y) {
      const hit = this.phoneAt(x);
      if (hit) {
        const p = this.state.phones[hit.index];
        this.selected = { type: 'phone', id: p.id };
        // tanlangan tovush shakli ko‘rinib tursin
        this.session.seek((p.start + p.end) / 2);
        return;
      }
    } else if (y >= WORD_Y && y < KEY_Y) {
      const word = this.wordAt(x);
      if (word >= 0) return this.toggleWord(word);
    } else if (y >= KEY_Y) {
      const key = this.keyAt(x, 20);
      if (key) return this.selectKey(key);
    }
    this.selected = null;
    this.session.seek(this.time(x));
  }

  private cancelDrag() {
    const d = this.drag;
    this.drag = null;
    if (!d || d.kind === 'seek' || d.kind === 'pan' || !d.moved) return;
    if (d.kind === 'key') {
      const key = this.state.keyframes.find((k) => k.id === d.keyId);
      if (key) key.t = d.t;
    } else this.state.phones = d.origin;
    this.session.redraw();
  }

  private bind() {
    const c = this.canvas;
    const at = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const { x, y } = at(e);
      const id = e.pointerId;
      c.setPointerCapture(id);
      if (e.isPrimary) {
        this.touches.clear();
        this.pinch = null;
        this.blocked = false;
      }
      this.touches.set(id, { x, y });
      if (this.touches.size === 2) {
        this.cancelDrag();
        const pair = this.touches.pair();
        this.pinch = { dist: pair.dist, time: this.time(pair.center.x), pps: this.pxPerSec };
        return;
      }
      if (this.touches.size > 2 || this.blocked) return;

      if (e.pointerType === 'touch') {
        if (y < RULER) {
          this.drag = { kind: 'seek', id };
          this.session.seek(this.time(x));
          return;
        }
        if (y >= PHONE_Y && y < WORD_Y) {
          // faqat tanlangan blok tahrirlanadi — aylantirishda tasodifan siljimaydi
          const hit = this.handleAt(x);
          if (hit) return this.startPhoneDrag(hit.index, hit.part, x, id, 5);
        } else if (y >= KEY_Y) {
          const key = this.keyAt(x, 20);
          if (key && this.selected?.type === 'key' && this.selected.id === key.id) {
            this.drag = { kind: 'key', id, keyId: key.id, x, t: key.t, moved: false, threshold: 5 };
            return;
          }
        }
        this.drag = { kind: 'pan', id, x, y, scroll: this.scroll, moved: false };
        return;
      }

      if (y >= PHONE_Y && y < WORD_Y) {
        const hit = this.phoneAt(x);
        if (hit) {
          return this.startPhoneDrag(hit.index, e.shiftKey && hit.part === 'move' ? 'ripple' : hit.part, x, id, 2);
        }
        this.selected = null;
      } else if (y >= WORD_Y && y < KEY_Y) {
        const word = this.wordAt(x);
        if (word >= 0) return this.toggleWord(word);
      } else if (y >= KEY_Y) {
        const key = this.keyAt(x);
        if (key) {
          this.drag = { kind: 'key', id, keyId: key.id, x, t: key.t, moved: false, threshold: 2 };
          return this.selectKey(key);
        }
      }
      this.drag = { kind: 'seek', id };
      this.session.seek(this.time(x));
    });

    c.addEventListener('pointermove', (e) => {
      const { x, y } = at(e);
      if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x, y });
      if (this.pinch) {
        if (this.touches.size < 2) return;
        const pair = this.touches.pair();
        this.pxPerSec = Math.min(900, Math.max(15, (this.pinch.pps * pair.dist) / this.pinch.dist));
        this.scroll = this.pinch.time - pair.center.x / this.pxPerSec;
        this.clampScroll();
        this.session.redraw();
        return;
      }
      if (this.blocked) return;
      const d = this.drag;
      if (!d) {
        if (e.pointerType !== 'mouse') return;
        this.showTip(this.tipText(x, y), e.clientX, e.clientY);
        const hit = y >= PHONE_Y && y < WORD_Y ? this.phoneAt(x) : null;
        c.style.cursor = hit ? (hit.part === 'move' ? 'grab' : 'ew-resize') : y >= KEY_Y && this.keyAt(x) ? 'grab' : 'text';
        return;
      }
      if (d.id !== e.pointerId) return;
      if (d.kind === 'seek') {
        this.session.seek(this.time(x));
        return;
      }
      if (d.kind === 'pan') {
        if (!d.moved && Math.hypot(x - d.x, y - d.y) < 8) return;
        d.moved = true;
        this.scroll = d.scroll - (x - d.x) / this.pxPerSec;
        this.clampScroll();
        this.session.redraw();
        return;
      }
      if (!d.moved) {
        if (Math.abs(x - d.x) < d.threshold) return;
        d.moved = true;
        if (d.threshold > 2) d.x = x;
      }
      const delta = (x - d.x) / this.pxPerSec;
      if (d.kind === 'key') {
        const key = this.state.keyframes.find((k) => k.id === d.keyId);
        if (key) {
        key.t = Math.max(0, d.t + delta);
        delete key.auto;
      }
      } else {
        this.state.phones = movePhone(d.origin, d.index, d.kind, delta, this.session.duration);
      }
      this.session.redraw();
    });

    const release = (e: PointerEvent) => {
      if (!this.touches.has(e.pointerId)) return;
      this.touches.delete(e.pointerId);
      if (this.pinch) {
        if (this.touches.size < 2) {
          this.pinch = null;
          this.blocked = this.touches.size > 0;
        }
        return;
      }
      if (this.blocked) {
        this.blocked = this.touches.size > 0;
        return;
      }
      const d = this.drag;
      if (d?.id !== e.pointerId) return;
      this.drag = null;
      if (d.kind === 'pan') {
        if (!d.moved && e.type === 'pointerup') this.tap(d.x, d.y);
        return;
      }
      if (d.kind !== 'seek' && d.moved) {
        this.state.keyframes.sort((a, b) => a.t - b.t);
        this.session.store.commit();
      }
    };
    c.addEventListener('pointerup', release);
    c.addEventListener('pointercancel', release);
    c.addEventListener('pointerleave', () => this.showTip(null));
    c.addEventListener('pointerdown', () => this.showTip(null));
    c.addEventListener('dblclick', (e) => {
      const { x, y } = at(e);
      if (y >= PHONE_Y && y < WORD_Y && !this.phoneAt(x)) this.addPhone(this.time(x));
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) this.zoom(Math.exp(-e.deltaY * 0.0022), at(e).x);
      else {
        this.scroll += (e.deltaX + e.deltaY) / this.pxPerSec;
        this.clampScroll();
        this.session.redraw();
      }
    }, { passive: false });
  }

  // ---------- Tahrirlash ----------

  private nextId() {
    return this.state.phones.reduce((m, p) => Math.max(m, p.id), 0) + 1;
  }

  addPhone(t: number): boolean {
    const phones = this.state.phones;
    if (phones.some((p) => t >= p.start && t < p.end)) return false;
    const next = phones.find((p) => p.start > t);
    const prev = [...phones].reverse().find((p) => p.end <= t);
    const start = Math.max(prev?.end ?? 0, t - 0.05);
    const end = Math.min(next?.start ?? this.session.duration, start + 0.12);
    if (end - start < MIN_PHONE) return false;
    const phone: TimedPhone = { id: this.nextId(), ch: 'a', viseme: 'A', start, end, word: -1 };
    phones.push(phone);
    phones.sort((a, b) => a.start - b.start);
    this.selected = { type: 'phone', id: phone.id };
    this.session.store.commit();
    return true;
  }

  private splitSelected() {
    const p = this.state.phones.find((q) => this.selected?.type === 'phone' && q.id === this.selected.id);
    if (!p || p.end - p.start < MIN_PHONE * 2) return;
    const mid = (p.start + p.end) / 2;
    const copy = { ...p, id: this.nextId(), start: mid };
    p.end = mid;
    this.state.phones.splice(this.state.phones.indexOf(p) + 1, 0, copy);
    this.selected = { type: 'phone', id: copy.id };
    this.session.store.commit();
  }

  deleteSelected(): boolean {
    const sel = this.selected;
    if (!sel) return false;
    if (sel.type === 'phone') this.state.phones = this.state.phones.filter((p) => p.id !== sel.id);
    else this.state.keyframes = this.state.keyframes.filter((k) => k.id !== sel.id);
    this.selected = null;
    this.session.store.commit();
    return true;
  }

  nudge(seconds: number): boolean {
    const sel = this.selected;
    if (!sel) return false;
    if (sel.type === 'key') {
      const key = this.state.keyframes.find((k) => k.id === sel.id);
      if (!key) return false;
      key.t = Math.max(0, key.t + seconds);
      delete key.auto;
    } else {
      const i = this.state.phones.findIndex((p) => p.id === sel.id);
      if (i < 0) return false;
      this.state.phones = movePhone(this.state.phones, i, 'move', seconds, this.session.duration);
    }
    this.session.store.commit();
    return true;
  }

  private buildInspector() {
    const options = Object.entries(VISEMES).map(([id, v]) => `<option value="${id}">${v.label}</option>`).join('');
    const nudge = '<button data-a="earlier" aria-label="Oldinroqqa surish" title="10 ms oldinroqqa surish">◀</button><button data-a="later" aria-label="Keyinroqqa surish" title="10 ms keyinroqqa surish">▶</button>';
    this.inspector.innerHTML = `
      <span data-for="none">
        <button data-a="add" title="Ijro chizig‘i turgan joyga">＋ Tovush</button>
        <span class="hint desktop-only">Blokni suring yoki chetidan torting · Shift — keyingilarini ham surish · so‘zni bosing — urg‘u</span>
        <span class="hint mobile-only">Bosing — tanlash · suring — aylantirish · ikki barmoq — masshtab</span>
      </span>
      <span data-for="phone">
        <label>Shakl <select data-f="viseme">${options}</select></label>
        ${nudge}
        <label class="desktop-only">Boshlanishi <input data-f="start" type="number" step="0.01" min="0"></label>
        <label class="desktop-only">Tugashi <input data-f="end" type="number" step="0.01" min="0"></label>
        <button data-a="split" title="Tanlangan tovushni o‘rtasidan ikkiga bo‘lish">Bo‘lish</button>
        <button data-a="delete" title="Tanlangan tovushni o‘chirish (Delete)">O‘chirish</button>
      </span>
      <span data-for="key">
        ${nudge}
        <label>Vaqti <input data-f="t" type="number" step="0.05" min="0"></label>
        <label title="Oldingi holatdan shu holatga o‘tish davomiyligi">O‘tish (s) <input data-f="transition" type="number" step="0.05" min="0" max="5"></label>
        <button data-a="delete" title="Tanlangan holatni o‘chirish (Delete)">O‘chirish</button>
      </span>`;
    this.inspector.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).dataset.a;
      if (action === 'split') this.splitSelected();
      if (action === 'delete') this.deleteSelected();
      if (action === 'earlier') this.nudge(-0.01);
      if (action === 'later') this.nudge(0.01);
      if (action === 'add' && !this.addPhone(this.session.playhead)) {
        this.session.toast('Bu joyda tovush bor. Bo‘sh joyga o‘ting yoki blokni "Bo‘lish" bilan ajrating.');
      }
    });
    this.inspector.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const field = el.dataset.f;
      const sel = this.selected;
      if (!field || !sel) return;
      if (sel.type === 'key') {
        const key = this.state.keyframes.find((k) => k.id === sel.id);
        if (!key || !Number.isFinite(Number(el.value))) return;
        if (field === 't') key.t = Math.max(0, Number(el.value));
        if (field === 'transition') key.transition = Math.min(5, Math.max(0, Number(el.value)));
        delete key.auto;
      } else {
        const i = this.state.phones.findIndex((p) => p.id === sel.id);
        const p = this.state.phones[i];
        if (!p) return;
        if (field === 'viseme') {
          p.viseme = el.value as Viseme;
          p.ch = VISEMES[p.viseme].label.split(' ')[0].toLowerCase();
        } else {
          const delta = Number(el.value) - (field === 'start' ? p.start : p.end);
          if (!Number.isFinite(delta)) return;
          this.state.phones = movePhone(this.state.phones, i, field === 'start' ? 'left' : 'right', delta, this.session.duration);
        }
      }
      this.session.store.commit();
    });
  }

  private syncInspector() {
    const sel = this.selected;
    const phone = sel?.type === 'phone' ? this.state.phones.find((p) => p.id === sel.id) : undefined;
    const key = sel?.type === 'key' ? this.state.keyframes.find((k) => k.id === sel.id) : undefined;
    const show = phone ? 'phone' : key ? 'key' : 'none';
    for (const group of this.inspector.querySelectorAll<HTMLElement>('[data-for]')) {
      group.hidden = group.dataset.for !== show;
    }
    const set = (name: string, value: string) => {
      const el = this.inspector.querySelector<HTMLInputElement>(`[data-for="${show}"] [data-f="${name}"]`);
      if (el && el !== document.activeElement) el.value = value;
    };
    if (phone) {
      set('viseme', phone.viseme);
      set('start', phone.start.toFixed(3));
      set('end', phone.end.toFixed(3));
    } else if (key) {
      set('t', key.t.toFixed(2));
      set('transition', key.transition.toFixed(2));
    }
  }
}

/**
 * Tovush blokini surish. Qo‘shni bloklar ustma-ust tushmaydi: chegara umumiy
 * bo‘lsa birga suriladi, qo‘shni eng kamida 20 ms qoladi.
 */
export function movePhone(
  origin: TimedPhone[], i: number, kind: 'left' | 'right' | 'move' | 'ripple', delta: number, duration: number,
): TimedPhone[] {
  const out = origin.map((p) => ({ ...p }));
  const p = out[i];
  const prev = out[i - 1];
  const next = out[i + 1];
  const minStart = prev ? prev.start + MIN_PHONE : 0;
  const maxEnd = next ? next.end - MIN_PHONE : duration;
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));

  if (kind === 'left') {
    const touching = prev && Math.abs(prev.end - p.start) < 1e-3;
    p.start = clamp(p.start + delta, minStart, p.end - MIN_PHONE);
    if (prev && (touching || prev.end > p.start)) prev.end = p.start;
  } else if (kind === 'right') {
    const touching = next && Math.abs(next.start - p.end) < 1e-3;
    p.end = clamp(p.end + delta, p.start + MIN_PHONE, maxEnd);
    if (next && (touching || next.start < p.end)) next.start = p.end;
  } else if (kind === 'move') {
    const length = p.end - p.start;
    p.start = clamp(p.start + delta, minStart, maxEnd - length);
    p.end = p.start + length;
    if (prev && prev.end > p.start) prev.end = p.start;
    if (next && next.start < p.end) next.start = p.end;
  } else {
    const last = out[out.length - 1];
    const d = clamp(delta, minStart - p.start, duration - last.end);
    for (let k = i; k < out.length; k++) {
      out[k].start += d;
      out[k].end += d;
    }
    if (prev && prev.end > p.start) prev.end = p.start;
  }
  return out;
}
