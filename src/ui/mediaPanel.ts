import { removeAsset } from '../core/timeline';
import type { Asset } from '../core/types';
import { sticker, STICKERS, stickerImage } from '../render/stickers';
import { addToLayer } from './actions';
import { cameraDialog } from './camera';
import type { Ctx, Panel } from './context';
import { button, checkbox, clock, h, pickFiles } from './dom';

export const ACCEPT = 'video/*,image/*,audio/*,.cube,.mkv,.mov';

const ICONS = { video: '🎬', image: '🖼', audio: '🎵', lut: '🎨' } as const;

export class MediaPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private place = true;
  private view: 'files' | 'stickers' = 'files';
  /** stiker belgilari bir marta chiziladi */
  private marks: HTMLElement[] | null = null;

  constructor(private ctx: Ctx) {}

  update() {
    const { assets } = this.ctx.store.project;
    const tab = (view: 'files' | 'stickers', label: string) => button(label, () => {
      this.view = view;
      this.update();
    }, { class: this.view === view ? 'on' : '', 'aria-pressed': String(this.view === view), 'data-view': view });
    const tabs = h('div', { class: 'row', role: 'group', 'aria-label': 'Media turi' }, tab('files', 'Fayllar'), tab('stickers', 'Stikerlar'));
    if (this.view === 'stickers') {
      this.element.replaceChildren(
        tabs,
        h('div', { class: 'stickers' }, this.stickers()),
        h('p', { class: 'hint' }, 'Stiker kursor turgan joyga, ustki qatlamga qo‘shiladi. O‘z rasmingizni ishlatish uchun uni «Fayllar»ga yuklang va ⧉ ni bosing.'),
      );
      return;
    }
    this.element.replaceChildren(
      tabs,
      button('＋ Fayl qo‘shish', () => void this.pick(), { class: 'primary wide', id: 'addMedia' }),
      button('🎥 Kameradan yozish', () => cameraDialog(this.ctx, this.ctx.store.project.aspect), { class: 'wide', id: 'openCamera' }),
      checkbox('Vaqt chizig‘iga ham qo‘shish', this.place, (v) => (this.place = v)),
      h('div', { class: 'assets' }, assets.map((a) => this.card(a))),
      h('p', { class: 'hint' }, assets.length
        ? 'Fayl ustidagi ＋ — asosiy yo‘lakka, ⧉ — ustki qatlamga (video ustida video yoki rasm) qo‘shadi. LUT tanlangan klipga qo‘llanadi.'
        : 'Video, rasm, musiqa yoki .cube fayllarni shu oynaga tashlang. Fayllar kompyuteringizdan chiqmaydi.'),
    );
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
        entry?.thumbnail ? null : h('span', {}, ICONS[asset.kind]),
        length ? h('em', {}, length) : null,
        button('＋', () => this.ctx.addToTimeline(asset.id), { class: 'add', title: 'Vaqt chizig‘iga qo‘shish' }),
        asset.kind === 'video' || asset.kind === 'image'
          ? button('⧉', () => addToLayer(this.ctx, { assetId: asset.id }), { class: 'over', title: 'Ustki qatlamga qo‘shish' }) : null,
        button('×', () => this.remove(asset), { class: 'remove', title: 'Loyihadan o‘chirish' })),
      h('span', { class: 'name' }, asset.name));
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

  private remove(asset: Asset) {
    this.ctx.select(null);
    this.ctx.store.update((p) => removeAsset(p, asset.id));
  }
}
