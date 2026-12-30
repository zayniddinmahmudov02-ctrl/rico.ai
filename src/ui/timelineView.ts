/** Vaqt chizig‘i: yo‘laklar, tanlash, sudrash, chetidan kesish, tartiblash. */
import { peaks } from '../audio/analyze';
import {
  anchorAt, duration, MIN_CLIP, moveClip, place, placeAudio, placeCues, trimClip,
  type Placed, type PlacedAudio, type PlacedCue,
} from '../core/timeline';
import type { Clip, Title } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import type { Ctx, Selection } from './context';
import { clock, h } from './dom';
import { timelineTouch } from './mobileTimeline';

const PEAK_RATE = 50;
const peakCache = new WeakMap<Pcm, Float32Array>();

export class TimelineView {
  private scale = 60;
  private labels: HTMLElement;
  private scroll: HTMLElement;
  private content: HTMLElement;
  private playhead: HTMLElement;
  private fitted = false;

  constructor(readonly element: HTMLElement, private ctx: Ctx) {
    this.labels = h('div', { class: 'tl-labels' },
      h('div', { class: 'tl-ruler-space' }),
      h('div', { class: 'tl-label title' }, 'Yozuv'),
      h('div', { class: 'tl-label cue' }, 'Subtitr'),
      h('div', { class: 'tl-label main' }, 'Video'),
      h('div', { class: 'tl-label voice' }, 'Nutq'),
      h('div', { class: 'tl-label music' }, 'Musiqa'));
    this.content = h('div', { class: 'tl-content' });
    this.playhead = h('div', { class: 'tl-playhead' });
    this.scroll = h('div', { class: 'tl-scroll' }, this.content);
    element.append(this.labels, this.scroll);
    const touch = timelineTouch({
      scroll: this.scroll,
      tap: (target, clientX) => this.tap(target, clientX),
      scrub: (clientX) => this.ctx.player.seek(this.timeAt(clientX)),
      edit: (e, item, edge) => this.edit(e, item, edge),
      zoom: (factor, atClientX) => this.zoom(factor, atClientX),
    });
    let finger = false;
    this.content.addEventListener('pointerdown', (e) => {
      finger = e.pointerType !== 'mouse';
      if (finger) touch(e);
      else this.down(e);
    });
    // bosib turganda brauzer menyusi chiqmasin
    this.content.addEventListener('contextmenu', (e) => finger && e.preventDefault());
    this.scroll.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX);
    }, { passive: false });
    new ResizeObserver(() => this.update()).observe(this.scroll);
  }

  zoom(factor: number, atClientX?: number) {
    const rect = this.scroll.getBoundingClientRect();
    const x = atClientX === undefined ? rect.width / 2 : atClientX - rect.left;
    const t = (this.scroll.scrollLeft + x) / this.scale;
    this.scale = Math.max(4, Math.min(400, this.scale * factor));
    this.update();
    this.scroll.scrollLeft = t * this.scale - x;
  }

  fit() {
    const total = duration(this.ctx.store.project);
    const width = this.scroll.clientWidth - 60;
    if (total && width > 0) this.scale = Math.max(4, Math.min(120, width / total));
    this.update();
    this.scroll.scrollLeft = 0;
  }

  update() {
    const { project } = this.ctx.store;
    const placed = place(project.clips);
    const audio = placeAudio(project, placed);
    const cues = placeCues(project, placed);
    const total = duration(project);
    // bo‘sh loyihaga birinchi klip qo‘shilganda chiziqqa sig‘diriladi
    if (total && !this.fitted && this.scroll.clientWidth > 0) {
      this.fitted = true;
      this.scale = Math.max(4, Math.min(120, (this.scroll.clientWidth - 60) / total));
    }
    if (!total) this.fitted = false;
    const width = Math.max(this.scroll.clientWidth, total * this.scale + 200);

    const track = (name: string, items: HTMLElement[], hint: string) =>
      h('div', { class: `tl-track ${name}`, 'data-track': name }, items.length ? items : h('span', { class: 'tl-hint' }, hint));

    // yozuv yo‘lagi faqat yozuv bor paytda ko‘rinadi
    this.element.classList.toggle('with-titles', project.titles.length > 0);
    this.content.style.width = `${width}px`;
    this.content.replaceChildren(
      this.ruler(width),
      track('title', project.titles.map((t) => this.titleItem(t)), ''),
      track('cue', cues.map((c) => this.cueItem(c)), ''),
      track('main', placed.flatMap((p) => this.clipItem(p)), 'Video yoki rasm qo‘shing'),
      track('voice', audio.filter((a) => a.item.role === 'voice').map((a) => this.audioItem(a)), ''),
      track('music', audio.filter((a) => a.item.role === 'music').map((a) => this.audioItem(a)), ''),
      this.playhead,
    );
    this.movePlayhead();
  }

  movePlayhead() {
    const x = this.ctx.player.time * this.scale;
    this.playhead.style.transform = `translateX(${x}px)`;
    if (this.ctx.player.playing) {
      const view = this.scroll.clientWidth;
      if (x > this.scroll.scrollLeft + view - 40 || x < this.scroll.scrollLeft) this.scroll.scrollLeft = x - 40;
    }
  }

  private ruler(width: number): HTMLElement {
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find((s) => s * this.scale >= 56) ?? 600;
    const ticks: HTMLElement[] = [];
    for (let t = 0; t * this.scale < width; t += step) {
      ticks.push(h('span', { style: `left:${t * this.scale}px` }, clock(t, step < 1)));
    }
    return h('div', { class: 'tl-ruler' }, ticks);
  }

  private box(start: number, end: number) {
    return `left:${start * this.scale}px;width:${Math.max(2, (end - start) * this.scale - 1)}px`;
  }

  private selected(kind: string, id: string) {
    const s = this.ctx.selection;
    return s?.kind === kind && s.id === id ? ' selected' : '';
  }

  private handles() {
    return [h('i', { class: 'handle start' }), h('i', { class: 'handle end' })];
  }

  private clipItem(p: Placed): HTMLElement[] {
    const asset = this.ctx.store.project.assets.find((a) => a.id === p.clip.assetId);
    const thumb = asset && this.ctx.media.get(asset.id)?.thumbnail;
    const item = h('div', {
      class: `tl-item clip${this.selected('clip', p.clip.id)}`,
      style: `${this.box(p.start, p.end)}${thumb ? `;background-image:url("${thumb}")` : ''}`,
      'data-kind': 'clip', 'data-id': p.clip.id, title: asset?.name ?? '',
    },
    h('span', { class: 'name' }, asset?.name ?? '—'),
    h('span', { class: 'len' }, `${p.clip.duration.toFixed(1)}s`),
    this.handles());
    if (!p.overlap) return [item];
    const mark = h('div', {
      class: 'tl-transition', style: `left:${p.start * this.scale}px;width:${Math.max(10, p.overlap * this.scale)}px`,
      'data-kind': 'clip', 'data-id': p.clip.id, title: 'O‘tish',
    }, '⧓');
    return [item, mark];
  }

  private audioItem(a: PlacedAudio): HTMLElement {
    const asset = this.ctx.store.project.assets.find((x) => x.id === a.item.assetId);
    const width = Math.min(4000, Math.max(2, Math.round((a.end - a.start) * this.scale)));
    const wave = h('canvas', { width, height: 34 });
    this.drawWave(wave, a);
    return h('div', {
      class: `tl-item audio ${a.item.role}${this.selected('audio', a.item.id)}`,
      style: this.box(a.start, a.end), 'data-kind': 'audio', 'data-id': a.item.id, title: asset?.name ?? '',
    }, wave, h('span', { class: 'name' }, `${a.item.loop ? '⟳ ' : ''}${asset?.name ?? '—'}`), this.handles());
  }

  private drawWave(canvas: HTMLCanvasElement, a: PlacedAudio) {
    const pcm = this.ctx.media.get(a.item.assetId)?.decoded;
    if (!pcm) return;
    let data = peakCache.get(pcm);
    if (!data) peakCache.set(pcm, (data = peaks(pcm.left, SR, PEAK_RATE)));
    const g = canvas.getContext('2d')!;
    g.fillStyle = 'rgba(255,255,255,0.45)';
    const from = a.item.in * PEAK_RATE;
    const span = Math.max(1, data.length - from);
    for (let x = 0; x < canvas.width; x += 2) {
      let i = ((x / canvas.width) * (a.end - a.start)) * PEAK_RATE;
      if (a.item.loop) i %= span;
      const v = data[Math.floor(from + i)] ?? 0;
      const y = Math.max(1, v * canvas.height);
      g.fillRect(x, (canvas.height - y) / 2, 1, y);
    }
  }

  private titleItem(t: Title): HTMLElement {
    return h('div', {
      class: `tl-item title${this.selected('title', t.id)}`, style: this.box(t.start, t.start + t.duration),
      'data-kind': 'title', 'data-id': t.id, title: t.text,
    }, h('span', { class: 'name' }, t.text.split('\n')[0]), this.handles());
  }

  private cueItem(c: PlacedCue): HTMLElement {
    const text = c.words.map((w) => w.text).join(' ');
    return h('div', {
      class: `tl-item cue${this.selected('cue', c.cue.id)}`, style: this.box(c.start, c.end),
      'data-kind': 'cue', 'data-id': c.cue.id, title: text,
    }, h('span', { class: 'name' }, text));
  }

  private timeAt(clientX: number): number {
    return (clientX - this.content.getBoundingClientRect().left) / this.scale;
  }

  /** sudrash paytida: nuqtaga yaqin chegaraga yopishtirish */
  private snap(t: number, targets: number[]): number {
    let best = t;
    let distance = 8 / this.scale;
    for (const s of targets) {
      if (Math.abs(s - t) < distance) {
        best = s;
        distance = Math.abs(s - t);
      }
    }
    return best;
  }

  /** Qaytgan funksiya sudrashni `up` chaqirmasdan bekor qiladi. */
  private drag(start: PointerEvent, move: (e: PointerEvent) => void, up: (e: PointerEvent) => void): () => void {
    // barmoq titrashi tahrir deb hisoblanmasin
    let slop = start.pointerType === 'mouse' ? 0 : 6;
    const moved = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId || Math.abs(e.clientX - start.clientX) < slop) return;
      slop = 0;
      move(e);
    };
    const remove = () => {
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      remove();
      up(e);
    };
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return remove;
  }

  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>('[data-kind]');
    if (!item) {
      const scrub = (ev: PointerEvent) => this.ctx.player.seek(this.timeAt(ev.clientX));
      if (!target.closest('.tl-ruler') && this.ctx.selection) this.ctx.select(null);
      scrub(e);
      this.drag(e, scrub, () => {});
      return;
    }
    e.preventDefault();
    const edge = target.classList.contains('handle') ? (target.classList.contains('start') ? 'start' : 'end') : null;
    this.edit(e, item, edge);
  }

  /** Elementni tanlaydi va sudrashni boshlaydi. */
  private edit(e: PointerEvent, item: HTMLElement, edge: 'start' | 'end' | null): () => void {
    const kind = item.dataset.kind as Selection['kind'];
    const id = item.dataset.id!;
    this.ctx.select({ kind, id });
    if (kind === 'clip') return this.dragClip(e, id, edge);
    if (kind === 'audio') return this.dragAudio(e, id, edge);
    if (kind === 'title') return this.dragTitle(e, id, edge);
    return this.dragCue(e, id);
  }

  /** Barmoq bilan bir marta bosish: tanlash yoki kursorni qo‘yish. */
  private tap(target: HTMLElement, clientX: number) {
    const item = target.closest<HTMLElement>('[data-kind]');
    if (!item) {
      if (!target.closest('.tl-ruler') && this.ctx.selection) this.ctx.select(null);
      this.ctx.player.seek(this.timeAt(clientX));
      return;
    }
    const kind = item.dataset.kind as Selection['kind'];
    const id = item.dataset.id!;
    this.ctx.select({ kind, id });
    if (kind !== 'cue') return;
    const { project } = this.ctx.store;
    const found = placeCues(project, place(project.clips)).find((c) => c.cue.id === id);
    if (found) this.ctx.player.seek(found.start);
  }

  private dragClip(e: PointerEvent, id: string, edge: 'start' | 'end' | null): () => void {
    const { store } = this.ctx;
    const clip = store.project.clips.find((c) => c.id === id);
    if (!clip) return () => {};
    const asset = store.project.assets.find((a) => a.id === clip.assetId)!;
    const x0 = e.clientX;

    if (edge) {
      const original: Clip = structuredClone(clip);
      return this.drag(e, (ev) => {
        trimClip(clip, original, asset, edge, (ev.clientX - x0) / this.scale);
        store.preview();
      }, () => store.commit());
    }

    // tartibni almashtirish: qaysi oraliqqa tushishini chiziq ko‘rsatadi
    const marker = h('div', { class: 'tl-drop' });
    let index = -1;
    return this.drag(e, (ev) => {
      if (index < 0 && Math.abs(ev.clientX - x0) < 6) return;
      const placed = place(store.project.clips);
      const t = this.timeAt(ev.clientX);
      index = placed.filter((p) => (p.start + p.end) / 2 < t).length;
      const x = index < placed.length ? placed[index].start : (placed.at(-1)?.end ?? 0);
      marker.style.left = `${x * this.scale}px`;
      this.content.querySelector('.tl-track.main')!.append(marker);
    }, () => {
      marker.remove();
      if (index < 0) return;
      const from = store.project.clips.findIndex((c) => c.id === id);
      moveClip(store.project, id, index > from ? index - 1 : index);
      store.commit();
    });
  }

  private dragAudio(e: PointerEvent, id: string, edge: 'start' | 'end' | null): () => void {
    const { store } = this.ctx;
    const item = store.project.audio.find((a) => a.id === id);
    if (!item) return () => {};
    const placed = place(store.project.clips);
    const found = placeAudio(store.project, placed).find((a) => a.item.id === id);
    if (!found) return () => {};
    const asset = store.project.assets.find((a) => a.id === item.assetId)!;
    const original = structuredClone(item);
    const x0 = e.clientX;
    const edges = [0, this.ctx.player.time, ...placed.flatMap((p) => [p.start, p.end])];
    let moved = false;

    const setStart = (t: number) => {
      // AI ovoz ostidagi klipga bog‘lanadi, musiqa vaqt chizig‘ida erkin turadi
      const { anchor, shift } = item.role === 'voice' ? anchorAt(placed, t) : { anchor: null, shift: 0 };
      item.anchor = anchor;
      item.start = t + shift;
    };

    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = (ev.clientX - x0) / this.scale;
      if (!edge) setStart(Math.max(0, this.snap(found.start + delta, edges)));
      else if (edge === 'end') {
        const max = item.loop ? 3600 : asset.duration - original.in;
        const length = this.snap(found.end + delta, edges) - found.start;
        item.loop = false;
        item.duration = Math.max(MIN_CLIP, Math.min(asset.duration - original.in, max, length));
      } else {
        const d = Math.max(-original.in, -found.start, Math.min(original.duration - MIN_CLIP, delta));
        item.in = original.in + d;
        item.duration = original.duration - d;
        setStart(found.start + d);
      }
      store.preview();
    }, () => moved && store.commit());
  }

  private dragTitle(e: PointerEvent, id: string, edge: 'start' | 'end' | null): () => void {
    const { store } = this.ctx;
    const item = store.project.titles.find((t) => t.id === id);
    if (!item) return () => {};
    const original = { ...item };
    const end = original.start + original.duration;
    const x0 = e.clientX;
    const edges = [0, this.ctx.player.time, ...place(store.project.clips).flatMap((p) => [p.start, p.end])];
    let moved = false;
    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = (ev.clientX - x0) / this.scale;
      if (!edge) item.start = Math.max(0, this.snap(original.start + delta, edges));
      else if (edge === 'end') item.duration = Math.max(0.2, this.snap(end + delta, edges) - original.start);
      else {
        item.start = Math.max(0, Math.min(end - 0.2, this.snap(original.start + delta, edges)));
        item.duration = end - item.start;
      }
      store.preview();
    }, () => moved && store.commit());
  }

  private dragCue(e: PointerEvent, id: string): () => void {
    const { store } = this.ctx;
    const cue = store.project.cues.find((c) => c.id === id);
    if (!cue) return () => {};
    const placed = place(store.project.clips);
    const found = placeCues(store.project, placed).find((c) => c.cue.id === id);
    if (!found) return () => {};
    const x0 = e.clientX;
    const original = structuredClone(found.words);
    let moved = false;
    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = Math.max(-found.start, (ev.clientX - x0) / this.scale);
      const { anchor, shift } = anchorAt(placed, found.start + delta);
      cue.anchor = anchor;
      cue.words = original.map((w) => ({ text: w.text, start: w.start + delta + shift, end: w.end + delta + shift }));
      store.preview();
    }, () => {
      if (moved) store.commit();
      else this.ctx.player.seek(found.start);
    });
  }
}
