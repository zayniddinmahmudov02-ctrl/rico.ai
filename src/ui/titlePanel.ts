/** «Yozuv» bo‘limi: kadr ustidagi katta yozuv va narx yorlig‘i. */
import { duration } from '../core/timeline';
import { uid, type FontId, type TextAnimation, type Title } from '../core/types';
import { FONTS } from '../render/fonts';
import { ANIMATIONS } from '../render/overlay';
import type { Ctx, Panel } from './context';
import { button, clock, field, h, select, slider } from './dom';

const STYLES: readonly (readonly [Title['style'], string])[] = [['text', 'Katta yozuv'], ['badge', 'Yorliq (narx uchun)']];
const percent = (v: number) => `${Math.round(v * 100)}%`;

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export class TitlePanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private list = h('div', { class: 'list' });
  private editor = h('div', { class: 'title-editor' });
  /** tahrirlagich qaysi yozuv uchun qurilgan */
  private shown = '';
  /** maydonlarni yozuv qiymatiga keltiradi (yozilayotgan maydonga tegmaydi) */
  private syncs: ((title: Title) => void)[] = [];

  constructor(private ctx: Ctx) {
    this.element.append(
      button('＋ Yozuv qo‘shish', () => this.add(), { class: 'primary wide', id: 'addTitle' }),
      h('p', { class: 'hint' }, 'Katta yozuv yoki narx yorlig‘i. Matn, rang, joy va vaqtni o‘zingiz belgilaysiz.'),
      this.list,
      this.editor,
    );
  }

  update() {
    const current = this.current();
    this.list.replaceChildren(...[...this.ctx.store.project.titles].sort((a, b) => a.start - b.start).map((title) =>
      h('div', { class: `title-row${title === current ? ' on' : ''}` },
        button(`${clock(title.start)} · ${title.text.split('\n')[0] || '(bo‘sh)'}`, () => this.open(title), { class: 'name' }),
        button('×', () => this.remove(title.id), { title: 'O‘chirish' }))));
    // maydonlar qayta qurilmaydi: aks holda keyingi maydonga o‘tganda fokus yo‘qoladi
    if ((current?.id ?? '') !== this.shown) {
      this.shown = current?.id ?? '';
      this.syncs = [];
      this.editor.replaceChildren(...(current ? this.build(current) : []));
    }
    if (current) for (const sync of this.syncs) sync(current);
  }

  private current(): Title | undefined {
    const { store, selection } = this.ctx;
    return selection?.kind === 'title' ? store.project.titles.find((t) => t.id === selection.id) : undefined;
  }

  private build(initial: Title): Node[] {
    const { store, player } = this.ctx;
    const done = () => store.commit();
    // bekor qilishdan keyin loyiha nusxasi almashadi: yozuv har safar qaytadan olinadi
    const change = (apply: (title: Title) => void) => {
      const title = store.project.titles.find((t) => t.id === initial.id);
      if (!title) return;
      apply(title);
      store.preview();
    };
    const sync = <T extends Control>(control: T, value: (title: Title) => string): T => {
      this.syncs.push((title) => {
        if (document.activeElement !== control) control.value = value(title);
      });
      return control;
    };

    const text = sync(h('textarea', { rows: 2, id: 'titleText', 'aria-label': 'Yozuv matni' }), (t) => t.text);
    text.addEventListener('input', () => change((t) => (t.text = text.value)));
    text.addEventListener('change', done);

    const look = sync(select(STYLES, initial.style, (v) => { change((t) => (t.style = v)); done(); }, { id: 'titleStyle' }), (t) => t.style);

    const color = (label: string, key: 'color' | 'background', id: string) => {
      const input = sync(h('input', { type: 'color', id }), (t) => t[key]);
      input.addEventListener('input', () => change((t) => (t[key] = input.value)));
      input.addEventListener('change', done);
      return h('label', { class: 'check' }, input, label);
    };

    const place = (label: string, key: 'x' | 'y' | 'size', min: number, max: number, reset: number) => {
      const element = slider(label, initial[key], {
        min, max, step: 0.01, reset, format: percent,
        input: (v) => change((t) => (t[key] = v)), change: done,
      });
      const input = element.querySelector('input')!;
      const output = element.querySelector('output')!;
      this.syncs.push((title) => {
        input.value = String(title[key]);
        output.textContent = percent(title[key]);
      });
      return element;
    };

    const time = (label: string, key: 'start' | 'duration', min: number, id: string) => {
      const input = sync(h('input', { type: 'number', min: String(min), step: '0.1', id }), (t) => t[key].toFixed(1));
      input.addEventListener('change', () => {
        const value = Number(input.value);
        if (input.value !== '' && Number.isFinite(value)) change((t) => (t[key] = Math.max(min, value)));
        done();
      });
      return field(label, input);
    };

    const font = sync(select(Object.entries(FONTS).map(([id, f]) => [id as FontId, f.label] as const), initial.font ?? 'tizim', (v) => {
      change((t) => (t.font = v));
      done();
    }, { id: 'titleFont' }), (t) => t.font ?? 'tizim');

    const animation = (label: string, key: 'animIn' | 'animOut', id: string) => field(label, sync(
      select<TextAnimation>(ANIMATIONS, initial[key] ?? 'none', (v) => {
        change((t) => (t[key] = v));
        done();
        // yozuv boshidan yoki oxiridan ko‘rsatiladi
        const title = store.project.titles.find((t) => t.id === initial.id);
        if (title) player.seek(key === 'animIn' ? title.start + 0.01 : Math.max(title.start, title.start + title.duration - 0.6));
        if (v !== 'none') void player.play();
      }, { id }), (t) => t[key] ?? 'none'));

    const effect = (label: string, key: 'outline' | 'shadow' | 'arc' | 'rotation', min: number, max: number, step: number, reset: number, format: (v: number) => string) => {
      const element = slider(label, initial[key] ?? reset, {
        min, max, step, reset, format,
        input: (v) => change((t) => (t[key] = v)), change: done,
      });
      const input = element.querySelector('input')!;
      const output = element.querySelector('output')!;
      input.id = `title-${key}`;
      this.syncs.push((title) => {
        input.value = String(title[key] ?? reset);
        output.textContent = format(title[key] ?? reset);
      });
      return element;
    };

    return [
      h('h3', {}, 'Tanlangan yozuv'),
      text,
      field('Shrift', font),
      field('Ko‘rinish', look),
      color('Matn rangi', 'color', 'titleColor'),
      color('Fon / hoshiya rangi', 'background', 'titleBackground'),
      place('Chapdan o‘ngga', 'x', 0, 1, 0.5),
      place('Yuqoridan pastga', 'y', 0, 1, 0.22),
      place('O‘lcham', 'size', 0.4, 2.5, 1),
      effect('Burish', 'rotation', -180, 180, 1, 0, (v) => `${Math.round(v)}°`),
      effect('Kontur', 'outline', 0, 3, 0.1, 1, percent),
      effect('Soya', 'shadow', 0, 3, 0.1, 1, percent),
      effect('Yoy shaklida egish', 'arc', -1, 1, 0.05, 0, percent),
      animation('Kirish animatsiyasi', 'animIn', 'titleIn'),
      animation('Chiqish animatsiyasi', 'animOut', 'titleOut'),
      time('Boshlanishi, s', 'start', 0, 'titleStart'),
      time('Davomiyligi, s', 'duration', 0.2, 'titleDuration'),
      button('Kursor turgan joydan boshlash', () => { change((t) => (t.start = Math.round(player.time * 10) / 10)); done(); }, { class: 'wide' }),
    ];
  }

  private open(title: Title) {
    this.ctx.select({ kind: 'title', id: title.id });
    this.ctx.player.seek(title.start + 0.01);
  }

  private remove(id: string) {
    if (this.ctx.selection?.id === id) this.ctx.select(null);
    this.ctx.store.update((p) => (p.titles = p.titles.filter((t) => t.id !== id)));
  }

  private add() {
    const { store, player } = this.ctx;
    const total = duration(store.project);
    const start = Math.round(Math.max(0, Math.min(player.time, total - 0.5)) * 10) / 10;
    const title: Title = {
      id: uid(), text: 'Matn', style: 'text', color: '#ffffff', background: '#d81e3a',
      x: 0.5, y: 0.22, size: 1, start, duration: total ? Math.max(0.5, Math.min(3, total - start)) : 3,
    };
    store.update((p) => p.titles.push(title));
    this.open(title);
  }
}
