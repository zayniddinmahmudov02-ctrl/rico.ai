import { describe, expect, it } from 'vitest';
import { buildDuck, renderMix } from '../src/audio/mix';
import { buildMix } from '../src/audio/plan';
import { place } from '../src/core/timeline';
import { emptyProject, type Asset, type Project } from '../src/core/types';
import { newClip } from '../src/features/edit';
import { SR } from '../src/media/decode';
import type { Media } from '../src/media/library';
import { applyMotion } from '../src/motion/apply';
import { cameraAt } from '../src/motion/camera';
import { motionBeats, motionFrame, soundHits } from '../src/motion/plan';
import { SFX_GAIN, sfxWave } from '../src/motion/sfx';
import { MOTION_STYLES, type SfxName } from '../src/motion/styles';

const image = (id: string): Asset => ({ id, kind: 'image', name: id, size: 1, duration: 0, width: 900, height: 1600, hasAudio: false });
const noMedia = { get: () => undefined } as unknown as Media;

/** 12 va 6 soniyalik ikki klip */
function project(): Project {
  const p = emptyProject();
  p.assets = [image('a'), image('b')];
  p.clips = [newClip(p.assets[0], 12), newClip(p.assets[1], 6)];
  return p;
}

describe('motion', () => {
  it('10 ta tur, har biri o‘z nomi bilan', () => {
    expect(MOTION_STYLES).toHaveLength(10);
    expect(new Set(MOTION_STYLES.map((s) => s.id)).size).toBe(10);
    expect(new Set(MOTION_STYLES.map((s) => s.label)).size).toBe(10);
  });

  it('tur tanlanganda subtitr almashadi, o‘chirilganda avvalgisi qaytadi', () => {
    const p = project();
    p.subtitle.preset = 'karaoke';
    p.subtitle.highlight = '#123456';
    applyMotion(p, 'futuristik');
    expect(p.subtitle.preset).toBe('m-futuristik');
    applyMotion(p, 'animatik');
    expect(p.subtitle).toMatchObject({ preset: 'm-animatik', highlight: '#ffd23f' });
    applyMotion(p, null);
    expect(p.motionEdit).toBeNull();
    expect(p.subtitle).toMatchObject({ preset: 'karaoke', highlight: '#123456' });
  });

  it('subtitr uslubi qo‘lda almashtirilgan bo‘lsa, o‘chirishda tegilmaydi', () => {
    const p = project();
    applyMotion(p, 'neon');
    p.subtitle.preset = 'quti';
    applyMotion(p, null);
    expect(p.subtitle.preset).toBe('quti');
  });

  it('urg‘ular: boshi, klip almashishi va uzun klip ichida', () => {
    const p = project();
    const beats = motionBeats(place(p.clips), [], [], 18);
    expect(beats[0]).toMatchObject({ t: 0, kind: 'intro' });
    expect(beats.filter((b) => b.kind === 'cut').map((b) => b.t)).toEqual([12]);
    expect(beats.filter((b) => b.kind === 'beat').length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < beats.length; i++) expect(beats[i].t - beats[i - 1].t).toBeGreaterThan(0.9);
  });

  it('yozuv chiqqan joyga alohida urg‘u tushadi', () => {
    const p = project();
    const title = { id: 't', text: 'Narx', style: 'badge' as const, color: '#fff', background: '#000', x: 0.5, y: 0.3, size: 1, start: 3.4, duration: 2 };
    const beats = motionBeats(place(p.clips), [], [title], 18);
    expect(beats.find((b) => b.kind === 'title')?.t).toBe(3.4);
    expect(beats.filter((b) => Math.abs(b.t - 3.4) < 0.8)).toHaveLength(1);
  });

  it('har turda kamera kadrdan chiqib ketmaydi', () => {
    for (const style of MOTION_STYLES) {
      const p = project();
      applyMotion(p, style.id);
      const motion = motionFrame(p)!;
      for (let t = 0; t <= 18; t += 1 / 30) {
        const fx = cameraAt(motion, t);
        expect(fx.zoom).toBeGreaterThanOrEqual(1);
        expect(fx.zoom).toBeLessThan(2);
        expect([fx.x, fx.y, fx.angle, fx.blur, ...fx.flash].every(Number.isFinite)).toBe(true);
        expect(Math.abs(fx.x)).toBeLessThanOrEqual(0.45);
      }
      expect(cameraAt(motion, 0).flash[3]).toBeLessThanOrEqual(0.6);
    }
  });

  it('ovoz effektlari eshitiladi va shiqillamaydi', () => {
    for (const name of Object.keys(SFX_GAIN) as SfxName[]) {
      const wave = sfxWave(name);
      let peak = 0;
      for (const v of wave) peak = Math.max(peak, Math.abs(v));
      expect(peak, name).toBeGreaterThan(0.5);
      expect(peak, name).toBeLessThanOrEqual(0.901);
      expect(Math.abs(wave.at(-1)!), name).toBeLessThan(1e-6);
    }
  });

  it('har turning effektlari miksga qo‘shiladi, o‘chirilsa yo‘qoladi', () => {
    for (const style of MOTION_STYLES) {
      const p = project();
      expect(buildMix(p, noMedia).items).toHaveLength(0);
      applyMotion(p, style.id);
      const mix = buildMix(p, noMedia);
      expect(mix.items.length, style.id).toBe(soundHits(motionFrame(p)!, []).length);
      expect(mix.items.length, style.id).toBeGreaterThan(0);
      expect(mix.items.every((i) => i.sfx && i.start >= 0 && i.length > 0)).toBe(true);
      // klip almashgan joyda ovoz bor
      const [left] = renderMix(mix, Math.round(11.9 * SR), Math.round(0.4 * SR));
      expect(Math.max(...left.map(Math.abs)), style.id).toBeGreaterThan(0.01);
    }
  });

  it('effektlar musiqani pasaytirmaydi', () => {
    const p = project();
    applyMotion(p, 'dinamik');
    const { items, length } = buildMix(p, noMedia);
    expect(Math.min(...buildDuck(items, length, 14))).toBe(1);
  });
});

