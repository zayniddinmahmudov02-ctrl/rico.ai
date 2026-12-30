/** «Fon»: kesish, joylashtirish, xavfsiz zona va niqobni tozalash. */
import { describe, expect, it } from 'vitest';
import {
  BACKDROP_SUBTITLE_Y, clampPlacement, coverCrop, defaultBackdrop, defaultPlacement, INSTAGRAM_BOTTOM, placeCharacter,
  SCALE_MAX, subtitleStyle,
} from '../src/backdrop/layout';
import { alphaBox, applyMatte, boxMean, featherEdges, refine, roundShoulders, tighten } from '../src/backdrop/matte';
import { removeAsset } from '../src/core/timeline';
import { emptyProject, type Aspect } from '../src/core/types';
import { sceneMedia } from '../src/features/script2video';

const SIZES: Record<Aspect, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 }, '16:9': { width: 1920, height: 1080 }, '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

describe('cover kesish', () => {
  it('nisbat saqlanadi: rasm cho‘zilmaydi', () => {
    for (const { width, height } of Object.values(SIZES)) {
      const c = coverCrop(2048, 2048, width, height, { x: 0.5, y: 0.5 });
      expect(c.w / c.h).toBeCloseTo(width / height, 6);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(2048 + 1e-6);
      expect(c.y + c.h).toBeLessThanOrEqual(2048 + 1e-6);
    }
  });

  it('fokus nuqtasi markazga keladi, chetda ichkariga suriladi', () => {
    const tall = coverCrop(2000, 2000, 1080, 1920, { x: 0.6, y: 0.5 });
    expect(tall.x + tall.w / 2).toBeCloseTo(1200);
    expect(coverCrop(2000, 2000, 1080, 1920, { x: 1, y: 0.5 }).x).toBeCloseTo(2000 - 1125);
    expect(coverCrop(2000, 2000, 1920, 1080, { x: 0.5, y: 0 }).y).toBe(0);
  });
});

describe('personaj joyi', () => {
  // 768×1344 portret: odam 100-pikseldan pastki chetgacha
  const image = { width: 768, height: 1344 };
  const box = { x: 0, y: 100, w: 768, h: 1244 };
  const head = (aspect: Aspect) => {
    const at = placeCharacter(aspect, SIZES[aspect], image, box, 384, defaultPlacement());
    const k = at.h / image.height;
    return { at, k, top: at.y + box.y * k, bottom: at.y + (box.y + box.h) * k, center: at.x + 384 * k };
  };

  it('pastda va markazda, hamma nisbatda', () => {
    for (const aspect of Object.keys(SIZES) as Aspect[]) {
      const p = head(aspect);
      expect(p.bottom).toBeCloseTo(SIZES[aspect].height);
      expect(p.center).toBeCloseTo(SIZES[aspect].width / 2);
      expect(p.top).toBeGreaterThan(SIZES[aspect].height * 0.08);
      expect(p.at.w / p.at.h).toBeCloseTo(image.width / image.height);
    }
  });

  it('surish va kattalashtirish pastki markazga nisbatan', () => {
    const base = head('9:16');
    const moved = placeCharacter('9:16', SIZES['9:16'], image, box, 384, { x: 0.1, y: -0.05, scale: 2 });
    expect(moved.w).toBeCloseTo(base.at.w * 2);
    expect(moved.x + 384 * (moved.h / image.height)).toBeCloseTo(540 + 108);
    expect(moved.y + (box.y + box.h) * (moved.h / image.height)).toBeCloseTo(1920 - 96);
  });

  it('qiymatlar chegaradan chiqmaydi', () => {
    expect(clampPlacement({ x: 5, y: -5, scale: 100 })).toEqual({ x: 0.8, y: -0.8, scale: SCALE_MAX });
  });
});

describe('subtitr xavfsiz zonasi', () => {
  const project = () => ({ ...emptyProject(), backdrop: defaultBackdrop('studio') });

  it('fonli 9:16 da subtitr Instagram zonasidan yuqorida, iyakdan pastda', () => {
    const p = project();
    expect(subtitleStyle(p).y).toBe(BACKDROP_SUBTITLE_Y);
    // ikki qatorli blokning yarmi ≈ 0.042; personajlarda eng past iyak 0.714
    expect(BACKDROP_SUBTITLE_Y + 0.042).toBeLessThan(1 - INSTAGRAM_BOTTOM);
    expect(BACKDROP_SUBTITLE_Y).toBeGreaterThanOrEqual(0.65);
    expect(BACKDROP_SUBTITLE_Y).toBeLessThanOrEqual(0.72);
  });

  it('qo‘lda surilgan balandlik, boshqa format va fonsiz loyiha o‘zgarmaydi', () => {
    const dragged = project();
    dragged.subtitle.y = 0.9;
    expect(subtitleStyle(dragged).y).toBe(0.9);
    const wide = project();
    wide.aspect = '16:9';
    expect(subtitleStyle(wide)).toBe(wide.subtitle);
    const plain = emptyProject();
    expect(subtitleStyle(plain)).toBe(plain.subtitle);
  });
});

