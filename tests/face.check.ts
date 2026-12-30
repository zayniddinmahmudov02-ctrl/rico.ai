import { describe, expect, it } from 'vitest';
import type { Clip, DetectedFace, Face } from '../src/core/types';
import { faceWarnings, hasFace, talks } from '../src/face/face';
import mesh from './face-mesh.json';

/** chizilgan namuna yuzdan MediaPipe topgan nuqtalar */
const face = mesh as DetectedFace;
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
