import { describe, expect, it } from 'vitest';
import { computeFrame } from '../src/anim/frame';
import { Motion } from '../src/anim/motion';
import { makePose, neutralPose, poseAt, PRESETS, type Keyframe } from '../src/anim/pose';
import { makeTemplate, MOUTH } from '../src/face/template';
import { mouthOpening, TEETH_MIN_OPEN } from '../src/gl/renderer';
import { deform } from '../src/mesh/deform';
import { buildMesh } from '../src/mesh/triangulate';
import { mouthTrack, speechMouth, stressTimes } from '../src/mouth/face';
import { parseTeeth } from '../src/mouth/settings';
import { align } from '../src/speech/align';
import { analyze } from '../src/speech/audio';
import { synthesize } from '../src/speech/testVoice';
import { parseText, wordToPhones } from '../src/speech/uzbek';
import type { TimedPhone, Viseme } from '../src/speech/visemes';
import { parseProject, serialize } from '../src/state/project';
import { emptyState } from '../src/state/store';

const points = makeTemplate(450, 500, 220);
const mesh = buildMesh(points, { width: 900, height: 1200, ring: 1.22 });
const motion = new Motion(1);

let id = 0;
const ph = (viseme: Viseme, start: number, end: number): TimedPhone => ({ id: ++id, ch: viseme.toLowerCase(), viseme, start, end, word: 0 });

// "a", "m", "o", keyin pauza
const AMO = [ph('A', 1.0, 1.24), ph('MBP', 1.24, 1.32), ph('O', 1.32, 1.58)];
const state = { ...emptyState(), points, phones: AMO, words: [{ text: 'amo', emphasis: 0 }] };

const at = (t: number, s = state) => computeFrame(mesh, s, motion, null, t).deformed.positions;
const opening = (t: number, s = state) => Math.max(...mouthOpening(mesh, at(t, s)));
const width = (p: Float32Array) => p[MOUTH.cornerR * 2] - p[MOUTH.cornerL * 2];
const frames = (from: number, to: number) => {
  const out: number[] = [];
  for (let f = Math.ceil(from * 30); f / 30 <= to; f++) out.push(f / 30);
  return out;
};

describe('tish va til: a, o, m', () => {
  it('"a" da og‘iz ochiq, jag‘ ochilishi og‘iz kengligining ~35% gacha', () => {
    const open = opening(1.12);
    expect(open).toBeGreaterThan(0.25);
    expect(open).toBeLessThan(0.37);
  });

  it('"o" da og‘iz ochiq, lekin "a" dan torroq (dumaloq)', () => {
    expect(opening(1.45)).toBeGreaterThan(0.15);
    expect(width(at(1.45))).toBeLessThan(width(at(1.12)) - 15);
  });

  it('"m" da har bir 30 kadr/s kadrida lablar yopiq — tish chizilmaydi', () => {
    const inside = frames(1.26, 1.3);
    expect(inside.length).toBeGreaterThan(0);
    for (const t of inside) expect(opening(t), `t=${t.toFixed(3)}`).toBeLessThanOrEqual(TEETH_MIN_OPEN);
  });

  it('pauzada (boshida va oxiridagi avtomatik tabassum bilan ham) tish chizilmaydi', () => {
    for (const t of [...frames(0, 0.88), ...frames(1.7, 4.95)]) {
      expect(opening(t), `t=${t.toFixed(2)}`).toBeLessThanOrEqual(TEETH_MIN_OPEN);
    }
  });

  it('til: L, T, D, N da ko‘tariladi, A da pastda', () => {
    const tongue = (v: Viseme) => speechMouth([ph(v, 1, 1.3)], 1.15, 0.8).tongue;
    expect(tongue('L')).toBeGreaterThan(0.9);
    expect(tongue('TDN')).toBeGreaterThan(0.7);
    expect(tongue('A')).toBe(0);
  });
});

