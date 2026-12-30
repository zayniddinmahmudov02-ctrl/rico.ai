/** «Filtrlar»: intensivlik va joriy klip kadridagi filtr namunalari. */
import { change, valuesAt } from '../core/keys';
import type { Clip, FilterId } from '../core/types';
import { FILTERS, type FilterDef } from '../render/color';
import type { Ctx, Panel } from './context';
import { button, h, slider } from './dom';
import { localOf } from './lookSections';
import { currentClip } from './quickPanels';

const SIZE = 96;
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** compositor shader’idagi filtr qismi bilan bir xil formula */
function apply(source: ImageData, f: FilterDef): ImageData {
  const out = new ImageData(source.width, source.height);
  const from = source.data;
  const to = out.data;
  const warm = 0.2 * f.temperature;
  for (let i = 0; i < from.length; i += 4) {
    let r = (from[i] / 255) * (1 + warm) + f.brightness * 0.25;
    let g = from[i + 1] / 255 + f.brightness * 0.25;
    let b = (from[i + 2] / 255) * (1 - warm) + f.brightness * 0.25;
    r = (r - 0.5) * (1 + f.contrast) + 0.5;
    g = (g - 0.5) * (1 + f.contrast) + 0.5;
    b = (b - 0.5) * (1 + f.contrast) + 0.5;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = luma + (r - luma) * (1 + f.saturation);
    g = luma + (g - luma) * (1 + f.saturation);
    b = luma + (b - luma) * (1 + f.saturation);
    const sr = r * 0.393 + g * 0.769 + b * 0.189;
    const sg = r * 0.349 + g * 0.686 + b * 0.168;
    const sb = r * 0.272 + g * 0.534 + b * 0.131;
    r += (sr - r) * f.sepia;
    g += (sg - g) * f.sepia;
    b += (sb - b) * f.sepia;
    const x = ((i / 4) % source.width) / source.width - 0.5;
    const y = Math.floor(i / 4 / source.width) / source.height - 0.5;
    const t = clamp((Math.hypot(x, y) - 0.35) / 0.4);
    const shade = 1 - f.vignette * t * t * (3 - 2 * t);
    to[i] = clamp(r * (1 - f.fade) + f.fade * 0.6) * shade * 255;
    to[i + 1] = clamp(g * (1 - f.fade) + f.fade * 0.6) * shade * 255;
    to[i + 2] = clamp(b * (1 - f.fade) + f.fade * 0.6) * shade * 255;
    to[i + 3] = 255;
  }
  return out;
}

/** kadrsiz namuna: ranglar farqi ko‘rinadigan oddiy manzara */
function sample(g: CanvasRenderingContext2D) {
  const sky = g.createLinearGradient(0, 0, 0, SIZE);
  sky.addColorStop(0, '#3f8fd8');
  sky.addColorStop(0.62, '#f4c98b');
  sky.addColorStop(0.62, '#3f7d4a');
  sky.addColorStop(1, '#1d4028');
  g.fillStyle = sky;
  g.fillRect(0, 0, SIZE, SIZE);
  g.fillStyle = '#ffd76a';
  g.beginPath();
  g.arc(SIZE * 0.68, SIZE * 0.36, SIZE * 0.13, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8705a';
  g.fillRect(SIZE * 0.16, SIZE * 0.55, SIZE * 0.3, SIZE * 0.3);
}

export class FilterPanel implements Panel {
  element = h('div', { class: 'panel-body' });
  private pictures = new Map<string, ImageData>();
  private loading = new Set<string>();

  constructor(private ctx: Ctx) {}

  /** namuna uchun kvadrat kadr: klipning kichik rasmi, u bo‘lmasa tayyor manzara */
  private picture(clip: Clip | undefined): ImageData {
    const thumbnail = clip && this.ctx.media.get(clip.assetId)?.thumbnail;
    const key = thumbnail || '';
    const found = this.pictures.get(key);
    if (found) return found;
    const canvas = h('canvas', { width: SIZE, height: SIZE });
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    sample(g);
    const plain = () => g.getImageData(0, 0, SIZE, SIZE);
    if (!key) {
      const data = plain();
      this.pictures.set(key, data);
      return data;
    }
    if (!this.loading.has(key)) {
      this.loading.add(key);
      const image = new Image();
      image.onload = () => {
        const side = Math.min(image.width, image.height);
        g.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
        this.pictures.set(key, plain());
        this.update();
      };
      image.src = key;
    }
    return plain();
  }

  update() {
    const clip = currentClip(this.ctx);
    const { store } = this.ctx;
    const current: FilterId = clip?.color.filter ?? 'none';
    const picture = this.picture(clip);

    const choose = (id: FilterId) => {
      if (!clip) return this.ctx.toast('Avval video yoki rasm qo‘shing.', true);
      clip.color.filter = id;
      store.commit();
    };
    const strength = slider('Intensivlik', clip ? valuesAt(clip, localOf(this.ctx, clip)).strength : 1, {
      min: 0, max: 1, step: 0.05, reset: 1, format: (v) => `${Math.round(v * 100)}%`, disabled: !clip || current === 'none',
      input: (v) => {
        change(clip!, localOf(this.ctx, clip!), { strength: v });
        store.preview();
      },
      change: () => store.commit(),
    });
    strength.querySelector('input')!.id = 'filterStrength';

    this.element.replaceChildren(
      strength,
      h('div', { class: 'filters' }, (Object.keys(FILTERS) as FilterId[]).map((id) => {
        const canvas = h('canvas', { width: SIZE, height: SIZE });
        canvas.getContext('2d')!.putImageData(id === 'none' ? picture : apply(picture, FILTERS[id]), 0, 0);
        return button([canvas, h('span', {}, FILTERS[id].label)], () => choose(id), {
          class: current === id ? 'filter-card on' : 'filter-card', 'data-filter': id, 'aria-pressed': String(current === id),
        });
      })),
      ...(clip ? [button('Hamma klipga qo‘llash', () => {
        for (const c of store.project.clips) {
          c.color.filter = clip.color.filter;
          c.color.filterStrength = clip.color.filterStrength;
        }
        store.commit();
        this.ctx.toast('Filtr hamma klipga qo‘llandi.');
      }, { class: 'wide', id: 'filterAll', disabled: store.project.clips.length < 2 })] : [
        h('p', { class: 'hint' }, 'Filtr qo‘llash uchun vaqt chizig‘iga video yoki rasm qo‘shing.'),
      ]),
    );
  }
}
