import { describe, expect, it } from 'vitest';
import type { Clip, DetectedFace, Face } from '../src/core/types';
import { faceWarnings, hasFace, talks } from '../src/face/face';
import { LOWER_LIP, UPPER_LIP, VERTICES, Warp, still } from '../src/face/warp';
import mesh from './face-mesh.json';

/** chizilgan namuna yuzdan MediaPipe topgan to‘r */
const face = mesh as DetectedFace;
const warp = new Warp(face);
const y = (positions: Float32Array, i: number) => positions[i * 2 + 1];
const gap = (positions: Float32Array) => y(positions, LOWER_LIP[5]) - y(positions, UPPER_LIP[5]);
const moved = (positions: Float32Array, i: number) => Math.hypot(positions[i * 2] - warp.rest[i * 2], y(positions, i) - warp.rest[i * 2 + 1]);

describe('yuz to‘ri', () => {
  it('tinch holatda rasm o‘zgarmaydi', () => {
    const p = warp.apply(still());
    for (let i = 0; i < VERTICES * 2; i++) expect(p[i]).toBeCloseTo(warp.rest[i], 3);
  });

  it('og‘iz ochilsa jag‘, iyak va pastki lab birga tushadi, ko‘z va burun qimirlamaydi', () => {
    const p = warp.apply({ ...still(), gap: 0.3 });
    const open = gap(p) - gap(warp.rest);
    expect(open / warp.mouthWidth).toBeCloseTo(0.3, 2);
    expect(y(p, 152) - y(warp.rest, 152)).toBeGreaterThan(open * 0.7); // iyak
    for (const still of [1, 33, 263, 10]) expect(moved(p, still)).toBeLessThan(0.01);
    expect(warp.opening(p)).toBeGreaterThan(0.25);
  });

  it('o, u da burchaklar yaqinlashadi, e, i da uzoqlashadi', () => {
    const width = (p: Float32Array) => p[291 * 2] - p[61 * 2];
    const rest = width(warp.rest);
    expect(width(warp.apply({ ...still(), round: 1 }))).toBeLessThan(rest * 0.8);
    expect(width(warp.apply({ ...still(), wide: 1 }))).toBeGreaterThan(rest * 1.12);
  });

  it('pirpiraganda qovoq tushadi', () => {
    const p = warp.apply({ ...still(), blink: 1 });
    expect(y(p, 145) - y(p, 159)).toBeLessThan((y(warp.rest, 145) - y(warp.rest, 159)) * 0.15);
  });

  it('bosh harakati yuzni suradi, tashqi halqa joyida qoladi', () => {
    const p = warp.apply({ ...still(), yaw: 0.04, pitch: 0.03 });
    expect(moved(p, 1)).toBeGreaterThan(0.5);
    expect(moved(p, VERTICES - 1)).toBeLessThan(0.001);
  });
});

describe('yuz qoidalari', () => {
  const found: Face = { points: [], gender: 'erkak', found: [face], selected: 0 };
  const clip = (talk?: boolean) => ({ talk } as Clip);

  it('tanlanmagan klip yuz va nutq bo‘lsa o‘zi gapiradi', () => {
    expect(talks(clip(), found, true)).toBe(true);
    expect(talks(clip(), found, false)).toBe(false);
    expect(talks(clip(false), found, true)).toBe(false);
    expect(talks(clip(true), found, false)).toBe(true);
    expect(talks(clip(true), { points: [], gender: 'ayol', found: [] }, true)).toBe(false);
    expect(hasFace(undefined)).toBe(false);
  });

  it('yondan yoki og‘zi ochiq rasmda ogohlantiradi', () => {
    expect(faceWarnings(face)).toHaveLength(0);
    expect(faceWarnings({ ...face, yaw: -26 })[0]).toContain('yondan');
    expect(faceWarnings({ ...face, mouthOpen: 0.2 })[0]).toContain('og‘iz ochiq');
  });
});
