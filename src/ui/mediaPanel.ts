/** «Media» bo‘limi (import, qidiruv, to‘r) va «Elementlar»dagi stikerlar. */
import { removeAsset } from '../core/timeline';
import type { Asset } from '../core/types';
import { sticker, STICKERS, stickerImage } from '../render/stickers';
import { addToLayer } from './actions';
import { cameraDialog } from './camera';
import type { Ctx, Panel } from './context';
import { button, checkbox, clock, h, pickFiles } from './dom';
import { icon, type IconName } from './icons';

export const ACCEPT = 'video/*,image/*,audio/*,.cube,.mkv,.mov';

const ICONS: Record<Asset['kind'], IconName> = { video: 'film', image: 'images', audio: 'eighth-notes', lut: 'blend' };

export class MediaPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private place = true;
  private query = '';
  /** qidiruv maydoni bitta: yozayotganda fokus yo‘qolmasin */
  private search = h('input', { type: 'text', id: 'mediaSearch', placeholder: 'Qidirish', 'aria-label': 'Fayl qidirish', autocomplete: 'off' });
  private grid = h('div', { class: 'assets' });
  private empty = h('p', { class: 'hint' });

  constructor(private ctx: Ctx) {
    this.search.addEventListener('input', () => {
      this.query = this.search.value;
      this.fill();
    });
  }

  update() {
    const focused = document.activeElement === this.search;
    this.element.replaceChildren(
      h('div', { class: 'row' },
        button([icon('plus', 18), 'Import'], () => void this.pick(), { class: 'primary', id: 'addMedia' }),
        button([icon('camera', 18), 'Kamera'], () => cameraDialog(this.ctx, this.ctx.store.project.aspect), { id: 'openCamera', title: 'Kameradan yozish' })),
      h('label', { class: 'search' }, icon('search', 16), this.search),
      checkbox('Vaqt chizig‘iga ham qo‘shish', this.place, (v) => (this.place = v)),
      this.grid,
      this.empty,
    );
    this.fill();
    if (focused) this.search.focus();
  }

  private fill() {
    const { assets } = this.ctx.store.project;
    const wanted = this.query.trim().toLocaleLowerCase();
    const found = assets.filter((a) => !wanted || a.name.toLocaleLowerCase().includes(wanted));
    this.grid.replaceChildren(...found.map((a) => this.card(a)));
    this.empty.textContent = !assets.length
      ? 'Video, rasm, musiqa yoki .cube fayllarni shu yerga tashlang. Fayllar kompyuteringizdan chiqmaydi.'
      : !found.length ? 'Bunday nomli fayl yo‘q.'
        : '＋ — asosiy yo‘lakka, qatlam tugmasi — ustki qatlamga (video ustida video yoki rasm) qo‘shadi. LUT tanlangan klipga qo‘llanadi.';
  }

  private async pick() {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await this.ctx.importFiles(files, this.place);
  }

  private card(asset: Asset): HTMLElement {
    const entry = this.ctx.media.get(asset.id);
    const length = asset.kind === 'video' || asset.kind === 'audio' ? clock(asset.duration, false) : '';
    return h('div', { class: 'asset', 'data-asset': asset.id, title: asset.name, onDblclick: () => this.ctx.addToTimeline(asset.id) },
      h('div', { class: 'thumb', style: entry?.thumbnail ? `background-image:url("${entry.thumbnail}")` : '' },
        entry?.thumbnail ? null : icon(ICONS[asset.kind], 26),
        length ? h('em', {}, length) : null,
        button(icon('plus', 16), () => this.ctx.addToTimeline(asset.id), { class: 'add', title: 'Vaqt chizig‘iga qo‘shish', 'aria-label': 'Vaqt chizig‘iga qo‘shish' }),
        asset.kind === 'video' || asset.kind === 'image'
          ? button(icon('layers', 15), () => addToLayer(this.ctx, { assetId: asset.id }), { class: 'over', title: 'Ustki qatlamga qo‘shish', 'aria-label': 'Ustki qatlamga qo‘shish' })
          : null,
        button(icon('x', 15), () => this.remove(asset), { class: 'remove', title: 'Loyihadan o‘chirish', 'aria-label': 'Loyihadan o‘chirish' })),
      h('span', { class: 'name' }, asset.name));
  }

  private remove(asset: Asset) {
    this.ctx.select(null);
    this.ctx.store.update((p) => removeAsset(p, asset.id));
  }
}

export class StickerPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  /** stiker belgilari bir marta chiziladi */
  private marks: HTMLElement[] | null = null;

  constructor(private ctx: Ctx) {}

  update() {
    this.element.replaceChildren(
      h('div', { class: 'stickers' }, this.stickers()),
      h('p', { class: 'hint' }, 'Stiker kursor turgan joyga, ustki qatlamga qo‘shiladi. O‘z rasmingizni ishlatish uchun uni «Media»ga yuklab, qatlam tugmasini bosing.'),
    );
  }

  private stickers(): HTMLElement[] {
    return (this.marks ??= STICKERS.map(({ id }) => {
      const label = sticker(id)!.label;
      const canvas = h('canvas', { width: 96, height: 96 });
      const image = stickerImage(id);
      if (image) {
        const fit = 96 / Math.max(image.width, image.height);
        canvas.getContext('2d')!.drawImage(image, (96 - image.width * fit) / 2, (96 - image.height * fit) / 2, image.width * fit, image.height * fit);
      }
      return button(canvas, () => addToLayer(this.ctx, { sticker: id }), { class: 'sticker-card', title: label, 'aria-label': label, 'data-sticker': id });
    }));
  }
}
