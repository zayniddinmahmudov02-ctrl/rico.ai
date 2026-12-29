/** Bitta kadr: ko‘rish oynasi ham, eksport ham aynan shu funksiyani chaqiradi. */
import { frameOf, IDX, toImage, type Pt } from '../face/template';
import { deform, type Deformed } from '../mesh/deform';
import type { Mesh } from '../mesh/triangulate';
import type { View } from '../gl/renderer';
import { speechMouth } from '../mouth/face';
import type { TeethSettings } from '../mouth/settings';
import { energyAt, type Analysis } from '../speech/audio';
import type { MouthShape } from '../speech/visemes';
import type { EditState } from '../state/store';
import type { Motion } from './motion';
import { poseAt } from './pose';

/** Og‘iz shakli va og‘iz ichini chizish sozlamasi (tish). */
export type FrameMouth = MouthShape & { teeth: TeethSettings };

/** Video uzunligi: ovoz bo‘lsa uning davomiyligi (App.duration bilan bir xil). */
export function clipDuration(state: EditState, analysis: Analysis | null): number {
  if (analysis) return analysis.duration;
  return Math.max(5, (state.phones.at(-1)?.end ?? 0) + 0.5, ...state.keyframes.map((k) => k.t + k.transition + 1));
}

export function computeFrame(
  mesh: Mesh, state: EditState, motion: Motion, analysis: Analysis | null, t: number,
): { deformed: Deformed; mouth: FrameMouth } {
  const base = poseAt(t, state.base, state.keyframes);
  const { pose, blink, autoSmile, breath } = motion.apply(
    t, base, state.motion, state.phones, state.words, clipDuration(state, analysis));
  // balandlik ±20 ms bo‘yicha silliqlanadi (simmetrik — kechikish bermaydi)
  const loudness = analysis
    ? (energyAt(analysis, t - 0.02) + 2 * energyAt(analysis, t) + energyAt(analysis, t + 0.02)) / 4
    : 0.8;
  const mouth = speechMouth(state.phones, t, loudness);
  return {
    deformed: deform(mesh, state.points, pose, mouth, blink, { autoSmile, breath }),
    mouth: { ...mouth, teeth: state.teeth },
  };
}

export type FramingMode = 'auto' | 'cover' | 'contain';

/** Rasmni 9:16 kadrga joylashtirish. */
export function framing(
  imageW: number, imageH: number, points: Pt[], mode: FramingMode, outW: number, outH: number,
): { view: View; contain: boolean } {
  const face = frameOf(points);
  const center = toImage(face, 0, 0.45);
  const cover = Math.max(outW / imageW, outH / imageH);
  const headWidth = Math.hypot(points[IDX['head.7']].x - points[IDX['head.1']].x, points[IDX['head.7']].y - points[IDX['head.1']].y);
  const contain = mode === 'contain' || (mode === 'auto' && headWidth * cover > outW * 0.96);
  const scale = contain ? Math.min(outW / imageW, outH / imageH) : cover;
  const place = (size: number, image: number, focus: number, target: number) => {
    const scaled = image * scale;
    if (scaled <= size + 0.5) return (size - scaled) / 2;
    return Math.min(0, Math.max(size - scaled, target - focus * scale));
  };
  return {
    view: { scale, x: place(outW, imageW, center.x, outW / 2), y: place(outH, imageH, center.y, outH * 0.45) },
    contain,
  };
}

/** "To‘liq rasm" rejimi uchun xiralashtirilgan fon. */
export function makeBackdrop(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 270;
  c.height = 480;
  const ctx = c.getContext('2d')!;
  const scale = Math.max(c.width / source.width, c.height / source.height) * 1.15;
  const draw = (target: CanvasRenderingContext2D, k: number) => target.drawImage(
    source, ((c.width - source.width * scale) / 2) * k, ((c.height - source.height * scale) / 2) * k,
    source.width * scale * k, source.height * scale * k);
  if (typeof ctx.filter === 'string') {
    ctx.filter = 'blur(14px) brightness(0.42) saturate(0.9)';
    draw(ctx, 1);
  } else {
    // Safari: juda kichik nusxani cho‘zish xira effekt beradi
    const tiny = document.createElement('canvas');
    tiny.width = 24;
    tiny.height = 43;
    draw(tiny.getContext('2d')!, tiny.width / c.width);
    const out = c.getContext('2d')!;
    out.imageSmoothingQuality = 'high';
    out.drawImage(tiny, 0, 0, c.width, c.height);
    out.fillStyle = 'rgba(0,0,0,0.58)';
    out.fillRect(0, 0, c.width, c.height);
  }
  return c;
}
