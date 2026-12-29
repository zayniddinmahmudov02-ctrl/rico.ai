import { removeAsset } from '../core/timeline';
import type { Asset } from '../core/types';
import type { Ctx, Panel } from './context';
import { button, checkbox, clock, h, pickFiles } from './dom';

export const ACCEPT = 'video/*,image/*,audio/*,.cube,.mkv,.mov';

const ICONS = { video: '🎬', image: '🖼', audio: '🎵', lut: '🎨' } as const;

export class MediaPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private place = true;

  constructor(private ctx: Ctx) {}

  update() {
    const { assets } = this.ctx.store.project;
    this.element.replaceChildren(
      button('＋ Fayl qo‘shish', () => void this.pick(), { class: 'primary wide', id: 'addMedia' }),
      checkbox('Vaqt chizig‘iga ham qo‘shish', this.place, (v) => (this.place = v)),
      h('div', { class: 'assets' }, assets.map((a) => this.card(a))),
      h('p', { class: 'hint' }, assets.length
        ? 'Fayl ustidagi ＋ — vaqt chizig‘iga qo‘shadi. LUT tanlangan klipga qo‘llanadi.'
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
        button('×', () => this.remove(asset), { class: 'remove', title: 'Loyihadan o‘chirish' })),
      h('span', { class: 'name' }, asset.name));
  }

  private remove(asset: Asset) {
    this.ctx.select(null);
    this.ctx.store.update((p) => removeAsset(p, asset.id));
  }
}
