/** Vaqt chizig‘i: yo‘laklar va qatlamlar, tanlash, sudrash, chetidan kesish, tartiblash, magnit. */
import { peaks } from '../audio/analyze';
import { moveOverlay, pruneLayers } from '../core/layers';
import { edgesOf, isLocked } from '../core/ops';
import {
  anchorAt, duration, FPS, MIN_CLIP, moveClip, place, placeAudio, placeCues, toFrame, trimClip,
  type Placed, type PlacedAudio, type PlacedCue,
} from '../core/timeline';
import type { Clip, Effect, Keyframe, Overlay, Title, TrackFlags } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import { effectLabel } from '../render/effects';
import { sticker, stickerImage } from '../render/stickers';
import { toggleTrack } from './actions';
import type { Ctx, Selection } from './context';
import { clock, h, timecode } from './dom';
import { timelineTouch } from './mobileTimeline';

const PEAK_RATE = 50;
const peakCache = new WeakMap<Pcm, Float32Array>();
/** soniyaga necha piksel: kichigi — uzoqdan, kattasi — kadrma-kadr */
const MIN_SCALE = 4;
const MAX_SCALE = 900;
const SNAP_KEY = 'rico-magnit';

interface Row {
  /** asosiy yo‘lak nomi yoki ustki qatlam id si */
  key: string;
  cls: string;
  name: string;
  icon: string;
  flags: TrackFlags;
  items: HTMLElement[];
  hint?: string;
  level?: number;
}

/** ustma-ust tushadigan elementlar alohida qatorchalarga ajratiladi */
function lanes(spans: { start: number; end: number }[]): { lane: number[]; count: number } {
  const ends: number[] = [];
  const lane = new Array<number>(spans.length).fill(0);
  for (const i of spans.map((_, i) => i).sort((a, b) => spans[a].start - spans[b].start)) {
    let at = ends.findIndex((end) => end <= spans[i].start + 1e-4);
    if (at < 0) at = ends.length;
    ends[at] = spans[i].end;
    lane[i] = at;
  }
  return { lane, count: Math.max(1, ends.length) };
}

function stacked(items: HTMLElement[], spans: { start: number; end: number }[]): HTMLElement[] {
  const { lane, count } = lanes(spans);
  if (count > 1) {
    items.forEach((el, i) => {
      el.style.top = `calc(${(lane[i] / count) * 100}% + 1px)`;
      el.style.bottom = 'auto';
      el.style.height = `calc(${100 / count}% - 2px)`;
    });
  }
  return items;
}

export class TimelineView {
  private scale = 60;
  private labels: HTMLElement;
  private rows: HTMLElement;
  private scroll: HTMLElement;
  private content: HTMLElement;
  private playhead: HTMLElement;
  private fitted = false;
  /** magnit: chetlar bir-biriga yopishadi */
  snapping = localStorage.getItem(SNAP_KEY) !== 'off';
  /** sudrash paytidagi magnit chizig‘i va ustki element tushadigan qatlam */
  private guide: number | null = null;
  private drop: number | null = null;

  constructor(readonly element: HTMLElement, private ctx: Ctx) {
    this.rows = h('div', { class: 'tl-rows' });
    this.labels = h('div', { class: 'tl-labels' }, h('div', { class: 'tl-ruler-space' }), h('div', { class: 'tl-rows-clip' }, this.rows));
    this.content = h('div', { class: 'tl-content' });
    this.playhead = h('div', { class: 'tl-playhead' });
    this.scroll = h('div', { class: 'tl-scroll' }, this.content);
    element.append(this.labels, this.scroll);
    const touch = timelineTouch({
      scroll: this.scroll,
      tap: (target, clientX) => this.tap(target, clientX),
      scrub: (clientX) => this.seek(clientX),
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
    this.scroll.addEventListener('scroll', () => this.syncLabels(), { passive: true });
    this.labels.addEventListener('wheel', (e) => (this.scroll.scrollTop += e.deltaY), { passive: true });
    new ResizeObserver(() => this.update()).observe(this.scroll);
  }

  zoom(factor: number, atClientX?: number) {
    const rect = this.scroll.getBoundingClientRect();
    // tugma va klavish bilan kursor turgan joy atrofida yaqinlashadi
    const head = this.ctx.player.time * this.scale - this.scroll.scrollLeft;
    const x = atClientX !== undefined ? atClientX - rect.left : head >= 0 && head <= rect.width ? head : rect.width / 2;
    const t = (this.scroll.scrollLeft + x) / this.scale;
    this.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * factor));
    this.update();
    this.scroll.scrollLeft = t * this.scale - x;
  }

