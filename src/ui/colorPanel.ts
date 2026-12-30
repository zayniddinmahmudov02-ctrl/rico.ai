/** «Rang» bo‘limi: tuzatish, filtrlar, LUT, «Avto rang». */
import { change, valuesAt } from '../core/keys';
import { clipsAt, place } from '../core/timeline';
import { defaultColor, type Clip, type ColorSettings, type CurveChannel, type FilterId } from '../core/types';
import { sampleFrames } from '../features/frames';
import { autoColor, curveValue, FILTERS, HSL_BANDS, IDENTITY_CURVE } from '../render/color';
import type { Ctx, Panel } from './context';
import { curveEditor } from './curve';
import { button, field, h, pickFiles, select, slider } from './dom';
import { localOf, section } from './lookSections';

const ADJUST = [
  ['brightness', 'Yorug‘lik'],
  ['contrast', 'Kontrast'],
  ['saturation', 'To‘yinganlik'],
  ['temperature', 'Harorat'],
  ['tint', 'Tus (yashil ↔ pushti)'],
] as const;

const TONE = [
  ['exposure', 'Ekspozitsiya', -1],
  ['highlights', 'Yorug‘ joylar', -1],
  ['shadows', 'Soya joylar', -1],
  ['sharpness', 'Keskinlik', 0],
  ['vignette', 'Vinyetka (chet qorayishi)', 0],
] as const;

const BAND_COLORS = ['#e5383b', '#f77f00', '#f9c74f', '#43aa8b', '#22b8cf', '#3a6ff7', '#8b5cf6', '#e64980'];
const CHANNELS: readonly (readonly [CurveChannel, string, string])[] = [
  ['m', 'Umumiy', '#087f5b'], ['r', 'Qizil', '#d6336c'], ['g', 'Yashil', '#2b8a3e'], ['b', 'Ko‘k', '#1c7ed6'],
];
const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;

export class ColorPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private band = 0;
  private channel: CurveChannel = 'm';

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
        min: -1, max: 1, step: 0.02, reset: 0, format: signed,
        input: (v) => live(key, v), change: commit,
      })),
      ...TONE.map(([key, label, min]) => {
        const el = slider(label, color[key] ?? 0, {
          min, max: 1, step: 0.02, reset: 0, format: signed,
          input: (v) => live(key, v), change: commit,
        });
        el.querySelector('input')!.id = key;
        return el;
      }),
      h('h3', {}, 'Filtrlar'),
      h('div', { class: 'chips' }, (Object.keys(FILTERS) as FilterId[]).map((id) =>
        button(FILTERS[id].label, () => set('filter', id), { class: color.filter === id ? 'on' : '', 'data-filter': id }))),
      ...(color.filter !== 'none' ? [slider('Filtr kuchi', valuesAt(clip, localOf(this.ctx, clip)).strength, {
        min: 0, max: 1, step: 0.05, reset: 1, format: (v) => `${Math.round(v * 100)}%`,
        input: (v) => {
          change(clip, localOf(this.ctx, clip), { strength: v });
          store.preview();
        },
        change: commit,
      })] : []),
      this.hsl(color, commit),
      this.curves(color, commit),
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
          for (const c of project.clips) c.color = structuredClone(color);
          commit();
          this.ctx.toast('Rang sozlamalari hamma klipga qo‘llandi.');
        }, { id: 'colorAll' }),
        button('Tozalash', () => {
          clip.color = defaultColor();
          commit();
        }, { id: 'colorReset' })),
    );
  }

  private hsl(color: ColorSettings, commit: () => void): HTMLElement {
    const { store } = this.ctx;
    const values = color.hsl?.[this.band] ?? [0, 0, 0];
    const num = (label: string, i: number) => {
      const el = slider(label, values[i], {
        min: -1, max: 1, step: 0.02, reset: 0, format: signed,
        input: (v) => {
          color.hsl ??= HSL_BANDS.map(() => [0, 0, 0]);
          color.hsl[this.band][i] = v;
          store.preview();
        },
        change: commit,
      });
      el.querySelector('input')!.id = `hsl-${i}`;
      return el;
    };
    return section('hsl', 'Ranglar bo‘yicha (HSL)', [
      h('div', { class: 'swatches', role: 'group', 'aria-label': 'Rang oralig‘i' }, HSL_BANDS.map((name, i) => button('', () => {
        this.band = i;
        this.update();
      }, {
        class: i === this.band ? 'on' : '', style: `background:${BAND_COLORS[i]}`, title: name, 'aria-label': name,
        'aria-pressed': String(i === this.band), 'data-band': String(i),
      }))),
      h('p', { class: 'hint' }, HSL_BANDS[this.band]),
      num('Tus', 0),
      num('To‘yinganlik', 1),
      num('Yorqinlik', 2),
    ]);
  }

  private curves(color: ColorSettings, commit: () => void): HTMLElement {
    const { store } = this.ctx;
    const [, , stroke] = CHANNELS.find(([id]) => id === this.channel)!;
    return section('curves', 'Rang egri chiziqlari', [
      h('div', { class: 'row' }, CHANNELS.map(([id, label]) => button(label, () => {
        this.channel = id;
        this.update();
      }, { class: id === this.channel ? 'on' : '', 'data-channel': id }))),
      curveEditor({
        points: color.curves?.[this.channel] ?? IDENTITY_CURVE,
        sample: curveValue,
        color: stroke,
        label: 'Rang egri chizig‘i',
        input: (points) => {
          color.curves = { ...color.curves, [this.channel]: points };
          store.preview();
        },
        change: commit,
      }),
      h('p', { class: 'hint' }, 'Chiziqni torting: chapda qorong‘i, o‘ngda yorug‘ joylar. Nuqtani o‘chirish — ikki marta bosing.'),
      button('Egri chiziqlarni tozalash', () => {
        delete color.curves;
        commit();
      }, { class: 'wide', id: 'curvesReset' }),
    ]);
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
