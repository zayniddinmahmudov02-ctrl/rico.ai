import { describe, expect, it } from 'vitest';
import { autoKeyframes, emphasisSpans } from '../src/anim/auto';
import { computeFrame } from '../src/anim/frame';
import { Motion } from '../src/anim/motion';
import { makePose, neutralPose, type Keyframe } from '../src/anim/pose';
import { makeTemplate, MOUTH } from '../src/face/template';
import { deform } from '../src/mesh/deform';
import { buildMesh } from '../src/mesh/triangulate';
import { align } from '../src/speech/align';
import { analyze } from '../src/speech/audio';
import { synthesize } from '../src/speech/testVoice';
import { parseText } from '../src/speech/uzbek';
import { mouthAt, VISEMES } from '../src/speech/visemes';
import { emptyState } from '../src/state/store';

/** ~22 soniyalik reklama matni */
const TEXT = 'Assalomu alaykum, aziz mijozlar! Bugun do‘konimizda katta chegirma boshlandi. Sifatli poyabzal, chiroyli sumkalar va bolalar kiyimi sizni kutmoqda. Faqat uch kun davomida! Shoshiling, imkoniyatni boy bermang. Manzilimiz: Chilonzor tumani. Hoziroq keling!';

const voice = synthesize(TEXT);
const duration = voice.samples.length / voice.sampleRate;
const analysis = analyze(voice.samples, voice.sampleRate);
const { phones, words } = align(parseText(TEXT), analysis);

/** haqiqiy (ovozdagi) pauzalar */
const pauses: [number, number][] = [[0, voice.truth[0].start]];
voice.truth.forEach((p, i) => {
  const prev = voice.truth[i - 1];
  if (prev && p.start - prev.end >= 0.25) pauses.push([prev.end, p.start]);
});
pauses.push([voice.truth.at(-1)!.end, duration]);

const size = { width: 900, height: 1200, ring: 1.22 };
const points = makeTemplate(450, 500, 220);
const mesh = buildMesh(points, size);
const state = { ...emptyState(), points, phones, words };
const motion = new Motion(1);

const lipGap = (positions: Float32Array) => Math.max(...mesh.mouth.upper.map((u, i) => {
  const l = mesh.mouth.lower[i];
  return Math.hypot(positions[l * 2] - positions[u * 2], positions[l * 2 + 1] - positions[u * 2 + 1]);
}));

describe('22 soniyalik ovoz', () => {
  it('davomiyligi 20–25 s', () => {
    expect(duration).toBeGreaterThan(20);
    expect(duration).toBeLessThan(25);
  });

  it('har bir tovush ovozdan 80 ms dan ko‘p farq qilmaydi', () => {
    const errors = phones.map((p, i) => Math.abs((p.start + p.end - voice.truth[i].start - voice.truth[i].end) / 2));
    console.log(`22 s: ${duration.toFixed(1)} s, eng katta farq ${(Math.max(...errors) * 1000).toFixed(0)} ms`);
    expect(Math.max(...errors)).toBeLessThan(0.08);
  });

  it('pauzalarda lablar yopiq (30 kadr/s, kadrning o‘zida)', () => {
    let worst = 0;
    for (const [a, b] of pauses) {
      for (let f = Math.ceil((a + 0.12) * 30); f / 30 < b - 0.12; f++) {
        const { deformed } = computeFrame(mesh, state, motion, analysis, f / 30);
        worst = Math.max(worst, lipGap(deformed.positions));
      }
    }
    // tinch holatdagi andozada ichki lablar orasi ~2 px
    expect(worst).toBeLessThan(lipGap(mesh.rest) + 0.5);
  });

  it('nutq boshlanganda og‘iz 120 ms ichida ochiladi', () => {
    for (const [, b] of pauses.slice(0, -1)) {
      let opened = Infinity;
      for (let t = b - 0.08; t < b + 0.4; t += 1 / 120) {
        const m = mouthAt(phones, t);
        if (m.open > 0.05 || m.close > 0.5 || m.tuck > 0.5) {
          opened = t;
          break;
        }
      }
      expect(Math.abs(opened - b), `pauza oxiri ${b.toFixed(2)} s`).toBeLessThan(0.12);
    }
  });
});