  fit() {
    const total = duration(this.ctx.store.project);
    const width = this.scroll.clientWidth - 60;
    if (total && width > 0) this.scale = Math.max(MIN_SCALE, Math.min(120, width / total));
    this.update();
    this.scroll.scrollLeft = 0;
  }

  toggleSnap() {
    this.snapping = !this.snapping;
    localStorage.setItem(SNAP_KEY, this.snapping ? 'on' : 'off');
  }

  update(): void {
    const rows = this.build();
    const total = duration(this.ctx.store.project);
    // bo‘sh loyihaga birinchi klip qo‘shilganda chiziqqa sig‘diriladi
    if (total && !this.fitted && this.scroll.clientWidth > 0) {
      this.fitted = true;
      this.scale = Math.max(MIN_SCALE, Math.min(120, (this.scroll.clientWidth - 60) / total));
      return this.update();
    }
    if (!total) this.fitted = false;
    const width = Math.max(this.scroll.clientWidth, total * this.scale + 200);

    const { project } = this.ctx.store;
    // yozuv yo‘lagi faqat yozuv bor paytda ko‘rinadi
    this.element.classList.toggle('with-titles', project.titles.length > 0);
    document.body.style.setProperty('--tl-extra', String(rows.filter((r) => r.cls === 'effect' || r.cls === 'sfx').length));
    document.body.style.setProperty('--tl-layers', String(project.layers.length));
    this.rows.replaceChildren(...rows.map((row) => this.label(row)));
    this.content.style.width = `${width}px`;
    const tracks = rows.map((row) => h('div', {
      class: `tl-track ${row.cls}${row.flags.hidden ? ' off' : ''}${row.flags.locked ? ' locked' : ''}`
        + (row.level !== undefined && this.drop === row.level ? ' drop' : ''),
      'data-track': row.key, ...(row.level !== undefined ? { 'data-level': row.level } : {}),
    }, row.items.length || !row.hint ? row.items : h('span', { class: 'tl-hint' }, row.hint)));
    this.content.replaceChildren(this.ruler(width), ...tracks, this.playhead);
    if (this.guide !== null) this.content.append(h('div', { class: 'tl-snap', style: `left:${this.guide * this.scale}px` }));
    // yangi qatlam ochiladigan joy
    if (this.drop === project.layers.length) this.content.querySelector('.tl-track.layer, .tl-track.main')?.classList.add('new-layer');
    this.movePlayhead();
    this.syncLabels();
  }

  private build(): Row[] {
    const { project } = this.ctx.store;
    const placed = place(project.clips);
    const audio = placeAudio(project, placed);
    const cues = placeCues(project, placed);
    const rows: Row[] = [];
    const flags = (key: keyof typeof project.tracks) => project.tracks[key] ?? {};

    const effects = project.effects ?? [];
    if (effects.length) {
      const spans = effects.map((e) => ({ start: e.start, end: e.start + e.duration }));
      rows.push({ key: 'effect', cls: 'effect', name: 'Effekt', icon: '✨', flags: flags('effect'), items: stacked(effects.map((e) => this.effectItem(e)), spans) });
    }
    if (project.titles.length) {
      const spans = project.titles.map((t) => ({ start: t.start, end: t.start + t.duration }));
      rows.push({ key: 'title', cls: 'title', name: 'Yozuv', icon: 'Aa', flags: flags('title'), items: stacked(project.titles.map((t) => this.titleItem(t)), spans) });
    }
    rows.push({ key: 'cue', cls: 'cue', name: 'Subtitr', icon: '💬', flags: flags('cue'), items: cues.map((c) => this.cueItem(c)) });
    // eng ustki qatlam tepada turadi
    for (let level = project.layers.length - 1; level >= 0; level--) {
      const layer = project.layers[level];
      rows.push({
        key: layer.id, cls: 'layer', name: 'Qatlam', icon: `${level + 1}`, flags: layer, level,
        items: project.overlays.filter((o) => o.layerId === layer.id).map((o) => this.overlayItem(o)),
      });
    }
    rows.push({
      key: 'main', cls: 'main', name: 'Video', icon: '🎬', flags: flags('main'),
      items: placed.flatMap((p) => this.clipItem(p)), hint: 'Video yoki rasm qo‘shing',
    });
    for (const [role, name, icon] of [['voice', 'Nutq', '🎤'], ['sfx', 'Tovush', '🔔'], ['music', 'Musiqa', '♫']] as const) {
      const own = audio.filter((a) => a.item.role === role);
      // tovush effektlari yo‘lagi faqat kerak bo‘lganda ko‘rinadi
      if (role === 'sfx' && !own.length) continue;
      rows.push({ key: role, cls: role, name, icon, flags: flags(role), items: stacked(own.map((a) => this.audioItem(a)), own) });
    }
    return rows;
  }

