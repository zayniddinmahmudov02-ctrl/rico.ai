import { describe, expect, it } from 'vitest';
import { autoColor } from '../src/render/color';
import { parseCube } from '../src/render/lut';

const frame = (r: number, g: number, b: number, spread = 0) => {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < data.length; i += 4) {
    const v = ((i / 4) % 64) / 63 - 0.5;
    data.set([r + v * spread, g + v * spread, b + v * spread, 255], i);
  }
  return data;
};

describe('rang', () => {
  it('avto rang: qorong‘i kadr yoritiladi, ko‘k tus iliqlashtiriladi', () => {
    const fix = autoColor([frame(30, 40, 70, 40)]);
    expect(fix.brightness).toBeGreaterThan(0);
    expect(fix.temperature).toBeGreaterThan(0);
  });

  it('.cube LUT o‘qiladi, buzilgani rad etiladi', () => {
    const rows = [];
    for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push(`${r} ${g} ${b}`);
    expect(parseCube(`# izoh\nLUT_3D_SIZE 2\n${rows.join('\n')}\n`).size).toBe(2);
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n')).toThrow();
    expect(() => parseCube('salom')).toThrow();
  });
});