describe('umumiy balandliklar («Ovoz» bo‘limi)', () => {
  const pcm = () => ({ left: new Float32Array(SR * 18).fill(0.2), right: new Float32Array(SR * 18).fill(0.2) });
  const decoded = pcm();
  const media = { get: () => ({ decoded }) } as unknown as Media;

  /** matn ovozi, musiqa va «Motion» effektlari bor loyiha */
  function sounding() {
    const p = project();
    p.mix.normalize = false;
    const track = { anchor: null, start: 0, in: 0, duration: 18, volume: 1, fadeIn: 0, fadeOut: 0, loop: false };
    p.audio = [{ ...track, id: 'v', assetId: 'v', role: 'voice' }, { ...track, id: 'm', assetId: 'm', role: 'music' }];
    applyMotion(p, 'dinamik');
    return p;
  }
  const gains = (p: Project) => {
    const { items } = buildMix(p, media);
    const clips = new Set(p.clips.map((c) => c.id));
    const rest = items.slice(clips.size);
    return {
      voice: rest.find((i) => !i.music && !i.sfx)!.gain,
      music: rest.find((i) => i.music)!.gain,
      sfx: Math.max(...rest.filter((i) => i.sfx).map((i) => i.gain)),
    };
  };

  it('effektlar odatda yarim balandlikda', () => {
    expect(gains(sounding()).sfx).toBeCloseTo(Math.max(SFX_GAIN.impact, SFX_GAIN.whoosh, SFX_GAIN.swish) * 0.5);
  });

  it('har surgich faqat o‘z ovozini o‘zgartiradi', () => {
    const p = sounding();
    const before = gains(p);
    p.mix.voiceVolume = 0.5;
    expect(gains(p)).toEqual({ ...before, voice: before.voice * 0.5 });
    p.mix.musicVolume = 0;
    expect(gains(p)).toEqual({ ...before, voice: before.voice * 0.5, music: 0 });
    p.mix.sfxVolume = 1;
    expect(gains(p).sfx).toBeCloseTo(before.sfx * 2);
  });
});