  private label(row: Row): HTMLElement {
    const toggle = (flag: 'hidden' | 'locked', icon: string, title: string) => h('button', {
      type: 'button', title, 'aria-label': `${row.name}: ${title}`, 'aria-pressed': String(!!row.flags[flag]), 'data-flag': flag,
      onclick: () => toggleTrack(this.ctx, row.key, flag),
    }, icon);
    const audio = row.cls === 'voice' || row.cls === 'music' || row.cls === 'sfx';
    return h('div', { class: `tl-label ${row.cls}`, 'data-track': row.key, title: row.level === undefined ? row.name : `${row.level + 1}-qatlam` },
      h('span', { class: 'icon', 'aria-hidden': 'true' }, row.icon),
      h('span', { class: 'text' }, row.name),
      toggle('hidden', audio ? (row.flags.hidden ? '🔇' : '🔊') : '👁',
        audio ? (row.flags.hidden ? 'Ovozni yoqish' : 'Ovozni o‘chirib turish') : (row.flags.hidden ? 'Ko‘rsatish' : 'Yashirish')),
      toggle('locked', row.flags.locked ? '🔒' : '🔓', row.flags.locked ? 'Qulfni ochish' : 'Qulflash'));
  }

  private syncLabels() {
    this.rows.style.transform = `translateY(${-this.scroll.scrollTop}px)`;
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
    const steps = [5 / FPS, 10 / FPS, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find((s) => s * this.scale >= 56) ?? 600;
    const ticks: HTMLElement[] = [];
    for (let i = 0; i * step * this.scale < width; i++) {
      const t = i * step;
      ticks.push(h('span', { style: `left:${t * this.scale}px` }, step < 0.5 ? timecode(t, FPS) : clock(t, step < 1)));
    }
    const ruler = h('div', { class: 'tl-ruler' }, ticks);
    // yetarlicha yaqinlashtirilganda har kadr chizig‘i ko‘rinadi
    const frame = this.scale / FPS;
    if (frame >= 5) {
      ruler.style.backgroundImage = `repeating-linear-gradient(90deg, var(--muted) 0 1px, transparent 1px ${frame}px)`;
      ruler.classList.add('frames');
    }
    for (const t of this.ctx.store.project.markers ?? []) {
      ruler.append(h('i', { class: 'tl-marker', style: `left:${t * this.scale}px` }));
    }
    return ruler;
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

  /** keyframe nuqtalari element ustida */
  private diamonds(keys: Keyframe[] | undefined): HTMLElement[] {
    return (keys ?? []).map((k) => h('i', { class: 'tl-key', style: `left:${k.at * this.scale}px` }));
  }

  private effectItem(e: Effect): HTMLElement {
    return h('div', {
      class: `tl-item effect${this.selected('effect', e.id)}`, style: this.box(e.start, e.start + e.duration),
      'data-kind': 'effect', 'data-id': e.id, title: effectLabel(e.type),
    }, h('span', { class: 'name' }, effectLabel(e.type)), this.handles());
  }

  private clipItem(p: Placed): HTMLElement[] {
    const asset = this.ctx.store.project.assets.find((a) => a.id === p.clip.assetId);
    const thumb = asset && this.ctx.media.get(asset.id)?.thumbnail;
    const item = h('div', {
      class: `tl-item clip${this.selected('clip', p.clip.id)}`,
      style: `${this.box(p.start, p.end)}${thumb ? `;background-image:url("${thumb}")` : ''}`,
      'data-kind': 'clip', 'data-id': p.clip.id, title: asset?.name ?? '',
    },
    h('span', { class: 'name' }, `${p.clip.freeze ? '❄ ' : ''}${asset?.name ?? '—'}`),
    h('span', { class: 'len' }, `${speedMark(p.clip)}${p.clip.duration.toFixed(1)}s`),
    this.diamonds(p.clip.keys),
    this.handles());
    if (!p.overlap) return [item];
    const mark = h('div', {
      class: 'tl-transition', style: `left:${p.start * this.scale}px;width:${Math.max(10, p.overlap * this.scale)}px`,
      'data-kind': 'clip', 'data-id': p.clip.id, title: 'O‘tish',
    }, '⧓');
    return [item, mark];
  }

  private overlayItem(o: Overlay): HTMLElement {
    const asset = o.assetId ? this.ctx.store.project.assets.find((a) => a.id === o.assetId) : undefined;
    const thumb = asset && this.ctx.media.get(asset.id)?.thumbnail;
    const name = o.sticker ? (sticker(o.sticker)?.label ?? 'Stiker') : (asset?.name ?? '—');
    let mark: HTMLCanvasElement | null = null;
    const image = o.sticker ? stickerImage(o.sticker) : null;
    if (image) {
      mark = h('canvas', { class: 'mark', width: 48, height: 48 });
      const fit = 48 / Math.max(image.width, image.height);
      mark.getContext('2d')!.drawImage(image, (48 - image.width * fit) / 2, (48 - image.height * fit) / 2, image.width * fit, image.height * fit);
    }
    return h('div', {
      class: `tl-item overlay ${o.sticker ? 'sticker' : (asset?.kind ?? '')}${this.selected('overlay', o.id)}`,
      style: `${this.box(o.start, o.start + o.duration)}${thumb ? `;background-image:url("${thumb}")` : ''}`,
      'data-kind': 'overlay', 'data-id': o.id, title: name,
    }, mark, h('span', { class: 'name' }, name), this.diamonds(o.keys), this.handles());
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

  /** kursorni kadr chegarasiga qo‘yadi */
  private seek(clientX: number) {
    this.ctx.player.seek(toFrame(Math.max(0, this.timeAt(clientX))));
  }

  /** sudrash magniti: element chetlari, klip chegaralari va kursor */
  private targets(skip: string): number[] {
    return [...edgesOf(this.ctx.store.project, skip), this.ctx.player.time];
  }

  /**
   * `points` — sudralayotgan elementning chetlari. Ulardan biri nishonga yaqin kelsa,
   * qancha surish kerakligini qaytaradi va chiziqni ko‘rsatadi.
   */
  private pull(points: number[], targets: number[]): number {
    this.guide = null;
    if (!this.snapping) return 0;
    let shift = 0;
    let distance = 8 / this.scale;
    for (const point of points) {
      for (const target of targets) {
        if (Math.abs(target - point) >= distance) continue;
        distance = Math.abs(target - point);
        shift = target - point;
        this.guide = target;
      }
    }
    return shift;
  }

  /** elementni ko‘chirishda boshi va oxiri magnitlanadi; natija kadrga yaxlitlanadi */
  private moved(start: number, length: number, targets: number[]): number {
    const shift = this.pull([start, start + length], targets);
    return Math.max(0, this.guide === null ? toFrame(start) : start + shift);
  }

  private edgeAt(t: number, targets: number[]): number {
    const shift = this.pull([t], targets);
    return this.guide === null ? toFrame(t) : t + shift;
  }

  private release() {
    this.guide = null;
    this.drop = null;
  }

  /** Qaytgan funksiya sudrashni `up` chaqirmasdan bekor qiladi. */
  private drag(start: PointerEvent, move: (e: PointerEvent) => void, up: (e: PointerEvent) => void): () => void {
    // barmoq titrashi tahrir deb hisoblanmasin
    let slop = start.pointerType === 'mouse' ? 0 : 6;
    const moved = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId || Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < slop) return;
      slop = 0;
      move(e);
    };
    const remove = () => {
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      this.release();
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      const { drop } = this;
      remove();
      this.drop = drop;
      up(e);
      this.drop = null;
      this.update();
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
      const scrub = (ev: PointerEvent) => this.seek(ev.clientX);
      if (!target.closest('.tl-ruler') && this.ctx.selection) this.ctx.select(null);
      scrub(e);
      this.drag(e, scrub, () => {});
      return;
    }
    e.preventDefault();
    const edge = target.classList.contains('handle') ? (target.classList.contains('start') ? 'start' : 'end') : null;
    this.edit(e, item, edge);
  }

  private ref(item: HTMLElement): Selection {
    return { kind: item.dataset.kind as Selection['kind'], id: item.dataset.id! };
  }

  /** Elementni tanlaydi va sudrashni boshlaydi. */
  private edit(e: PointerEvent, item: HTMLElement, edge: 'start' | 'end' | null): () => void {
    const ref = this.ref(item);
    if (isLocked(this.ctx.store.project, ref)) {
      this.ctx.toast('Qatlam qulflangan — avval qulfni oching.', true);
      return () => {};
    }
    this.ctx.select(ref);
    if (ref.kind === 'clip') return this.dragClip(e, ref.id, edge);
    if (ref.kind === 'overlay') return this.dragOverlay(e, ref.id, edge);
    if (ref.kind === 'audio') return this.dragAudio(e, ref.id, edge);
    if (ref.kind === 'title' || ref.kind === 'effect') return this.dragTimed(e, ref.kind, ref.id, edge);
    return this.dragCue(e, ref.id);
  }

  /** Barmoq bilan bir marta bosish: tanlash yoki kursorni qo‘yish. */
  private tap(target: HTMLElement, clientX: number) {
    const item = target.closest<HTMLElement>('[data-kind]');
    const ref = item && this.ref(item);
    if (!ref || isLocked(this.ctx.store.project, ref)) {
      if (!target.closest('.tl-ruler') && this.ctx.selection) this.ctx.select(null);
      this.seek(clientX);
      return;
    }
    this.ctx.select(ref);
    if (ref.kind !== 'cue') return;
    const { project } = this.ctx.store;
    const found = placeCues(project, place(project.clips)).find((c) => c.cue.id === ref.id);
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
      const end = place(store.project.clips).find((p) => p.clip.id === id)!.end;
      const targets = this.targets(id);
      return this.drag(e, (ev) => {
        let delta = toFrame((ev.clientX - x0) / this.scale);
        // o‘ng chet magnitlanadi; chapdan kesilganda klip joyida qoladi
        if (edge === 'end') delta = this.edgeAt(end + delta, targets) - end;
        trimClip(clip, original, asset, edge, delta);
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

  /** ko‘rsatkich qaysi qatlam ustida turgani (pastdan 0; qatlamlar soni — yangi qatlam) */
  private levelAt(clientY: number, own: number): number {
    const rows = [...this.content.querySelectorAll<HTMLElement>('.tl-track.layer')];
    const found = rows.find((row) => {
      const box = row.getBoundingClientRect();
      return clientY >= box.top && clientY < box.bottom;
    });
    if (found) return Number(found.dataset.level);
    if (!rows.length) return own;
    if (clientY < rows[0].getBoundingClientRect().top) return this.ctx.store.project.layers.length;
    return 0;
  }

  private dragOverlay(e: PointerEvent, id: string, edge: 'start' | 'end' | null): () => void {
    const { store } = this.ctx;
    const item = store.project.overlays.find((o) => o.id === id);
    if (!item) return () => {};
    const asset = item.assetId ? store.project.assets.find((a) => a.id === item.assetId) : undefined;
    const video = asset?.kind === 'video';
    const original = { start: item.start, duration: item.duration, in: item.in };
    const end = original.start + original.duration;
    const level = store.project.layers.findIndex((l) => l.id === item.layerId);
    // chetidan cho‘zilganda qo‘shni elementlar ustiga chiqmaydi
    const others = store.project.overlays.filter((o) => o.id !== id && o.layerId === item.layerId);
    const floor = Math.max(0, ...others.map((o) => o.start + o.duration).filter((x) => x <= original.start + 1e-4));
    const ceiling = Math.min(Infinity, ...others.map((o) => o.start).filter((x) => x >= end - 1e-4));
    const targets = this.targets(id);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;

    return this.drag(e, (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = true;
      const delta = (ev.clientX - x0) / this.scale;
      if (!edge) {
        item.start = this.moved(original.start + delta, original.duration, targets);
        this.drop = this.levelAt(ev.clientY, level);
      } else if (edge === 'end') {
        const max = Math.min(ceiling, video ? original.start + asset.duration - original.in : Infinity);
        item.duration = Math.max(MIN_CLIP, Math.min(max, this.edgeAt(end + delta, targets)) - original.start);
      } else {
        const min = Math.max(floor, video ? original.start - original.in : 0);
        item.start = Math.max(min, Math.min(end - MIN_CLIP, this.edgeAt(original.start + delta, targets)));
        item.duration = end - item.start;
        if (video) item.in = original.in + (item.start - original.start);
      }
      store.preview();
    }, () => {
      if (!moved) return;
      if (!edge) {
        moveOverlay(store.project, id, item.start, this.drop ?? level);
        pruneLayers(store.project);
      }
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
    const targets = this.targets(id);
    let moved = false;

    const setStart = (t: number) => {
      // AI ovoz ostidagi klipga bog‘lanadi, musiqa vaqt chizig‘ida erkin turadi
      const host = item.role === 'voice' ? anchorAt(placed, t) : null;
      // tovush effekti ham vaqt chizig‘ida erkin turadi
      item.anchor = host?.anchor ?? null;
      item.start = host ? host.at(t) : t;
    };

    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = (ev.clientX - x0) / this.scale;
      if (!edge) setStart(this.moved(found.start + delta, found.end - found.start, targets));
      else if (edge === 'end') {
        const max = item.loop ? 3600 : asset.duration - original.in;
        const length = this.edgeAt(found.end + delta, targets) - found.start;
        item.loop = false;
        item.duration = Math.max(MIN_CLIP, Math.min(asset.duration - original.in, max, length));
      } else {
        const d = Math.max(-original.in, -found.start, Math.min(original.duration - MIN_CLIP, this.edgeAt(found.start + delta, targets) - found.start));
        item.in = original.in + d;
        item.duration = original.duration - d;
        setStart(found.start + d);
      }
      store.preview();
    }, () => moved && store.commit());
  }

  /** yozuv va effekt: vaqt chizig‘ida erkin turadigan elementlar */
  private dragTimed(e: PointerEvent, kind: 'title' | 'effect', id: string, edge: 'start' | 'end' | null): () => void {
    const { store } = this.ctx;
    const list: { id: string; start: number; duration: number }[] = kind === 'title' ? store.project.titles : (store.project.effects ?? []);
    const item = list.find((t) => t.id === id);
    if (!item) return () => {};
    const original = { ...item };
    const end = original.start + original.duration;
    const x0 = e.clientX;
    const targets = this.targets(id);
    let moved = false;
    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = (ev.clientX - x0) / this.scale;
      if (!edge) item.start = this.moved(original.start + delta, original.duration, targets);
      else if (edge === 'end') item.duration = Math.max(0.2, this.edgeAt(end + delta, targets) - original.start);
      else {
        item.start = Math.max(0, Math.min(end - 0.2, this.edgeAt(original.start + delta, targets)));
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
    const targets = this.targets(id);
    let moved = false;
    return this.drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const delta = this.moved(found.start + (ev.clientX - x0) / this.scale, found.end - found.start, targets) - found.start;
      const host = anchorAt(placed, found.start + delta);
      cue.anchor = host.anchor;
      cue.words = original.map((w) => {
        const [start, end] = [host.at(w.start + delta), host.at(w.end + delta)].sort((a, b) => a - b);
        return { text: w.text, start, end };
      });
      store.preview();
    }, () => {
      if (moved) store.commit();
      else this.ctx.player.seek(found.start);
    });
  }
}

function speedMark(clip: Clip): string {
  if (!clip.speed) return '';
  const mark = clip.speed.curve ? '〰' : clip.speed.rate !== 1 ? `${clip.speed.rate}x` : '';
  return `${clip.speed.reverse ? '⏪' : ''}${mark}${mark || clip.speed.reverse ? ' · ' : ''}`;
}
