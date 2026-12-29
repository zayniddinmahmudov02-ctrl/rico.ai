/** «Loyiha» bo‘limi: kadr nisbati, logo, yangi loyiha. */
import type { Aspect, Logo } from '../core/types';
import type { Ctx, Panel } from './context';
import { button, field, h, pickFiles, select, slider } from './dom';

const ASPECTS: readonly (readonly [Aspect, string])[] = [['9:16', '9:16 — Reels, Shorts'], ['16:9', '16:9 — YouTube'], ['1:1', '1:1 — kvadrat']];

export class ProjectPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx, private newProject: () => void) {}

  update() {
    const { store } = this.ctx;
    const { project } = store;
    const logo = project.logo;
    const images = project.assets.filter((a) => a.kind === 'image');
    const set = <K extends keyof Logo>(key: K, value: Logo[K]) => {
      if (store.project.logo) store.project.logo[key] = value;
    };

    this.element.replaceChildren(
      h('h3', {}, 'Kadr'),
      field('Nisbat', select(ASPECTS, project.aspect, (v) => store.update((p) => (p.aspect = v)), { id: 'aspect' })),
      h('h3', {}, 'Logo'),
      images.length ? field('Rasm', select(
        [['', 'Logosiz'], ...images.map((a) => [a.id, a.name] as const)], logo?.assetId ?? '',
        (v) => this.choose(v), { id: 'logo' },
      )) : h('span'),
      button('Logo rasmini yuklash', () => void this.upload(), { class: 'wide' }),
      ...(logo ? [
        field('Joylashuv', select([['tl', 'Chap yuqori'], ['tr', 'O‘ng yuqori'], ['bl', 'Chap past'], ['br', 'O‘ng past']], logo.corner,
          (v) => store.update((p) => p.logo && (p.logo.corner = v)), { id: 'logoCorner' })),
        slider('O‘lcham', logo.size, {
          min: 0.05, max: 0.5, step: 0.01, format: (v) => `${Math.round(v * 100)}%`,
          input: (v) => { set('size', v); store.preview(); }, change: () => store.commit(),
        }),
        slider('Shaffofmaslik', logo.opacity, {
          min: 0.1, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%`,
          input: (v) => { set('opacity', v); store.preview(); }, change: () => store.commit(),
        }),
      ] : []),
      h('h3', {}, 'Loyiha'),
      h('p', { class: 'hint' }, 'O‘zgarishlar brauzer xotirasida avtomatik saqlanadi.'),
      button('Yangi loyiha', this.newProject, { class: 'wide danger', id: 'newProject' }),
    );
  }

  private choose(assetId: string) {
    this.ctx.store.update((p) => {
      p.logo = assetId ? { assetId, corner: p.logo?.corner ?? 'tr', size: p.logo?.size ?? 0.18, opacity: p.logo?.opacity ?? 0.9 } : null;
    });
  }

  private async upload() {
    const files = await pickFiles('image/*');
    if (!files.length) return;
    const [asset] = await this.ctx.importFiles(files, false);
    if (asset?.kind === 'image') this.choose(asset.id);
  }
}
