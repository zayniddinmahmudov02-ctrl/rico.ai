/** t vaqtidagi kadr rejasi. Manba tasvirlarini kim berishidan qat’i nazar bir xil. */
import { subtitleStyle } from '../backdrop/layout';
import { plateOf } from '../backdrop/library';
import { BackdropPainter } from '../backdrop/paint';
import { animated } from '../core/keys';
import { overlaysAt } from '../core/layers';
import { sourceAt } from '../core/speed';
import { clipsAt, duration, FPS, placeCues, place, type Placed, type PlacedCue } from '../core/timeline';
import {
  defaultColor, defaultTransform, type Asset, type Aspect, type Clip, type Overlay, type Project, type Stabilization, type Title,
  type Transform,
} from '../core/types';
import type { Media } from '../media/library';
import { expressionAt } from '../face/emotions';
import { autoFace, calmVideo, faceBox, manualFace, talkingClips, videoZoom } from '../face/face';
import { GENERATED } from '../features/script';
import { cameraAt } from '../motion/camera';
import { motionFrame, type MotionFrame } from '../motion/plan';
import { buildSpeech, type Speech } from '../talk/speech';
import type { Talker } from '../talk/talker';
import { rgb, type Compositor, type Cut, type FramePlan, type Item, type Layer } from './compositor';
import type { PersonCutter } from './cutbg';
import { applyEffects, effectsAt, neutralFx } from './effects';
import { drawOverlay, overlayKey } from './overlay';
import { stickerImage } from './stickers';
import { covers, fitView, itemView, type Size, type View } from './transform';

export { FPS };

const PLAIN = defaultColor();

export function outputSize(aspect: Aspect, short: number): { width: number; height: number } {
  const long = Math.round((short * 16) / 9 / 2) * 2;
  if (aspect === '1:1') return { width: short, height: short };
  if (aspect === '4:5') return { width: short, height: Math.round((short * 5) / 8) * 2 };
  return aspect === '9:16' ? { width: short, height: long } : { width: long, height: short };
}

/** Ustki video elementning t vaqtdagi manba vaqti. */
export function overlayTime(o: Overlay, asset: Asset, t: number): number {
  const local = Math.max(0, Math.min(o.duration - 1 / FPS / 2, t - o.start));
  const span = Math.max(0.05, asset.duration - o.in);
  return Math.min(o.in + (local % span), asset.duration - 0.001);
}

/** Klipning t vaqtdagi manba vaqti. Manbadan uzun klip boshidan takrorlanadi. */
export function sourceTime(p: Placed, asset: Asset, t: number): number {
  const { clip } = p;
  const local = Math.max(0, Math.min(clip.duration - 1 / FPS / 2, t - p.start));
  if (asset.kind !== 'video') return 0;
  const last = asset.duration - 0.001;
  const time = sourceAt(clip, local);
  const span = asset.duration - clip.in;
  if (time <= last || span <= 0.05 || clip.freeze) return Math.max(0, Math.min(time, last));
  return clip.in + ((time - clip.in) % span);
}

/** barqarorlashtirish tuzatishi: manba vaqtidagi siljish (qo‘shni qiymatlar oralig‘ida) */
export function stabAt(stab: Stabilization, time: number): { dx: number; dy: number } {
  const at = Math.max(0, Math.min(stab.dx.length - 1, (time - stab.from) / stab.step));
  const i = Math.floor(at);
  const j = Math.min(stab.dx.length - 1, i + 1);
  const mix = (v: number[]) => (v[i] ?? 0) + ((v[j] ?? 0) - (v[i] ?? 0)) * (at - i);
  return { dx: mix(stab.dx), dy: mix(stab.dy) };
}

export interface Picture {
  source: TexImageSource;
  width: number;
  height: number;
  /** kadr belgisi: o‘zgarmagan bo‘lsa og‘ir hisob takrorlanmaydi */
  stamp?: string;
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
  /** yashirilmagan yo‘laklardagi subtitr va yozuvlar */
  private shownCues: PlacedCue[];
  private shownTitles: Title[];
  /** oxirgi chizilgan kadrdagi asosiy kliplar joylashuvi (ko‘rish oynasidagi ramka uchun) */
  private views = new Map<string, View>();

