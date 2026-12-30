import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fileFor, isTall, thumbFor, type Catalog } from '../src/backdrop/library';

const folder = new URL('../public/backgrounds/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('backgrounds.json', folder), 'utf8')) as Catalog;

describe('fonlar kutubxonasi', () => {
  it('ro‘yxat to‘liq: id takrorlanmaydi, toifasi ro‘yxatda, fayllari bor', () => {
    const ids = data.backgrounds.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of data.backgrounds) {
      expect(data.categories, b.id).toContain(b.category);
      expect(b.name, b.id).toBeTruthy();
      for (const file of [b.landscape, b.portrait, b.thumbLandscape, b.thumbPortrait]) {
        expect(existsSync(new URL(file, folder)), file).toBe(true);
      }
    }
  });

  it('tik kadr tik faylni, kvadrat va yotiq kadr yotiq faylni oladi', () => {
    const [b] = data.backgrounds;
    expect((['9:16', '4:5', '1:1', '16:9'] as const).map(isTall)).toEqual([true, true, false, false]);
    expect(fileFor(b, '9:16')).toBe(b.portrait);
    expect(fileFor(b, '16:9')).toBe(b.landscape);
    expect(fileFor(b, '1:1')).toBe(b.landscape);
    expect(thumbFor(b, '4:5')).toBe(b.thumbPortrait);
    expect(thumbFor(b, '16:9')).toBe(b.thumbLandscape);
  });
});
