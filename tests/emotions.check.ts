import { describe, expect, it } from 'vitest';
import type { DetectedFace } from '../src/core/types';
import { EMOTIONS, expressionAt, takeMoodTag } from '../src/face/emotions';
import { EYES, VERTICES, Warp } from '../src/face/warp';
import { scriptSentences } from '../src/features/script2video';
import { motionFrom } from '../src/talk/talker';
import type { TalkFrame } from '../src/talk/speech';
import { neutralPose } from '../portret/src/anim/pose';
import { restShape } from '../portret/src/speech/visemes';
import mesh from './face-mesh.json';

const warp = new Warp(mesh as DetectedFace);
const silent: TalkFrame = { mouth: restShape(), pose: neutralPose(), blink: 0, breath: 0, sound: 'sil', loud: 0 };
/** ifoda to‘liq paydo bo‘lgan payt (ko‘z qisishning o‘rtasi ham shu yerda) */
const shape = (id: (typeof EMOTIONS)[number]['id']) =>
  warp.apply(motionFrom(silent, expressionAt([{ at: 0, emotion: id }], 0.55)), new Float32Array(VERTICES * 2));
const most = (a: Float32Array, b: Float32Array) => {
  let max = 0;
  for (let i = 0; i < a.length; i += 2) max = Math.max(max, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]));
  return max;
};

describe('emotsiyalar', () => {
  it('yigirmadan ortiq, har biri yuzda boshqacha ko‘rinadi', () => {
    expect(EMOTIONS.length).toBeGreaterThan(20);
    expect(new Set(EMOTIONS.map((e) => e.label)).size).toBe(EMOTIONS.length);
    const shapes = EMOTIONS.map((e) => shape(e.id));
    const least = warp.eyeDistance * 0.02;
    for (let i = 0; i < shapes.length; i++) {
      for (let k = i + 1; k < shapes.length; k++) {
        expect(most(shapes[i], shapes[k]), `${EMOTIONS[i].id} / ${EMOTIONS[k].id}`).toBeGreaterThan(least);
      }
    }
  });

  it('yuz buzilmaydi: qiymatlar chekli, qovoqlar kesishib ketmaydi', () => {
    for (const e of EMOTIONS) {
      const p = shape(e.id);
      expect(p.every(Number.isFinite)).toBe(true);
      expect(most(p, warp.rest), e.id).toBeLessThan(warp.eyeDistance * 0.6);
      for (const eye of EYES) {
        for (let k = 2; k < 7; k++) {
          const opening = p[eye.lower[k] * 2 + 1] - p[eye.upper[k] * 2 + 1];
          expect(opening, `${e.id}: ko‘z`).toBeGreaterThan(-warp.eyeDistance * 0.03);
        }
      }
    }
  });

  it('ifoda asta almashadi, klipdan tashqarida xotirjam', () => {
    const moods = [{ at: 1, emotion: 'quvonch' as const }, { at: 3, emotion: 'gamgin' as const }];
    expect(expressionAt(moods, 0.5).smile).toBe(0);
    expect(expressionAt(moods, 2.5).smile).toBeGreaterThan(0.8);
    expect(expressionAt(moods, 3.1).smile).toBeLessThan(expressionAt(moods, 2.99).smile);
    expect(expressionAt(moods, 3.1).smile).toBeGreaterThan(expressionAt(moods, 4).smile);
    expect(expressionAt(moods, 4).smile).toBeLessThan(-0.6);
    expect(expressionAt(undefined, 4)).toEqual(expressionAt([], 0));
  });

  it('matndagi belgi mimikani tanlaydi, ovoz tovushlari joyida qoladi', () => {
    expect(takeMoodTag('[hayrat] Voy!')).toEqual({ emotion: 'hayrat', text: 'Voy!' });
    expect(takeMoodTag('[G‘amgin] Afsus.')).toEqual({ emotion: 'gamgin', text: 'Afsus.' });
    expect(takeMoodTag('[ko\'z qisish] Ha.').emotion).toBe('kozqisish');
    expect(takeMoodTag('[laugh] Ha.')).toEqual({ emotion: null, text: '[laugh] Ha.' });
  });

  it('ssenariy gaplari: belgi o‘z gapiga, ovozda va subtitrda chiqmaydi, kulgi bir marta eshitiladi', () => {
    const text = 'Salom. [kulgi] Zo‘r! [kulgi] Yana zo‘r. [jiddiy] 5 ta shart bor.';
    const [s] = scriptSentences([{ text, assetId: null, emotion: 'tabassum' }], 'narrator/book');
    expect(s.map((x) => x.emotion)).toEqual(['tabassum', 'kulgi', 'kulgi', 'jiddiy']);
    expect(s.map((x) => x.text)).toEqual(['Salom.', 'Zo‘r!', 'Yana zo‘r.', '5 ta shart bor.']);
    expect(s[1].spoken.startsWith('[laugh] ')).toBe(true);
    expect(s[2].spoken.startsWith('[')).toBe(false);
    expect(s[3].spoken).toContain('beshta');
    expect(s[3].spoken).not.toContain('[');
    expect([s[3].role, s[3].manner]).toEqual(['assistant_formal', 'serious']);
  });
});
