/** «Shablon» bo‘limi: o‘z shablonlarimiz va muqova (thumbnail). */
import { exportFrame } from '../export/export';
import { duration } from '../core/timeline';
import { uid, type Title } from '../core/types';
import { addAsset } from '../features/edit';
import { renderMusic, STYLES } from '../features/music';
import { applyTemplate, TEMPLATES, type Template } from '../features/templates';
import { encodeWav, SR } from '../media/decode';
import type { Ctx, Panel } from './context';
import { button, checkbox, download, h } from './dom';

export class TemplatePanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private withMusic = true;
  /** shablon qo‘shgan yozuv va stikerlar: qayta qo‘llanganda almashtiriladi */
  private added = new Set<string>();
  private cover = '';

  constructor(private ctx: Ctx) {}

  update() {
    const { store } = this.ctx;
    const empty = !duration(store.project);
    this.element.replaceChildren(
      h('h3', {}, 'Shablonlar'),
      h('div', { class: 'templates' }, TEMPLATES.map((t) => button(h('span', {}, h('b', {}, t.label), h('br'), h('small', {}, `${t.aspect} · ${t.hint}`)),
        () => void this.apply(t), { 'data-template': t.id }))),
      checkbox('Shablon musiqasi ham qo‘shilsin', this.withMusic, (v) => (this.withMusic = v)),
      h('p', { class: 'hint' }, 'Shablon kadr nisbati, yozuvlar, stiker, o‘tish va rangni qo‘yadi; videolaringiz o‘zgarmaydi. Yozuvlarni bosib matnini almashtiring. Bekor qilish — Ctrl+Z.'),
      h('h3', {}, 'Muqova (thumbnail)'),
      button('🖼 Kursordagi kadrdan muqova', () => void this.makeCover(), { class: 'wide', id: 'makeCover', disabled: empty }),
      button('Aa Muqovaga sarlavha qo‘shish', () => this.headline(), { class: 'wide', id: 'coverTitle', disabled: empty }),
      h('p', { class: 'hint' }, 'Muqova — kursordagi kadr, yozuv va stikerlari bilan, 1080p PNG.'),
    );
  }

  private async apply(template: Template) {
    const { store, player } = this.ctx;
    player.pause();
    this.ctx.select(null);
    store.update((p) => applyTemplate(p, template.id, this.added));
    if (this.withMusic) await this.music(template.music);
    player.seek(0);
    this.ctx.toast(`Shablon qo‘llandi: ${template.label}`);
  }

  private async music(id: string) {
    const style = STYLES.find((s) => s.id === id);
    const { store, media } = this.ctx;
    // foydalanuvchining o‘z musiqasi almashtirilmaydi
    const own = store.project.audio.filter((a) => a.role === 'music');
    const names = new Set(STYLES.map((s) => `${s.label}.wav`));
    const nameOf = (assetId: string) => store.project.assets.find((a) => a.id === assetId)?.name ?? '';
    if (!style || own.some((a) => !names.has(nameOf(a.assetId)))) return;
    const name = `${style.label}.wav`;
    let asset = store.project.assets.find((a) => a.name === name && a.kind === 'audio' && media.get(a.id));
    if (!asset) [asset] = await this.ctx.importFiles([new File([encodeWav(renderMusic(style), SR)], name, { type: 'audio/wav' })], false);
    if (!asset) return;
    const chosen = asset;
    store.update((p) => {
      p.audio = p.audio.filter((a) => a.role !== 'music');
      addAsset(p, chosen);
    });
  }

  private async makeCover() {
    const { store, media, player } = this.ctx;
    player.pause();
    const blob = await this.ctx.job('Muqova tayyorlanmoqda', (report) => {
      report(null, 'Kadr chizilmoqda…');
      return exportFrame(store.project, media, player.time);
    });
    if (!blob) return;
    download(blob, 'muqova.png');
    this.ctx.toast('Muqova saqlandi: muqova.png');
  }

  private headline() {
    const { store, player } = this.ctx;
    const t = Math.max(0, Math.min(player.time, duration(store.project) - 0.5));
    let title = store.project.titles.find((x) => x.id === this.cover);
    if (!title) {
      const made: Title = {
        id: uid(), text: 'SARLAVHA', style: 'text', color: '#ffd400', background: '#101014',
        x: 0.5, y: 0.5, size: 1.5, start: Math.round(t * 10) / 10, duration: 0.5, font: 'russo',
      };
      this.cover = made.id;
      store.update((p) => p.titles.push(made));
      title = made;
    }
    this.ctx.select({ kind: 'title', id: title.id });
    player.seek(title.start + 0.01);
  }
}
