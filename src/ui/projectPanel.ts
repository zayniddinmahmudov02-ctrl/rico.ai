/** «Loyiha» bo‘limi: kadr nisbati, logo, yangi loyiha. */
import type { Aspect, Logo } from '../core/types';
import type { Ctx, Panel } from './context';
import { button, field, h, pickFiles, select, slider } from './dom';

const ASPECTS: readonly (readonly [Aspect, string])[] = [['9:16', '9:16 — Reels, Shorts'], ['16:9', '16:9 — YouTube'], ['1:1', '1:1 — kvadrat'], ['4:5', '4:5 — Instagram post']];

export interface ProjectActions {
  create: () => void;
  save: () => void;
  open: (file: File) => void;
}

export class ProjectPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx, private actions: ProjectActions) {}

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
      field('Kadrning bo‘sh joyi', select([['blur', 'Xira nusxa bilan'], ['color', 'Bitta rang bilan']], project.canvas.fill,
        (v) => store.update((p) => (p.canvas.fill = v)), { id: 'canvasFill' })),
      project.canvas.fill === 'color' ? field('Fon rangi', this.color()) : h('span'),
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
      h('p', { class: 'hint' }, 'Loyiha o‘zi saqlanadi va yuqoridagi «Loyihalarim» bo‘limida turadi. Zaxira yoki boshqa kompyuter uchun faylga saqlang.'),
      button('💾 Faylga saqlash', this.actions.save, { class: 'wide', id: 'saveProject', title: 'Ctrl+S' }),
      button('📂 Fayldan ochish', () => void pickFiles('.rico').then(([file]) => file && this.actions.open(file)), { class: 'wide', id: 'openProject' }),
      button('Yangi loyiha', this.actions.create, { class: 'wide', id: 'newProject' }),
    );
  }

  private color(): HTMLInputElement {
    const { store } = this.ctx;
    const input = h('input', {
      type: 'color', id: 'canvasColor',
      onInput: () => {
        store.project.canvas.color = input.value;
        store.preview();
      },
      onChange: () => store.commit(),
    });
    input.value = store.project.canvas.color;
    return input;
  }

  private choose(assetId: string) {
    this.ctx.store.update((p) => {
      p.logo = assetId ? { assetId, corner: p.logo?.corner ?? 'tr', size: p.logo?.size ?? 0.18, opacity: p.logo?.opacity ?? 0.9 } : null;
    });
  }

  private async upload() {
    const files = await pickFiles('image/*');
    if (!files.length) return;
    const [asset] = await this.ctx.importFiles(files, false, { faces: false });
    if (asset?.kind === 'image') this.choose(asset.id);
  }
}
