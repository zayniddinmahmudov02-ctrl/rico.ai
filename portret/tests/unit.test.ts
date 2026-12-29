import { describe, expect, it } from 'vitest';
import { numberToUzbek, parseText, wordToPhones } from '../src/speech/uzbek';
import { analyze } from '../src/speech/audio';
import { align } from '../src/speech/align';
import { synthesize } from '../src/speech/testVoice';
import { mouthAt } from '../src/speech/visemes';
import { fitTemplate, IDX, makeTemplate, MOUTH } from '../src/face/template';
import { buildMesh } from '../src/mesh/triangulate';
import { deform } from '../src/mesh/deform';
import { makePose, neutralPose, poseAt, PRESETS } from '../src/anim/pose';
import { restShape, VISEMES } from '../src/speech/visemes';
import { Motion } from '../src/anim/motion';

const chars = (w: string) => wordToPhones(w).map((p) => p.ch);

describe('o‘zbek matni', () => {
  it('o‘, g‘, sh, ch, ng alohida tovush', () => {
    expect(chars('o‘g‘il')).toEqual(['o‘', 'g‘', 'i', 'l']);
    expect(chars('shaftoli')).toEqual(['sh', 'a', 'f', 't', 'o', 'l', 'i']);
    expect(chars('choynak')).toEqual(['ch', 'o', 'y', 'n', 'a', 'k']);
    expect(chars('tong')).toEqual(['t', 'o', 'ng']);
  });

  it('apostrofning turli belgilari bir xil ishlaydi', () => {
    for (const a of ['\'', '’', 'ʻ', '`', '‘']) expect(chars(`o${a}zbek`)).toEqual(['o‘', 'z', 'b', 'e', 'k']);
  });

  it('ng‘ — n va g‘; tutuq belgisi tovush bermaydi', () => {
    expect(chars('qo‘ng‘iroq')).toEqual(['q', 'o‘', 'n', 'g‘', 'i', 'r', 'o', 'q']);
    expect(chars('ma’no')).toEqual(['m', 'a', 'n', 'o']);
    expect(chars('Is’hoq')).toEqual(['i', 's', 'h', 'o', 'q']);
  });

  it('M, B, P lab yopuvchi vizema', () => {
    for (const c of ['m', 'b', 'p']) expect(wordToPhones(c)[0].viseme).toBe('MBP');
  });

  it('sonlar so‘zga aylanadi', () => {
    expect(numberToUzbek(2026)).toBe('ikki ming yigirma olti');
    expect(numberToUzbek(105)).toBe('bir yuz besh');
    expect(parseText('5 ta').map((w) => w.text)).toEqual(['besh', 'ta']);
  });

  it('tinish va ta’kid', () => {
    const w = parseText('Salom, dunyo! *Bu* JUDA yaxshi.');
    expect(w.map((x) => x.punct)).toEqual([',', '.', '', '', '.']);
    expect(w.map((x) => x.emphatic)).toEqual([false, true, true, true, false]);
  });
});

const TEXT = 'Assalomu alaykum, do‘stlar. Bugun biz yangi mavzuni boshlaymiz. Marhamat, diqqat bilan tinglang!';

describe('vaqt taqsimoti (chegaralari ma’lum sun’iy ovoz)', () => {
  const voice = synthesize(TEXT);
  const analysis = analyze(voice.samples, voice.sampleRate);
  const result = align(parseText(TEXT), analysis);

  it('pauzalar topiladi', () => {
    expect(analysis.segments.length).toBeGreaterThanOrEqual(4);
  });

  it('tovushlar tartibli, ustma-ust emas', () => {
    expect(result.phones.length).toBe(voice.truth.length);
    result.phones.forEach((p, i) => {
      expect(p.end).toBeGreaterThan(p.start);
      if (i) expect(p.start).toBeGreaterThanOrEqual(result.phones[i - 1].end - 1e-9);
    });
  });

  it('tovush markazlari haqiqiy vaqtga yaqin', () => {
    const errors = result.phones.map((p, i) => Math.abs((p.start + p.end - voice.truth[i].start - voice.truth[i].end) / 2));
    errors.sort((a, b) => a - b);
    const median = errors[errors.length >> 1];
    const p90 = errors[Math.floor(errors.length * 0.9)];
    console.log(`vaqt xatosi: mediana ${(median * 1000).toFixed(0)} ms, 90% ${(p90 * 1000).toFixed(0)} ms, eng katta ${(errors.at(-1)! * 1000).toFixed(0)} ms`);
    expect(median).toBeLessThan(0.05);
    expect(p90).toBeLessThan(0.12);
  });

  it('M, B, P har bir 30 fps to‘rida lablarni to‘liq yopadi', () => {
    for (const p of result.phones.filter((x) => x.viseme === 'MBP')) {
      for (const offset of [0, 1 / 90, 2 / 90]) {
        let closed = false;
        for (let f = 0; f < voice.samples.length / voice.sampleRate * 30; f++) {
          const t = f / 30 + offset;
          if (t > p.start - 0.02 && t < p.end + 0.02 && mouthAt(result.phones, t).close >= 0.999) closed = true;
        }
        expect(closed, `${p.ch} @ ${p.start.toFixed(2)}`).toBe(true);
      }
    }
  });

  it('shakllar silliq almashadi', () => {
    let worst = 0;
    let prev = mouthAt(result.phones, 0);
    for (let t = 1 / 120; t < 3; t += 1 / 120) {
      const now = mouthAt(result.phones, t);
      worst = Math.max(worst, Math.abs(now.open - prev.open), Math.abs(now.wide - prev.wide));
      prev = now;
    }
    expect(worst).toBeLessThan(0.3);
  });
});

