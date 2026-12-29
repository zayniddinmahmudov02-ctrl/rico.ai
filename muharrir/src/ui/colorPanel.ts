/** «Rang» bo‘limi: tuzatish, filtrlar, LUT, «Avto rang». */
import { clipsAt, place } from '../core/timeline';
import { defaultColor, type Clip, type ColorSettings, type FilterId } from '../core/types';
import { sampleFrames } from '../features/frames';
import { autoColor, FILTERS } from '../render/color';
import type { Ctx, Panel } from './context';
import { button, field, h, pickFiles, select, slider } from './dom';

const ADJUST = [
  ['brightness', 'Yorug‘lik'],
  ['contrast', 'Kontrast'],
  ['saturation', 'To‘yinganlik'],
  ['temperature', 'Harorat'],
  ['tint', 'Tus (yashil ↔ pushti)'],
] as const;

export class ColorPanel implements Panel {
  element = h('div', { class: 'panel-body' });

  constructor(private ctx: Ctx) {}

  /** tanlangan klip, bo‘lmasa kursor ostidagi */
  private target(): Clip | undefined {
    const { project } = this.ctx.store;
    const s = this.ctx.selection;
    if (s?.kind === 'clip') return project.clips.find((c) => c.id === s.id);
    return clipsAt(place(project.clips), this.ctx.player.time).at(-1)?.clip;
  }

  update() {
    const clip = this.target();
    if (!clip) {
      this.element.replaceChildren(h('p', { class: 'hint' }, 'Rang sozlash uchun vaqt chizig‘iga video yoki rasm qo‘shing.'));
      return;
    }
    const { store } = this.ctx;
    const { project } = store;
    const color = clip.color;
    const asset = project.assets.find((a) => a.id === clip.assetId);
    const luts = project.assets.filter((a) => a.kind === 'lut');
    // panel ochiq turganda klip almashsa, o‘zgarish shu klipga tushsin
    const live = <K extends keyof ColorSettings>(key: K, value: ColorSettings[K]) => {
      color[key] = value;
      store.preview();
    };
    const commit = () => store.commit();
    const set = <K extends keyof ColorSettings>(key: K, value: ColorSettings[K]) => {
      color[key] = value;
      commit();
    };

    this.element.replaceChildren(
      h('h3', { title: asset?.name }, `Klip: ${asset?.name ?? ''}`),
      button('✨ Avto rang', () => void this.auto(clip.id), { class: 'primary wide', id: 'autoColor' }),
      ...ADJUST.map(([key, label]) => slider(label, color[key], {
        min: -1, max: 1, step: 0.02, reset: 0, format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`,
        input: (v) => live(key, v), change: commit,
      })),
      h('h3', {}, 'Filtrlar'),
      h('div', { class: 'chips' }, (Object.keys(FILTERS) as FilterId[]).map((id) =>
        button(FILTERS[id].label, () => set('filter', id), { class: color.filter === id ? 'on' : '', 'data-filter': id }))),
      ...(color.filter !== 'none' ? [slider('Filtr kuchi', color.filterStrength, {
        min: 0, max: 1, step: 0.05, reset: 1, format: (v) => `${Math.round(v * 100)}%`,
        input: (v) => live('filterStrength', v), change: commit,
      })] : []),
      h('h3', {}, 'LUT (.cube)'),
      ...(luts.length ? [field('Fayl', select(
        [['', 'LUTsiz'], ...luts.map((a) => [a.id, a.name] as const)], color.lut ?? '',
        (v) => set('lut', v || null), { id: 'lut' },
      ))] : []),
      button('.cube fayl yuklash', () => void this.loadLut(clip.id), { class: 'wide', id: 'loadLut' }),
      ...(color.lut ? [slider('LUT kuchi', color.lutStrength, {
        min: 0, max: 1, step: 0.05, reset: 1, format: (v) => `${Math.round(v * 100)}%`,
        input: (v) => live('lutStrength', v), change: commit,
      })] : []),
      h('div', { class: 'row' },
        button('Hamma klipga', () => {
          for (const c of project.clips) c.color = { ...color };
          commit();
          this.ctx.toast('Rang sozlamalari hamma klipga qo‘llandi.');
        }, { id: 'colorAll' }),
        button('Tozalash', () => {
          clip.color = defaultColor();
          commit();
        }, { id: 'colorReset' })),
    );
  }

  private async auto(clipId: string) {
    const clip = this.ctx.store.project.clips.find((c) => c.id === clipId);
    const asset = this.ctx.store.project.assets.find((a) => a.id === clip?.assetId);
    if (!clip || !asset) return;
    try {
      const frames = await sampleFrames(this.ctx.media, asset, clip);
      if (!frames.length) throw new Error('Kadrlarni o‘qib bo‘lmadi.');
      const values = autoColor(frames);
      this.ctx.store.update((p) => {
        const current = p.clips.find((c) => c.id === clipId);
        if (current) Object.assign(current.color, values);
      });
      this.ctx.toast('Avto rang qo‘llandi. Slayderlar bilan moslashingiz mumkin.');
    } catch (e) {
      this.ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
  }

  private async loadLut(clipId: string) {
    const files = await pickFiles('.cube');
    if (!files.length) return;
    const [asset] = await this.ctx.importFiles(files, false);
    if (asset?.kind !== 'lut') return;
    this.ctx.store.update((p) => {
      const clip = p.clips.find((c) => c.id === clipId);
      if (clip) clip.color.lut = asset.id;
    });
  }
}