describe('loyiha', () => {
  const picture = (id: string, backdrop?: boolean) =>
    ({ id, kind: 'image' as const, name: `${id}.png`, size: 1, duration: 0, width: 10, height: 10, hasAudio: false, backdrop });

  it('yuklangan fon sahnalarga tushmaydi, o‘chirilsa fon ham o‘chadi', () => {
    const p = emptyProject();
    p.assets = [picture('a'), picture('b', true)];
    p.backdrop = defaultBackdrop('asset:b');
    expect(sceneMedia(p).map((a) => a.id)).toEqual(['a']);
    removeAsset(p, 'a');
    expect(p.backdrop).not.toBeNull();
    removeAsset(p, 'b');
    expect(p.backdrop).toBeNull();
  });
});

describe('niqob', () => {
  /** chap yarmi oq «odam», o‘ng yarmi qora fon; niqob modeldagidek keng, xira o‘tishli */
  const scene = () => {
    const width = 64;
    const height = 48;
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    const rough = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x >= 32) rgba.set([0, 0, 0, 255], (y * width + x) * 4);
        rough[y * width + x] = Math.max(0, Math.min(1, (38 - x) / 12));
      }
    }
    return { width, height, rgba, rough };
  };

  it('o‘rtacha filtr o‘zgarmas qiymatni saqlaydi', () => {
    const out = boxMean(new Float32Array(30).fill(0.5), 6, 5, 2);
    expect(Math.min(...out)).toBeCloseTo(0.5);
    expect(Math.max(...out)).toBeCloseTo(0.5);
  });

  it('chegara rasmdagi rang chegarasiga yopishadi', () => {
    const { width, height, rgba, rough } = scene();
    const mask = tighten(refine(rgba, rough, width, height, 0.1));
    const at = (x: number) => mask[20 * width + x];
    // qo‘pol niqobda 30-piksel 0.67, 33-piksel 0.42 edi
    expect(at(20)).toBeGreaterThan(0.95);
    expect(at(30)).toBeGreaterThan(0.85);
    expect(at(33)).toBeLessThan(0.2);
    expect(at(50)).toBeLessThan(0.05);
  });

  it('yarim shaffof chetdagi eski fon rangi tozalanadi', () => {
    const width = 40;
    const rgba = new Uint8ClampedArray(width * 4).fill(255);
    const mask = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      // odam qizil, eski fon yashil; chetda aralashgan piksel
      const alpha = x < 20 ? 1 : x === 20 ? 0.5 : 0;
      mask[x] = alpha;
      rgba.set(x < 20 ? [200, 0, 0, 255] : x === 20 ? [100, 100, 0, 255] : [0, 200, 0, 255], x * 4);
    }
    applyMatte(rgba, mask, width, 1);
    expect(rgba[20 * 4]).toBeGreaterThan(150);
    expect(rgba[20 * 4 + 1]).toBeLessThan(40);
    expect(rgba[20 * 4 + 3]).toBe(128);
    expect(alphaBox(rgba, width, 1)).toEqual({ x: 0, y: 0, w: 21, h: 1 });
  });

  it('yon chetlar yumshaydi, pastki chet va o‘rta qoladi', () => {
    const mask = new Float32Array(100 * 100).fill(1);
    featherEdges(mask, 100, 100);
    expect(mask[50 * 100]).toBeLessThan(0.3);
    expect(mask[50 * 100 + 99]).toBeLessThan(0.3);
    expect(mask[50 * 100 + 50]).toBe(1);
    expect(mask[99 * 100 + 50]).toBe(1);
  });

  it('kesilgan yelka burchagi yumaloqlanadi', () => {
    const mask = new Float32Array(100 * 100);
    mask.fill(1, 60 * 100);
    roundShoulders(mask, 100, 100);
    expect(mask[61 * 100]).toBeLessThan(0.1);
    expect(mask[99 * 100]).toBe(1);
    expect(mask[61 * 100 + 50]).toBe(1);
  });

  it('qiya yelka chizig‘ida zinapoya paydo bo‘lmaydi', () => {
    const mask = new Float32Array(100 * 100);
    // chetda y = 60, ichkariga qarab ko‘tariladi
    for (let x = 0; x < 100; x++) for (let y = 60 - Math.round(Math.min(x, 99 - x) / 2); y < 100; y++) mask[y * 100 + x] = 1;
    roundShoulders(mask, 100, 100);
    for (let x = 14; x < 40; x++) expect(mask[(60 - Math.round(x / 2) + 6) * 100 + x]).toBe(1);
    expect(mask[61 * 100]).toBeLessThan(0.1);
  });

  it('bo‘sh rasmda chegara yo‘q', () => {
    expect(alphaBox(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });
});