  constructor(
    readonly project: Project, private media: Media, private talker: Talker, private painter = new BackdropPainter(),
    private cutter: PersonCutter | null = null,
  ) {
    this.placed = place(project.clips);
    this.cues = placeCues(project, this.placed);
    this.motion = motionFrame(project, this.placed, this.cues);
    this.assets = new Map(project.assets.map((a) => [a.id, a]));
    this.talking = talkingClips(project, this.placed);
    this.calm = calmVideo(project, this.talking);
    this.length = duration(project);
    this.shownCues = project.tracks.cue?.hidden ? [] : this.cues;
    this.shownTitles = project.tracks.title?.hidden ? [] : project.titles;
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

  /** yozuv qatlami keyingi kadrda qayta chizilsin (shrift yuklanganda) */
  refreshOverlay() {
    this.overlayState.key = '';
  }

  clipView(id: string): View | null {
    return this.views.get(id) ?? null;
  }

  /** Ustki qatlam elementining manba tasviri va t dagi joylashuvi; tayyor bo‘lmasa null. */
  itemLayout(o: Overlay, out: Size, picture: (id: string, asset: Asset) => Picture | null, t: number):
  { found: Picture; view: View; still: boolean; opacity: number } | null {
    let found: Picture | null = null;
    let still = true;
    if (o.sticker) {
      const image = stickerImage(o.sticker);
      if (image) found = { source: image, width: image.width, height: image.height };
    } else {
      const asset = o.assetId ? this.assets.get(o.assetId) : undefined;
      if (asset?.kind === 'image') {
        const bitmap = this.media.get(asset.id)?.bitmap;
        if (bitmap) found = { source: bitmap, width: bitmap.width, height: bitmap.height };
      } else if (asset?.kind === 'video') {
        found = picture(o.id, asset);
        still = false;
      }
    }
    if (!found) return null;
    const { transform, opacity } = animated(o, t - o.start);
    return { found, view: itemView(out, found, transform), still, opacity };
  }

  /** fondan ajratish so‘ralgan video klip uchun odam va uning ostidagi fon */
  private cutOf(clip: Clip, found: Picture, transform: Transform, out: Size): Cut | null {
    const { cutbg } = clip;
    if (!cutbg || !this.cutter) return null;
    const source = this.cutter.cut(clip.id, found.source, found.width, found.height, found.stamp ?? String(Math.random()));
    if (!source) return null;
    const bitmap = cutbg.mode === 'image' && cutbg.asset ? this.media.get(cutbg.asset)?.bitmap : undefined;
    return {
      source,
      under: cutbg.mode,
      color: rgb(cutbg.color),
      plate: bitmap ? { source: bitmap, view: fitView(out, bitmap, defaultTransform(), 'cover') } : undefined,
      blurView: fitView(out, found, { ...transform, x: 0, y: 0, scale: 1 }, 'cover'),
    };
  }

  /** motion kamerasi va «Effekt» yo‘lagi birga */
  private effects(t: number) {
    const camera = this.motion ? cameraAt(this.motion, t, this.calm) : null;
    const own = this.project.tracks.effect?.hidden ? [] : effectsAt(this.project.effects, t);
    return own.length ? applyEffects(camera ?? neutralFx(t), own, t) : camera;
  }

  /** `picture` — video kadrini beradi (klip yoki ustki element id si bo‘yicha); rasm kutubxonadan olinadi. */
  draw(compositor: Compositor, t: number, picture: (id: string, asset: Asset) => Picture | null) {
    const { project } = this;
    const { width, height } = compositor.canvas;
    const out = { width, height };
    this.views.clear();
    const blurred = project.canvas.fill === 'blur';
    const background = blurred ? ([0, 0, 0] as [number, number, number]) : rgb(project.canvas.color);
    const layer = (p: Placed, slot: number): Layer | null => {
      const { clip } = p;
      const asset = this.assets.get(clip.assetId);
      if (!asset || project.tracks.main?.hidden) return null;
      const bitmap = asset.kind === 'image' ? this.media.get(asset.id)?.bitmap : undefined;
      const composed = this.backdropFrame(clip, asset, t, slot, width, height);
      // zoom, rang va o‘tishlar asl rasm o‘rniga harakatlangan nusxani oladi
      const found: Picture | null = composed ? { source: composed, width, height }
        : bitmap ? { source: this.animatedImage(clip, t) ?? bitmap, width: bitmap.width, height: bitmap.height } : picture(clip.id, asset);
      if (!found) return null;
      const progress = Math.max(0, Math.min(1, (t - p.start) / clip.duration));
      // gapirayotgan rasm faqat butun video zoomi bilan yaqinlashadi
      const motion = this.talking.has(clip.id) ? 'none' : clip.motion;
      const own = motion === 'zoomIn' ? 1 + 0.14 * progress : motion === 'zoomOut' ? 1.14 - 0.14 * progress : 1;
      const zoom = this.calm ? own * videoZoom(t, this.length) : own;
      const lut = clip.color.lut ? (this.media.get(clip.color.lut)?.lut ?? null) : null;
      const anim = animated(clip, Math.max(0, Math.min(clip.duration, t - p.start)));
      let { transform } = anim;
      if (clip.stab && asset.kind === 'video') {
        const { dx, dy } = stabAt(clip.stab, sourceTime(p, asset, t));
        const scaled = { ...transform, scale: transform.scale * clip.stab.zoom };
        // tuzatish manba ulushida: kadrda ko‘rinayotgan tasvir o‘lchamiga ko‘paytiriladi
        const { box } = fitView(out, found, scaled, clip.fit, zoom);
        transform = {
          ...scaled,
          x: scaled.x + (dx * (transform.flipH ? -1 : 1) * box.w) / width,
          y: scaled.y + (dy * (transform.flipV ? -1 : 1) * box.h) / height,
        };
      }
      const color = anim.strength === clip.color.filterStrength ? clip.color : { ...clip.color, filterStrength: anim.strength };
      const view = fitView(out, found, transform, clip.fit, zoom);
      this.views.set(clip.id, view);
      // xira fon: o‘sha qirqilgan va burilgan tasvirning kadrni to‘ldirgan nusxasi
      const back = blurred && !covers(view) ? fitView(out, found, { ...transform, x: 0, y: 0, scale: 1 }, 'cover') : null;
      return {
        source: found.source, view, back, color, lut, opacity: anim.opacity, mask: clip.mask, chroma: clip.chroma,
        cut: asset.kind === 'video' ? this.cutOf(clip, found, transform, out) : null,
      };
    };

    const items = overlaysAt(project, t).flatMap((o): Item[] => {
      const item = this.itemLayout(o, out, picture, t);
      return item ? [{
        source: item.found.source, view: item.view, color: PLAIN, opacity: item.opacity, still: item.still,
        mask: o.mask, chroma: o.chroma, blend: o.blend,
      }] : [];
    });

    const [first, second] = clipsAt(this.placed, t);
    // ustki qatlam asosiy yo‘lakdan uzun bo‘lsa, undan keyin fon ko‘rinadi
    const ended = !!first && t >= this.placed.at(-1)!.end - 1e-6 && this.length > this.placed.at(-1)!.end + 1 / FPS;
    const plan: FramePlan = {
      from: first && !ended ? layer(first, 0) : null,
      to: second ? layer(second, 1) : null,
      transition: second?.clip.transition.type ?? 'none',
      progress: second ? Math.max(0, Math.min(1, (t - second.start) / (second.overlap || 1))) : 0,
      overlay: null,
      overlayKey: '',
      fx: this.effects(t),
      background,
      items,
    };

    if (this.overlay.width !== width || this.overlay.height !== height) {
      this.overlay.width = width;
      this.overlay.height = height;
      this.overlayState.key = '';
    }
    const logoImage = project.logo ? (this.media.get(project.logo.assetId)?.bitmap ?? null) : null;
    const subtitle = subtitleStyle(project);
    const key = overlayKey(this.shownCues, t, subtitle, logoImage ? project.logo : null, width, height, this.shownTitles, this.motion);
    if (key !== this.overlayState.key) {
      this.overlayState = {
        key,
        drawn: drawOverlay(this.overlay.getContext('2d')!, width, height, t, this.shownCues, subtitle, project.logo, logoImage, this.shownTitles, this.motion),
      };
    }
    if (this.overlayState.drawn) {
      plan.overlay = this.overlay;
      plan.overlayKey = key;
    }
    compositor.render(plan);
  }
}