describe('to‘r va deformatsiya', () => {
  const size = { width: 900, height: 1200, ring: 1.22 };
  const points = makeTemplate(450, 500, 220);
  const mesh = buildMesh(points, size);

  const lipGap = (positions: Float32Array) => Math.max(...mesh.mouth.upper.map((u, i) => {
    const l = mesh.mouth.lower[i];
    return Math.hypot(positions[l * 2] - positions[u * 2], positions[l * 2 + 1] - positions[u * 2 + 1]);
  }));

  it('ogohlantirishsiz quriladi', () => {
    expect(mesh.warnings).toEqual([]);
    expect(mesh.tris.length / 3).toBeGreaterThan(300);
  });

  it('tinch holatda tugunlar qimirlamaydi', () => {
    const d = deform(mesh, points, neutralPose(), restShape(), 0);
    let max = 0;
    for (let i = 0; i < d.positions.length; i++) max = Math.max(max, Math.abs(d.positions[i] - mesh.rest[i]));
    expect(max).toBeLessThan(0.01);
  });

  it('MBP — lablar to‘liq yopiq, hatto "hayron" mimikasida ham', () => {
    for (const preset of PRESETS) {
      const d = deform(mesh, points, makePose(preset.values), VISEMES.MBP.shape, 0);
      expect(lipGap(d.positions), preset.id).toBeLessThan(0.01);
    }
    const open = deform(mesh, points, neutralPose(), VISEMES.A.shape, 0);
    expect(lipGap(open.positions)).toBeGreaterThan(40);
  });

  it('qo‘zg‘almas tugunlar har qanday holatda joyida', () => {
    const d = deform(mesh, points, makePose({ headNod: 1, headTurn: 1, headTilt: 1, jawOpen: 1 }), VISEMES.A.shape, 0);
    mesh.verts.forEach((v, i) => {
      if (!v.fixed) return;
      expect(d.positions[i * 2]).toBeCloseTo(mesh.rest[i * 2], 2);
      expect(d.positions[i * 2 + 1]).toBeCloseTo(mesh.rest[i * 2 + 1], 2);
    });
  });

  it('qiya va kichik yuzda ham buzilmaydi', () => {
    const c = Math.cos(0.3);
    const s = Math.sin(0.3);
    const rotated = makeTemplate(0, 0, 90).map((p) => ({ x: 300 + p.x * c - p.y * s, y: 300 + p.x * s + p.y * c }));
    const m = buildMesh(rotated, { width: 600, height: 700, ring: 1.22 });
    expect(m.warnings).toEqual([]);
  });

  it('besh bosishli moslash bosilgan nuqtalarni saqlaydi', () => {
    const a = {
      eyeL: { x: 200, y: 300 }, eyeR: { x: 320, y: 306 }, mouthL: { x: 222, y: 450 }, mouthR: { x: 312, y: 452 },
      chin: { x: 268, y: 530 },
    };
    const fit = fitTemplate(a);
    const near = (name: string, p: { x: number; y: number }, tol: number) =>
      expect(Math.hypot(fit[IDX[name]].x - p.x, fit[IDX[name]].y - p.y)).toBeLessThan(tol);
    near('pupilL', a.eyeL, 1.5);
    near('mouth.cornerL', a.mouthL, 4);
    near('mouth.cornerR', a.mouthR, 4);
    near('chin.1', a.chin, 2);
    expect(buildMesh(fit, { width: 600, height: 800, ring: 1.22 }).warnings).toEqual([]);
  });

  it('nuqtalar kesishsa dastur yiqilmaydi', () => {
    const broken = points.map((p) => ({ ...p }));
    broken[MOUTH.upperInner[0]] = { x: 450, y: 900 };
    expect(() => buildMesh(broken, size)).not.toThrow();
  });
});

describe('mimika va harakat', () => {
  it('kalit kadrlar silliq o‘tadi', () => {
    const keys = [{ id: 1, t: 1, preset: 'xursand', values: makePose({ smile: 1 }), transition: 0.4 }];
    expect(poseAt(0.9, neutralPose(), keys).smile).toBe(0);
    expect(poseAt(1.2, neutralPose(), keys).smile).toBeCloseTo(0.5);
    expect(poseAt(3, neutralPose(), keys).smile).toBe(1);
  });

  it('harakat takrorlanuvchan (eksport = ko‘rish)', () => {
    const a = new Motion(5);
    const b = new Motion(5);
    for (const t of [0, 1.3, 7.77, 30]) {
      expect(a.blink(t, 1)).toBe(b.blink(t, 1));
      expect(a.gaze(t)).toEqual(b.gaze(t));
    }
    let blinks = 0;
    for (let t = 0, was = false; t < 60; t += 1 / 30) {
      const is = a.blink(t, 1) > 0.9;
      if (is && !was) blinks++;
      was = is;
    }
    expect(blinks).toBeGreaterThan(8);
    expect(blinks).toBeLessThan(35);
  });
});