describe('Mimika ulanishi', () => {
  it('tovushlar Mimika bo‘laklariga to‘g‘ri o‘tadi, pauza — sil', () => {
    const word = (w: string, t0: number) => wordToPhones(w).map((p, i): TimedPhone => ({
      id: i, ch: p.ch, viseme: p.viseme, start: t0 + i * 0.1, end: t0 + (i + 1) * 0.1, word: 0,
    }));
    const track = mouthTrack([...word('o‘rmon', 0.3), ...word('shaxar', 1.5)]);
    expect(track.map((s) => s.v)).toEqual(['sil', 'o', 'tdn', 'bmp', 'o', 'tdn', 'sil', 'sz', 'a', 'kg', 'a', 'tdn']);
    expect(track[6]).toEqual({ start: expect.closeTo(0.8), end: 1.5, v: 'sil' });
    expect(mouthTrack([...word('chig‘iq', 0), ...word('fil', 0.5)]).map((s) => s.v).join(' ')).toBe('sz i kg i kg fv i l');
  });

  it('harakatlar silliq (1/120 s da sakrash yo‘q)', () => {
    const TEXT = 'Assalomu alaykum, do‘stlar. Bugun biz yangi mavzuni boshlaymiz.';
    const voice = synthesize(TEXT);
    const { phones } = align(parseText(TEXT), analyze(voice.samples, voice.sampleRate));
    let prev = speechMouth(phones, 0, 0.8);
    let worst = 0;
    for (let t = 1 / 120; t < 4; t += 1 / 120) {
      const now = speechMouth(phones, t, 0.8);
      worst = Math.max(worst, Math.abs(now.open - prev.open), Math.abs(now.wide - prev.wide), Math.abs(now.tongue - prev.tongue));
      prev = now;
    }
    expect(worst).toBeLessThan(0.3);
  });

  it('eng katta ochilish, bosh harakati va nafasda teri ag‘darilmaydi', () => {
    const area = (p: Float32Array, i: number) => {
      const [a, b, c] = [mesh.tris[i], mesh.tris[i + 1], mesh.tris[i + 2]];
      return (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[c * 2] - p[a * 2]) * (p[b * 2 + 1] - p[a * 2 + 1]);
    };
    const mouth = speechMouth([ph('A', 1, 1.4)], 1.2, 1);
    for (const breath of [-1, 1]) {
      const d = deform(mesh, points, makePose({ headNod: 0.6, headTurn: 0.3, smile: 0.7 }), mouth, 0, { autoSmile: 0.7, breath });
      let flipped = 0;
      for (let i = 0; i < mesh.tris.length; i += 3) {
        const before = area(mesh.rest, i);
        const after = area(d.positions, i);
        if (Math.abs(before) > 20 && Math.abs(after) > 4 && Math.sign(before) !== Math.sign(after)) flipped++;
      }
      expect(flipped).toBe(0);
    }
  });

  it('ko‘rinish = eksport: bir xil vaqt — bir xil kadr', () => {
    const a = computeFrame(mesh, state, new Motion(1), null, 1.37).deformed.positions;
    const b = computeFrame(mesh, state, new Motion(1), null, 1.37).deformed.positions;
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe('qo‘lda berilgan mimika ustun', () => {
  const words = [{ text: 'amo', emphasis: 1 }];
  const apply = (t: number, base = neutralPose(), w = words) =>
    motion.apply(t, base, state.motion, AMO, w, 5);

  it('avtomatik tabassum boshida va oxirida bor', () => {
    expect(apply(0.2).autoSmile).toBeGreaterThan(0.4);
    expect(apply(4.9).autoSmile).toBeGreaterThan(0.4);
    expect(apply(2.5).autoSmile).toBeLessThan(0.15);
  });

  it('qo‘lda tabassum yoki xafalik berilsa avtomatik tabassum qo‘shilmaydi', () => {
    for (const smile of [0.8, -0.5]) {
      const r = apply(0.2, makePose({ smile }));
      expect(r.autoSmile).toBe(0);
      expect(r.pose.smile).toBe(smile);
    }
  });

  it('kalit kadrdagi holat ham ustun (tabassumsiz "Hayron" ham)', () => {
    for (const preset of PRESETS.filter((p) => p.id !== 'oddiy')) {
      const key: Keyframe = { id: 1, t: 0, preset: preset.id, values: makePose(preset.values), transition: 0 };
      const base = poseAt(0.2, neutralPose(), [key]);
      expect(apply(0.2, base).pose.smile, preset.id).toBe(base.smile);
    }
  });

  it('★ so‘zda qosh ko‘tariladi, qo‘lda qosh berilsa yo‘q; kuchsiz ★ — kuchsizroq', () => {
    expect(stressTimes(AMO, words)).toEqual([{ t: 1.0, strength: 1 }]);
    const peak = apply(1.06).pose.browL;
    expect(peak).toBeGreaterThan(0.3);
    expect(apply(1.06, makePose({ browL: -0.45, browR: -0.45 })).pose.browL).toBe(-0.45);
    const weak = apply(1.06, neutralPose(), [{ text: 'amo', emphasis: 0.3 }]).pose.browL;
    expect(weak).toBeCloseTo(peak * 0.3, 5);
  });
});

describe('tish sozlamalari loyiha bilan saqlanadi', () => {
  it('saqlash → ochish', () => {
    const s = { ...emptyState(), teeth: { gender: 'ayol' as const, scale: 1.1, shift: -0.2 } };
    expect(parseProject(serialize(s)).teeth).toEqual({ gender: 'ayol', scale: 1.1, shift: -0.2 });
  });

  it('eski loyiha va noto‘g‘ri qiymatlar', () => {
    expect(parseTeeth(undefined)).toEqual({ gender: 'erkak', scale: 1, shift: 0 });
    expect(parseTeeth({ gender: 'x', scale: 9, shift: -3 })).toEqual({ gender: 'erkak', scale: 1.2, shift: -0.5 });
  });
});
