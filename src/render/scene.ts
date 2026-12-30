/** t vaqtidagi kadr rejasi. Manba tasvirlarini kim berishidan qat’i nazar bir xil. */
import { clipsAt, placeCues, place, type Placed, type PlacedCue } from '../core/timeline';
import type { Asset, Aspect, Clip, Project } from '../core/types';
import type { Media } from '../media/library';
import { expressionAt } from '../face/emotions';
import { talks, voicedClips } from '../face/face';
import { cameraAt } from '../motion/camera';
import { motionFrame, type MotionFrame } from '../motion/plan';
import { buildSpeech, type Speech } from '../talk/speech';
import type { Talker } from '../talk/talker';
import type { Compositor, FramePlan, Layer } from './compositor';
import { drawOverlay, overlayKey } from './overlay';

export const FPS = 30;

export function outputSize(aspect: Aspect, short: number): { width: number; height: number } {
  const long = Math.round((short * 16) / 9 / 2) * 2;
  if (aspect === '1:1') return { width: short, height: short };
  return aspect === '9:16' ? { width: short, height: long } : { width: long, height: short };
}

/** Klipning t vaqtdagi manba vaqti. Manbadan uzun klip boshidan takrorlanadi. */
export function sourceTime(p: Placed, asset: Asset, t: number): number {
  const local = Math.max(0, Math.min(p.clip.duration - 1 / FPS / 2, t - p.start));
  if (asset.kind !== 'video') return 0;
  const time = p.clip.in + local;
  const span = asset.duration - p.clip.in;
  if (time <= asset.duration - 0.001 || span <= 0.05) return Math.min(time, asset.duration - 0.001);
  return p.clip.in + (local % span);
}

export interface Picture {
  source: TexImageSource;
  width: number;
  height: number;
}

export class Scene {
  readonly placed: Placed[];
  readonly cues: PlacedCue[];
  /** «Motion» yoqilgan bo‘lsa — animatsiya rejasi */
  readonly motion: MotionFrame | null;
  private assets: Map<string, Asset>;
  private overlay = new OffscreenCanvas(2, 2);
  private overlayState = { key: '', drawn: false };
  private speech: Speech | null = null;
  private voiced: Set<string> | null = null;

  constructor(readonly project: Project, private media: Media, private talker: Talker) {
    this.placed = place(project.clips);
    this.cues = placeCues(project, this.placed);
    this.motion = motionFrame(project, this.placed, this.cues);
    this.assets = new Map(project.assets.map((a) => [a.id, a]));
  }

  asset(id: string): Asset | undefined {
    return this.assets.get(id);
  }

  /**
   * «Gapirtirish» yoqilgan rasmning t vaqtdagi harakatlangan nusxasi (rasm
   * o‘lchamida). Yuz belgilanmagan bo‘lsa null — asl rasm chiziladi.
   * Ko‘rish ham, eksport ham shu funksiyadan foydalanadi.
   */
  animatedImage(clip: Clip, t: number): HTMLCanvasElement | null {
    const asset = this.assets.get(clip.assetId);
    if (asset?.kind !== 'image' || !asset.face) return null;
    this.voiced ??= voicedClips(this.project, this.placed);
    if (!talks(clip, asset.face, this.voiced.has(clip.id))) return null;
    const bitmap = this.media.get(asset.id)?.bitmap;
    if (!bitmap) return null;
    // ovoz hali dekodlanmagan bo‘lsa, keyingi kadrda qayta hisoblanadi
    if (!this.speech || this.speech.pending) {
      this.speech = buildSpeech(this.project, (id) => this.media.get(id)?.decoded, this.placed, this.cues);
    }
    // ifoda vaqtlari klipning manba vaqtida: bo‘lish va qisqartirishda joyida qoladi
    const host = this.placed.find((p) => p.clip.id === clip.id);
    const face = expressionAt(clip.mood, clip.in + t - (host?.start ?? 0));
    return this.talker.draw({ ...asset, face: asset.face }, bitmap, this.speech, t, face);
  }

  /** `picture` — video kadrini beradi; rasm kutubxonadan olinadi. */
  draw(compositor: Compositor, t: number, picture: (p: Placed, asset: Asset) => Picture | null) {
    const { project } = this;
    const { width, height } = compositor.canvas;
    const layer = (p: Placed): Layer | null => {
      const asset = this.assets.get(p.clip.assetId);
      if (!asset) return null;
      const bitmap = asset.kind === 'image' ? this.media.get(asset.id)?.bitmap : undefined;
      // zoom, rang va o‘tishlar asl rasm o‘rniga harakatlangan nusxani oladi
      const found = bitmap ? { source: this.animatedImage(p.clip, t) ?? bitmap, width: bitmap.width, height: bitmap.height } : picture(p, asset);
      if (!found) return null;
      const progress = Math.max(0, Math.min(1, (t - p.start) / p.clip.duration));
      const zoom = p.clip.motion === 'zoomIn' ? 1 + 0.14 * progress : p.clip.motion === 'zoomOut' ? 1.14 - 0.14 * progress : 1;
      const lut = p.clip.color.lut ? (this.media.get(p.clip.color.lut)?.lut ?? null) : null;
      // yotiq video tik kadrda (yoki aksincha) kesib yuborilmaydi
      const difference = Math.abs(Math.log((found.width / found.height) / (width / height)));
      const fit = p.clip.fit === 'auto' ? (difference > 0.6 ? 'contain' : 'cover') : p.clip.fit;
      return { ...found, fit, zoom, color: p.clip.color, lut };
    };

    const [first, second] = clipsAt(this.placed, t);
    const plan: FramePlan = {
      from: first ? layer(first) : null,
      to: second ? layer(second) : null,
      transition: second?.clip.transition.type ?? 'none',
      progress: second ? Math.max(0, Math.min(1, (t - second.start) / (second.overlap || 1))) : 0,
      overlay: null,
      overlayKey: '',
      fx: this.motion ? cameraAt(this.motion, t) : null,
    };

    if (this.overlay.width !== width || this.overlay.height !== height) {
      this.overlay.width = width;
      this.overlay.height = height;
      this.overlayState.key = '';
    }
    const logoImage = project.logo ? (this.media.get(project.logo.assetId)?.bitmap ?? null) : null;
    const key = overlayKey(this.cues, t, project.subtitle, logoImage ? project.logo : null, width, height, project.titles, this.motion);
    if (key !== this.overlayState.key) {
      this.overlayState = {
        key,
        drawn: drawOverlay(this.overlay.getContext('2d')!, width, height, t, this.cues, project.subtitle, project.logo, logoImage, project.titles, this.motion),
      };
    }
    if (this.overlayState.drawn) {
      plan.overlay = this.overlay;
      plan.overlayKey = key;
    }
    compositor.render(plan);
  }
}
