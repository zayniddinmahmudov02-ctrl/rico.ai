/** Fon va uning ustidagi personajni bitta kadrga chizadi. Ko‘rish va eksport shu koddan foydalanadi. */
import type { Aspect, Backdrop } from '../core/types';
import { coverCrop, placeCharacter, placementOf, type Point } from './layout';
import type { Box } from './matte';

export interface Person {
  /** shaffof fonli rasm yoki uning harakatlangan nusxasi */
  source: CanvasImageSource;
  width: number;
  height: number;
  box: Box;
  /** yuz markazining x i, rasm pikselida */
  center: number;
}

export interface Plate {
  /** qaysi rasm ekani: almashsa, fon qayta chiziladi */
  key: string;
  image: ImageBitmap | null;
  focus: Point;
}

/** Rasm topilmasa: fon id siga qarab sokin gradient. */
function gradient(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, id: string) {
  const hue = [165, 222, 268, 200, 30, 340][[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 6];
  const fill = ctx.createLinearGradient(0, 0, width, height);
  fill.addColorStop(0, `hsl(${hue} 45% 34%)`);
  fill.addColorStop(1, `hsl(${hue + 35} 50% 12%)`);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
}

export class BackdropPainter {
  private plate = new OffscreenCanvas(2, 2);
  private key = '';
  /** o‘tish paytida ikkita kadr bir vaqtda kerak */
  private frames: OffscreenCanvas[] = [];

  compose(
    slot: number, backdrop: Backdrop, aspect: Aspect, width: number, height: number, plate: Plate, person: Person | null,
  ): OffscreenCanvas {
    const canvas = (this.frames[slot] ??= new OffscreenCanvas(width, height));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(this.background(backdrop, width, height, plate), 0, 0);
    if (person) {
      const at = placeCharacter(aspect, { width, height }, person, person.box, person.center, placementOf(backdrop, aspect));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(person.source, at.x, at.y, at.w, at.h);
    }
    return canvas;
  }

  /** Xiralik, yorqinlik va harorat qo‘llangan fon; sozlama o‘zgarmaguncha qayta chizilmaydi. */
  private background(backdrop: Backdrop, width: number, height: number, plate: Plate): OffscreenCanvas {
    const { id, blur, brightness, temperature } = backdrop;
    const { image, focus } = plate;
    const key = [id, image ? plate.key : '', width, height, blur, brightness, temperature].join('|');
    if (key === this.key) return this.plate;
    this.key = key;
    const canvas = this.plate;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const radius = (blur * Math.min(width, height)) / 1080;
    // xiralashganda chetlar qorayib qolmasin: rasm kadrdan biroz tashqariga chiziladi
    const pad = Math.ceil(radius * 2);
    ctx.filter = `brightness(${1 + brightness + 0.08 * Math.abs(temperature)})${radius ? ` blur(${radius}px)` : ''}`;
    if (image) {
      const crop = coverCrop(image.width, image.height, width, height, focus);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, -pad, -pad, width + pad * 2, height + pad * 2);
    } else gradient(ctx, width, height, id);
    ctx.filter = 'none';
    if (temperature) {
      const t = Math.abs(temperature);
      const [r, g, b] = temperature > 0 ? [1, 1 - 0.11 * t, 1 - 0.3 * t] : [1 - 0.3 * t, 1 - 0.11 * t, 1];
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${r * 255}, ${g * 255}, ${b * 255})`;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
    }
    return canvas;
  }
}
