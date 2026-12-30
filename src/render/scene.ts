/** t vaqtidagi kadr rejasi. Manba tasvirlarini kim berishidan qat’i nazar bir xil. */
import { subtitleStyle } from '../backdrop/layout';
import { plateOf } from '../backdrop/library';
import { BackdropPainter } from '../backdrop/paint';
import { clipsAt, duration, placeCues, place, type Placed, type PlacedCue } from '../core/timeline';
import type { Asset, Aspect, Clip, Project } from '../core/types';
import type { Media } from '../media/library';
import { expressionAt } from '../face/emotions';
import { autoFace, calmVideo, faceBox, manualFace, talkingClips, videoZoom } from '../face/face';
import { GENERATED } from '../features/script';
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
  private talking: Set<string>;
  /** gapiruvchi video: bitta sekin zoom, klip harakati va urg‘u zoomlarisiz */
  private calm: boolean;
  private length: number;

  constructor(readonly project: Project, private media: Media, private talker: Talker, private painter = new BackdropPainter()) {
    this.placed = place(project.clips);
    this.cues = placeCues(project, this.placed);
    this.motion = motionFrame(project, this.placed, this.cues);
    this.assets = new Map(project.assets.map((a) => [a.id, a]));
    this.talking = talkingClips(project, this.placed);
    this.calm = calmVideo(project, this.talking);
    this.length = duration(project);
  }

  asset(id: string): Asset | undefined {
    return this.assets.get(id);
  }

  /**
   * «Gapirtirish» yoqilgan rasmning t vaqtdagi harakatlangan nusxasi (rasm
   * o‘lchamida). Yuz belgilanmagan bo‘lsa null — asl rasm chiziladi.
   * Ko‘rish ham, eksport ham shu funksiyadan foydalanadi. `cut` — foni
   * ajratilgan nusxa: berilsa, natija ham shaffof bo‘ladi.
   */
  animatedImage(clip: Clip, t: number, cut?: ImageBitmap): HTMLCanvasElement | null {
    const asset = this.assets.get(clip.assetId);
    if (asset?.kind !== 'image' || !asset.face) return null;
    if (!this.talking.has(clip.id)) return null;
    const bitmap = cut ?? this.media.get(asset.id)?.bitmap;
    if (!bitmap) return null;
    // ovoz hali dekodlanmagan bo‘lsa, keyingi kadrda qayta hisoblanadi
    if (!this.speech || this.speech.pending) {
      this.speech = buildSpeech(this.project, (id) => this.media.get(id)?.decoded, this.placed, this.cues);
    }
    // emotsiyalar butun vaqt chizig‘ida: kliplar o‘tishida ham sakramaydi
    const face = expressionAt(this.speech.moods, t);
    return this.talker.draw({ ...asset, face: asset.face }, bitmap, this.speech, t, face, !!cut);
  }

  /**
   * «Fon» yoqilgan bo‘lsa — fon ustidagi personaj, kadr o‘lchamida.
   * Fon tegmaydigan klipda (video, yuzsiz rasm, hali ajratilmagan) null.
   */
  private backdropFrame(clip: Clip, asset: Asset, t: number, slot: number, width: number, height: number): OffscreenCanvas | null {
    const { backdrop, aspect } = this.project;
    if (!backdrop || asset.kind !== 'image' || asset.backdrop) return null;
    const plate = plateOf(backdrop, this.media);
    // matndan video: rasmsiz sahnadagi vaqtinchalik gradient o‘rniga tanlangan fon
    if (GENERATED.test(asset.name)) return this.painter.compose(slot, backdrop, aspect, width, height, plate, null);
    const cut = this.media.get(asset.id)?.cut;
    if (!cut) return null;
    const auto = autoFace(asset.face);
    let center = cut.box.x + cut.box.w / 2;
    if (auto) {
      const face = faceBox(auto);
      center = face.x + face.w / 2;
    } else if (manualFace(asset.face)) center = asset.face.points.reduce((n, p) => n + p.x, 0) / asset.face.points.length;
    const source = this.animatedImage(clip, t, cut.bitmap) ?? cut.bitmap;
    const person = { source, width: cut.bitmap.width, height: cut.bitmap.height, box: cut.box, center };
    return this.painter.compose(slot, backdrop, aspect, width, height, plate, person);
  }

  /** `picture` — video kadrini beradi; rasm kutubxonadan olinadi. */
  draw(compositor: Compositor, t: number, picture: (p: Placed, asset: Asset) => Picture | null) {
    const { project } = this;
    const { width, height } = compositor.canvas;
    const layer = (p: Placed, slot: number): Layer | null => {
      const asset = this.assets.get(p.clip.assetId);
      if (!asset) return null;
      const bitmap = asset.kind === 'image' ? this.media.get(asset.id)?.bitmap : undefined;
      const composed = this.backdropFrame(p.clip, asset, t, slot, width, height);
      // zoom, rang va o‘tishlar asl rasm o‘rniga harakatlangan nusxani oladi
      const found = composed ? { source: composed, width, height }
        : bitmap ? { source: this.animatedImage(p.clip, t) ?? bitmap, width: bitmap.width, height: bitmap.height } : picture(p, asset);
      if (!found) return null;
      const progress = Math.max(0, Math.min(1, (t - p.start) / p.clip.duration));
      // gapirayotgan rasm faqat butun video zoomi bilan yaqinlashadi
      const motion = this.talking.has(p.clip.id) ? 'none' : p.clip.motion;
      const own = motion === 'zoomIn' ? 1 + 0.14 * progress : motion === 'zoomOut' ? 1.14 - 0.14 * progress : 1;
      const zoom = this.calm ? own * videoZoom(t, this.length) : own;
      const lut = p.clip.color.lut ? (this.media.get(p.clip.color.lut)?.lut ?? null) : null;
      // yotiq video tik kadrda (yoki aksincha) kesib yuborilmaydi
      const difference = Math.abs(Math.log((found.width / found.height) / (width / height)));
      const fit = p.clip.fit === 'auto' ? (difference > 0.6 ? 'contain' : 'cover') : p.clip.fit;
      return { ...found, fit, zoom, color: p.clip.color, lut };
    };

    const [first, second] = clipsAt(this.placed, t);
    const plan: FramePlan = {
      from: first ? layer(first, 0) : null,
      to: second ? layer(second, 1) : null,
      transition: second?.clip.transition.type ?? 'none',
      progress: second ? Math.max(0, Math.min(1, (t - second.start) / (second.overlap || 1))) : 0,
      overlay: null,
      overlayKey: '',
      fx: this.motion ? cameraAt(this.motion, t, this.calm) : null,
    };

    if (this.overlay.width !== width || this.overlay.height !== height) {
      this.overlay.width = width;
      this.overlay.height = height;
      this.overlayState.key = '';
    }
    const logoImage = project.logo ? (this.media.get(project.logo.assetId)?.bitmap ?? null) : null;
    const subtitle = subtitleStyle(project);
    const key = overlayKey(this.cues, t, subtitle, logoImage ? project.logo : null, width, height, project.titles, this.motion);
    if (key !== this.overlayState.key) {
      this.overlayState = {
        key,
        drawn: drawOverlay(this.overlay.getContext('2d')!, width, height, t, this.cues, subtitle, project.logo, logoImage, project.titles, this.motion),
      };
    }
    if (this.overlayState.drawn) {
      plan.overlay = this.overlay;
      plan.overlayKey = key;
    }
    compositor.render(plan);
  }
}
