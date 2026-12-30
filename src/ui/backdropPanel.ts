/**
 * «Fon» bo‘limi: fonlar kutubxonasi (toifa va qidiruv), kadr formati, fon sozlamalari va
 * personaj joyi. Personajni ko‘rish oynasining o‘zida ham surish va kattalashtirish mumkin.
 */
import {
  BLUR_MAX, clampPlacement, defaultBackdrop, placementOf, SCALE_MAX, SCALE_MIN, SHIFT_MAX,
} from '../backdrop/layout';
import {
  catalog, findBackground, isTall, missing, prepareBackdrop, thumbFor, UPLOADED, type Background, type Catalog,
} from '../backdrop/library';
import { clipsAt, place } from '../core/timeline';
import type { Aspect, Backdrop, Placement } from '../core/types';
import { GENERATED } from '../features/script';
import { hasFace } from '../face/face';
import type { Ctx, Panel } from './context';
import { button, h, pickFiles, slider } from './dom';
import { icon } from './icons';

const FORMATS: readonly (readonly [Aspect, string])[] = [['9:16', '1080×1920'], ['16:9', '1920×1080']];
/** «Mening» — yuklangan rasmlar; toifa nomlari bilan to‘qnashmasin */
const OWN = ':own';

const percent = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
const warmth = (v: number) => (v ? `${v > 0 ? 'issiq' : 'sovuq'} ${percent(Math.abs(v))}` : 'asl');
/** «o‘», «g‘» turli tirnoq bilan yozilsa ham topilsin */
const plain = (s: string) => s.toLocaleLowerCase().replace(/[‘’ʻʼ'`]/g, '').trim();

interface Item {
  id: string;
  name: string;
  category: string;
  thumb: string | undefined;
}

export class BackdropPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private data: Catalog = { categories: [], backgrounds: [] };
  /** eski loyihadagi, galereyada yo‘q fon */
  private extra: Background | null = null;
  /** «Fonsiz»dan qaytilganda oldingi sozlama va joylashuv tiklanadi */
  private last: Backdrop | null = null;
  private category = '';
  /** qidiruv maydoni bitta: yozayotganda fokus yo‘qolmasin */
  private search = h('input', { type: 'text', id: 'backdropSearch', placeholder: 'Fon qidirish', 'aria-label': 'Fon qidirish', autocomplete: 'off' });
  private formats = h('div', { class: 'formats', role: 'group', 'aria-label': 'Format' });
  private actions = h('div', { class: 'backdrop-actions' });
  private notice = h('div', { class: 'backdrop-notice' });
  private chips = h('div', { class: 'backdrop-filter', role: 'group', 'aria-label': 'Toifa' });
  private grid = h('div', { class: 'backdrops', role: 'group', 'aria-label': 'Fonlar' });
  private empty = h('p', { class: 'hint' });
  private tuning = h('div', { class: 'backdrop-settings' });
  /** to‘r nimadan chizilgan: o‘zgarmasa kartalar qayta yaratilmaydi */
  private drawn = '';

  constructor(private ctx: Ctx) {
    this.element.append(
      h('h3', { class: 'formats-title' }, 'Format'), this.formats,
      h('h3', { class: 'backdrops-title' }, 'Fonlar'), this.actions, this.notice,
      h('label', { class: 'search' }, icon('search', 16), this.search),
      this.chips, this.grid, this.empty, this.tuning,
    );
    this.search.addEventListener('input', () => this.fill());
    void catalog().then((data) => {
      this.data = data;
      if (!this.element.hidden) this.update();
    });
    this.bindDrag();
  }

  update() {
    const { store } = this.ctx;
    const { project } = store;
    const backdrop = project.backdrop ?? null;

    this.formats.replaceChildren(...FORMATS.map(([aspect, size]) =>
      button([h('b', {}, aspect), h('small', {}, size)], () => store.update((p) => (p.aspect = aspect)), {
        class: project.aspect === aspect ? 'on' : '', 'data-format': aspect, 'aria-pressed': String(project.aspect === aspect),
      })));
    this.actions.replaceChildren(
      button([icon('x', 16), 'Fonsiz'], () => this.choose(null), {
        class: backdrop ? '' : 'on', 'data-backdrop': 'none', 'aria-pressed': String(!backdrop),
      }),
      button([icon('upload', 16), 'O‘z rasmimni yuklash'], () => void this.upload(), { id: 'backdropUpload' }),
    );
    this.fill();
    this.findOld(backdrop);
    this.warn(backdrop);
    this.tuning.replaceChildren(...(backdrop ? this.settings(backdrop) : [
      h('p', { class: 'hint' }, 'Fon tanlang: personaj rasmdan o‘zi ajratiladi va shu fon ustiga qo‘yiladi.'),
    ]));
  }

  /** toifa va qidiruvga mos kartalar */
  private fill() {
    const { store, media } = this.ctx;
    const { project } = store;
    const tall = isTall(project.aspect);
    const uploaded = project.assets.filter((a) => a.backdrop);
    if (this.category === OWN && !uploaded.length) this.category = '';

    const builtin: Item[] = [...(this.extra ? [this.extra] : []), ...this.data.backgrounds]
      .map((b) => ({ id: b.id, name: b.name, category: b.category, thumb: thumbFor(b, project.aspect) }));
    const own: Item[] = uploaded.map((a) => ({
      id: UPLOADED + a.id, name: a.name, category: OWN, thumb: media.get(a.id)?.thumbnail,
    }));
    const wanted = plain(this.search.value);
    const shown = [...own, ...builtin].filter((b) =>
      (!this.category || b.category === this.category) && (!wanted || plain(b.name).includes(wanted)));

    const chip = (value: string, label: string) => button(label, () => {
      this.category = value;
      this.fill();
    }, { class: this.category === value ? 'on' : '', 'data-category': value, 'aria-pressed': String(this.category === value) });
    this.chips.replaceChildren(
      chip('', 'Hammasi'),
      ...this.data.categories.map((c) => chip(c, c)),
      ...(uploaded.length ? [chip(OWN, 'Mening')] : []),
    );

    const key = JSON.stringify([tall, shown.map((b) => [b.id, b.name, !!b.thumb])]);
    if (key !== this.drawn) {
      this.drawn = key;
      this.grid.classList.toggle('tall', tall);
      this.grid.replaceChildren(...shown.map((b) => this.card(b)));
    }
    const selected = project.backdrop?.id;
    for (const card of this.grid.children) {
      const on = (card as HTMLElement).dataset.backdrop === selected;
      card.classList.toggle('on', on);
      card.setAttribute('aria-pressed', String(on));
    }
    this.empty.textContent = shown.length || !this.data.backgrounds.length ? '' : 'Bunday nomli fon yo‘q.';
    this.empty.hidden = !this.empty.textContent;
  }

  private card(b: Item): HTMLButtonElement {
    // rasm topilmasa kartada gradient qoladi
    const picture = b.thumb
      ? h('img', { src: b.thumb, alt: '', loading: 'lazy', onError: (e: Event) => (e.target as Element).remove() })
      : null;
    return button([h('i', {}, picture), h('span', {}, b.name)], () => this.choose(b.id), {
      class: 'backdrop-card', title: b.name, 'data-backdrop': b.id,
    });
  }

  /** saqlangan loyihadagi fon yangi ro‘yxatda bo‘lmasa, eskisidan topib to‘rga qo‘shiladi */
  private findOld(backdrop: Backdrop | null) {
    const id = backdrop?.id;
    if (!id || id.startsWith(UPLOADED) || !this.data.backgrounds.length) return;
    if (this.extra?.id === id || this.data.backgrounds.some((b) => b.id === id)) return;
    void findBackground(id).then((found) => {
      if (!found || this.extra === found) return;
      this.extra = found;
      this.fill();
    });
  }

  private warn(backdrop: Backdrop | null) {
    const { store, media } = this.ctx;
    const { project } = store;
    const shown = project.clips.some((c) => {
      const asset = project.assets.find((a) => a.id === c.assetId);
      return asset?.kind === 'image' && (hasFace(asset.face) || !!media.get(asset.id)?.transparent || GENERATED.test(asset.name));
    });
    const lines: string[] = [];
    if (backdrop && !shown) {
      lines.push('⚠ Fon yuzli rasm yoki shaffof PNG klip ortida ko‘rinadi. Personajni «Qahramonlar» bo‘limidan qo‘shing.');
    }
    if (backdrop && missing(backdrop.id, project.aspect)) {
      lines.push('⚠ Fon rasmi yuklanmadi. Internetni tekshirib, fonni qayta tanlang.');
    }
    this.notice.replaceChildren(...lines.map((text) => h('p', { class: 'warn', role: 'alert' }, text)));
  }

  private settings(backdrop: Backdrop): HTMLElement[] {
    const { store } = this.ctx;
    const { project } = store;
    const at = placementOf(backdrop, project.aspect);
    const commit = () => store.commit();
    const tune = (key: 'blur' | 'brightness' | 'temperature') => (v: number) => {
      if (!store.project.backdrop) return;
      store.project.backdrop[key] = v;
      store.preview();
    };
    const move = (key: keyof Placement) => (v: number) => {
      this.move({ [key]: v });
      store.preview();
    };
    return [
      h('h3', {}, 'Fon sozlamalari'),
      slider('Fon xiraligi', backdrop.blur, {
        min: 0, max: BLUR_MAX, step: 1, reset: 0, format: (v) => `${v} px`, input: tune('blur'), change: commit,
      }),
      slider('Fon yorqinligi', backdrop.brightness, {
        min: -0.5, max: 0.5, step: 0.01, reset: 0, format: signed, input: tune('brightness'), change: commit,
      }),
      slider('Rang harorati', backdrop.temperature, {
        min: -1, max: 1, step: 0.05, reset: 0, format: warmth, input: tune('temperature'), change: commit,
      }),
      h('h3', {}, `Personaj joyi · ${project.aspect}`),
      h('p', { class: 'hint' }, 'Ko‘rish oynasida suring; g‘ildirak yoki ikki barmoq bilan kattalashtiring. Har format uchun alohida saqlanadi.'),
      slider('Kattaligi', at.scale, {
        min: SCALE_MIN, max: SCALE_MAX, step: 0.01, reset: 1, format: percent, input: move('scale'), change: commit,
      }),
      slider('Chapga – o‘ngga', at.x, {
        min: -SHIFT_MAX, max: SHIFT_MAX, step: 0.01, reset: 0, format: signed, input: move('x'), change: commit,
      }),
      slider('Yuqoriga – pastga', at.y, {
        min: -SHIFT_MAX, max: SHIFT_MAX, step: 0.01, reset: 0, format: signed, input: move('y'), change: commit,
      }),
      button('↺ Joyini tiklash', () => store.update((p) => delete p.backdrop?.place[p.aspect]), { class: 'wide', id: 'backdropReset' }),
    ];
  }

  private choose(id: string | null) {
    this.ctx.store.update((p) => {
      if (id === null) {
        this.last = p.backdrop ?? this.last;
        p.backdrop = null;
      } else if (p.backdrop) p.backdrop.id = id;
      else p.backdrop = this.last ? { ...structuredClone(this.last), id } : defaultBackdrop(id);
    });
    // katta rasm shu yerda yuklanadi; ochilmasa panelda aytiladi
    if (id !== null) void prepareBackdrop(this.ctx.store.project, this.ctx.media).then(() => this.warn(this.ctx.store.project.backdrop ?? null), () => {});
  }

  private async upload() {
    const files = await pickFiles('image/*');
    if (!files.length) return;
    const [asset] = await this.ctx.importFiles(files, false, { faces: false, backdrop: true });
    if (asset?.kind === 'image') this.choose(UPLOADED + asset.id);
  }

  private move(change: Partial<Placement>) {
    const { project } = this.ctx.store;
    const { backdrop, aspect } = project;
    if (backdrop) backdrop.place[aspect] = clampPlacement({ ...placementOf(backdrop, aspect), ...change });
  }

  /** Sichqoncha yoki barmoq bilan surish, g‘ildirak va ikki barmoq bilan kattalashtirish. */
  private bindDrag() {
    const screen = document.querySelector<HTMLElement>('#screen')!;
    const canvas = document.querySelector<HTMLCanvasElement>('#preview')!;
    const pointers = new Map<number, { x: number; y: number }>();
    let from: { at: Placement; x: number; y: number; spread: number } | null = null;
    let wheelTimer = 0;

    /** kursor ostidagi kadrda surib bo‘ladigan personaj bormi */
    const movable = () => {
      const { project } = this.ctx.store;
      return !!project.backdrop
        && clipsAt(place(project.clips), this.ctx.player.time).some((p) => !!this.ctx.media.get(p.clip.assetId)?.cut);
    };
    const gesture = () => {
      const [a, b] = [...pointers.values()];
      return b
        ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(b.x - a.x, b.y - a.y) }
        : { x: a.x, y: a.y, spread: 0 };
    };
    // barmoqlar soni o‘zgarsa, hisob joriy joydan qayta boshlanadi
    const restart = () => {
      const { project } = this.ctx.store;
      from = pointers.size && project.backdrop ? { at: placementOf(project.backdrop, project.aspect), ...gesture() } : null;
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button || !movable()) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      restart();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) {
        canvas.style.cursor = movable() ? 'grab' : '';
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!from) return;
      const now = gesture();
      const size = canvas.getBoundingClientRect();
      canvas.style.cursor = 'grabbing';
      this.move({
        x: from.at.x + (now.x - from.x) / size.width,
        y: from.at.y + (now.y - from.y) / size.height,
        scale: from.spread ? (from.at.scale * now.spread) / from.spread : from.at.scale,
      });
      this.ctx.store.preview();
    });
    const release = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      restart();
      if (pointers.size) return;
      canvas.style.cursor = 'grab';
      this.ctx.store.commit();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', (e) => {
      const { project } = this.ctx.store;
      if (!movable() || !project.backdrop) return;
      e.preventDefault();
      this.move({ scale: placementOf(project.backdrop, project.aspect).scale * Math.exp(-e.deltaY * 0.001) });
      this.ctx.store.preview();
      clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => this.ctx.store.commit(), 300);
    }, { passive: false });

    this.ctx.store.subscribe(() => screen.classList.toggle('movable', !!this.ctx.store.project.backdrop));
  }
}
