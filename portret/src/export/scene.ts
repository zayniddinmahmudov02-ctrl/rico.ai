/** Video kadri: yuz (WebGL) va ustidagi reklama qatlami bitta kanvasda. */
import { drawAd, type AdScene } from '../ad/overlay';
import { computeFrame, framing, makeBackdrop } from '../anim/frame';
import type { Motion } from '../anim/motion';
import { IDX, type Pt } from '../face/template';
import { prepareEyes } from '../gl/layers';
import { Renderer, type View } from '../gl/renderer';
import { buildMesh } from '../mesh/triangulate';
import type { Analysis } from '../speech/audio';
import type { EditState } from '../state/store';
import { EXPORT_H, EXPORT_W } from './mp4';

/** Iyakning kadrdagi balandligi (ulush) — subtitrning avtomatik joyi uchun. */
export const chinAt = (points: Pt[], view: View, frameHeight: number) =>
  (view.y + points[IDX['chin.1']].y * view.scale) / frameHeight;

export interface Scene {
  canvas: HTMLCanvasElement;
  /** t vaqtdagi kadrni sinxron chizadi */
  draw: (t: number) => void;
  dispose: () => void;
}

export function createScene(
  source: HTMLCanvasElement, state: EditState, motion: Motion, analysis: Analysis | null, duration: number,
): Scene {
  const layer = document.createElement('canvas');
  layer.width = EXPORT_W;
  layer.height = EXPORT_H;
  const renderer = new Renderer(layer);
  const mesh = buildMesh(state.points, { width: source.width, height: source.height, ring: state.ring });
  renderer.setImage(source);
  renderer.setMesh(mesh, prepareEyes(source, state.points));
  const fit = framing(source.width, source.height, state.points, state.framing, EXPORT_W, EXPORT_H);
  if (fit.contain) renderer.setBackdrop(makeBackdrop(source));

  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const ad: AdScene = {
    ad: state.ad, words: state.words, phones: state.phones, duration,
    chin: chinAt(state.points, fit.view, EXPORT_H),
  };
  return {
    canvas,
    draw: (t) => {
      const frame = computeFrame(mesh, state, motion, analysis, t);
      renderer.render(frame.deformed, frame.mouth, fit.view);
      ctx.drawImage(layer, 0, 0);
      drawAd(ctx, ad, t);
    },
    dispose: () => renderer.dispose(),
  };
}