describe('og‘iz shakllari', () => {
  const one = (viseme: keyof typeof VISEMES, energy = 0.8) =>
    mouthAt([{ id: 1, ch: 'x', viseme, start: 1, end: 1.3, word: 0 }], 1.15, energy);

  it('baland ovozda ochilish kattaroq', () => {
    expect(one('A', 1).open).toBeGreaterThan(one('A', 0.4).open * 1.5);
  });

  it('o, u da lablar dumaloqlashadi', () => {
    const corner = (p: Float32Array, i: number) => p[i * 2];
    const width = (v: keyof typeof VISEMES) => {
      const d = deform(mesh, points, neutralPose(), one(v), 0);
      return corner(d.positions, MOUTH.cornerR) - corner(d.positions, MOUTH.cornerL);
    };
    for (const v of ['O', 'OO', 'U'] as const) expect(width(v), v).toBeLessThan(width('A') - 8);
    expect(width('U')).toBeLessThan(width('I') - 40);
  });

  it('f, v da pastki lab yuqori tishlar sathiga ko‘tariladi', () => {
    const d = deform(mesh, points, neutralPose(), one('FV'), 0);
    const lower = d.positions[MOUTH.lowerInner[2] * 2 + 1];
    // tishlar choki chizig‘idan pastga tushib turadi — lab undan pastda bo‘lmasligi kerak
    expect(lower).toBeLessThanOrEqual(mesh.rest[MOUTH.lowerInner[2] * 2 + 1]);
    expect(lipGap(d.positions)).toBeGreaterThan(3);
  });

  it('eng katta ochilish va bosh harakatida teri ag‘darilib qolmaydi', () => {
    const area = (p: Float32Array, i: number) => {
      const [a, b, c] = [mesh.tris[i], mesh.tris[i + 1], mesh.tris[i + 2]];
      return (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[c * 2] - p[a * 2]) * (p[b * 2 + 1] - p[a * 2 + 1]);
    };
    for (const v of ['A', 'O', 'U', 'FV'] as const) {
      for (const pose of [neutralPose(), makePose({ headNod: 0.6, headTilt: 0.4, smile: 0.4 })]) {
        const d = deform(mesh, points, pose, one(v, 1), 0);
        let flipped = 0;
        for (let i = 0; i < mesh.tris.length; i += 3) {
          const before = area(mesh.rest, i);
          const after = area(d.positions, i);
          if (Math.abs(before) > 20 && Math.abs(after) > 4 && Math.sign(before) !== Math.sign(after)) flipped++;
        }
        expect(flipped, v).toBe(0);
      }
    }
  });
});

describe('tabiiy harakat', () => {
  it('ko‘z 2–6 soniyada bir pirpiraydi', () => {
    const m = new Motion(1);
    const starts: number[] = [];
    for (let t = 0, was = false; t < 300; t += 1 / 60) {
      const is = m.blink(t, 1) > 0.5;
      if (is && !was) starts.push(t);
      was = is;
    }
    const gaps = starts.slice(1).map((s, i) => s - starts[i]);
    expect(Math.min(...gaps)).toBeGreaterThan(1.9);
    expect(Math.max(...gaps)).toBeLessThan(6.1);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(2);
  });
});

describe('avto mimika', () => {
  const marked = words.map((w, i) => ({ ...w, emphasis: i === 3 || i === 9 ? 1 : 0 }));
  const keys = autoKeyframes(neutralPose(), [], phones, marked, duration);
  const span = emphasisSpans(phones, marked);

  it('boshida va oxirida yengil tabassum', () => {
    expect(keys[0].t).toBe(0);
    expect(keys[0].values.smile).toBeGreaterThan(0.2);
    expect(keys.at(-1)!.values.smile).toBeGreaterThan(0.2);
  });

  it('★ so‘zda qosh ko‘tariladi va bosh qimirlaydi, keyin qaytadi', () => {
    expect(span.length).toBe(2);
    const state = { ...emptyState(), points, phones, words: marked, keyframes: keys };
    for (const [from, to] of span) {
      const up = computeFrame(mesh, state, motion, analysis, (from + to) / 2);
      expect(up).toBeTruthy();
      const raised = keys.filter((k) => k.t <= (from + to) / 2).at(-1)!;
      expect(raised.values.browL).toBeGreaterThan(0.4);
      expect(raised.values.headNod).toBeGreaterThan(0.2);
      expect(keys.find((k) => k.t > to - 0.1)!.values.browL).toBeLessThan(0.2);
    }
  });

  it('qayta bosilganda qo‘lda qo‘shilgan va tahrirlangan kadrlar saqlanadi', () => {
    const manual: Keyframe = { id: 99, t: 5, preset: 'xursand', values: makePose({ smile: 1 }), transition: 0.3 };
    const edited: Keyframe = { ...keys[1], id: 100, auto: undefined };
    const again = autoKeyframes(neutralPose(), [...keys, manual, edited], phones, marked, duration);
    expect(again).toContain(manual);
    expect(again).toContain(edited);
    expect(again.filter((k) => k.auto).length).toBe(keys.length);
    expect(new Set(again.map((k) => k.id)).size).toBe(again.length);
  });
});
