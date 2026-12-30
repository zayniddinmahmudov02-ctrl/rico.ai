/**
 * Ko‘rish pleyeri. Soat — AudioContext; video elementlar ovozsiz ishlaydi va
 * soatga moslanadi; ovoz miksdan bo‘lak-bo‘lak rejalashtiriladi.
 */
import { buildMix, prepareAudio } from '../audio/plan';
import { renderMix, type Mix } from '../audio/mix';
import { prepareBackdrop } from '../backdrop/library';
import { BackdropPainter } from '../backdrop/paint';
import { overlaysAt } from '../core/layers';
import { rateAt } from '../core/speed';
import { clipsAt, duration } from '../core/timeline';
import type { Asset, Project } from '../core/types';
import { SR } from '../media/decode';
import type { Media } from '../media/library';
import { Compositor } from '../render/compositor';
import { loadFonts } from '../render/fonts';
import { PersonCutter } from '../render/cutbg';
import { outputSize, overlayTime, Scene, sourceTime, type Picture } from '../render/scene';
import { hits, type Size, type View } from '../render/transform';
import { Talker } from '../talk/talker';

const CHUNK = 9600;          // 0,2 s
const AHEAD = SR * 0.8;

export class Player {
  time = 0;
  playing = false;
  onTime: () => void = () => {};
  onState: () => void = () => {};
  /** sinov rejimi qiymatlari o‘zgarganda */
  onDebug: (info: string) => void = () => {};
  /** kadr chizilgach */
  onFrame: () => void = () => {};
  readonly talker = new Talker();
  readonly cutter = new PersonCutter();

  private compositor: Compositor;
  private scene: Scene;
  /** fon keshi sahna qayta tuzilganda ham qoladi */
  private painter = new BackdropPainter();
  private videos = new Map<string, { el: HTMLVideoElement; asset: string; used: number }>();
  private context: AudioContext | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private mix: Mix | null = null;
  private origin = 0;
  private startAt = 0;
  private scheduled = 0;
  private timer = 0;
  private dirty = true;
  private tick = 0;
  private token = 0;

  constructor(canvas: HTMLCanvasElement, private getProject: () => Project, private media: Media) {
    this.compositor = new Compositor(canvas);
    this.scene = new Scene(getProject(), media, this.talker, this.painter, this.cutter);
    this.talker.onReady = () => this.redraw();
    this.cutter.onReady = () => this.redraw();
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      this.frame();
    };
    requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => document.hidden && this.pause());
    canvas.addEventListener('webglcontextlost', () => console.error('WebGL konteksti yo‘qoldi'));
  }

  get duration() {
    return duration(this.scene.project);
  }

  /** Boshqa loyiha ochiladi: ijro to‘xtaydi, eski video elementlar bo‘shatiladi. */
  reset() {
    this.pause();
    this.time = 0;
    for (const v of this.videos.values()) {
      v.el.removeAttribute('src');
      v.el.load();
    }
    this.videos.clear();
  }

  /** Loyiha o‘zgardi. `audio` — ovoz rejasi ham qayta tuzilsin. */
  invalidate(audio = true) {
    this.scene = new Scene(this.getProject(), this.media, this.talker, this.painter, this.cutter);
    this.resize();
    this.dirty = true;
    // shrift yuklangach yozuvlar to‘g‘ri harflar bilan qayta chiziladi
    void loadFonts(this.getProject()).then(() => this.scene.refreshOverlay(), () => {}).then(() => this.redraw());
    // fon rasmi va personaj nusxasi tayyor bo‘lgach kadr qayta chiziladi (xatoni media xabar qiladi)
    if (this.getProject().backdrop) prepareBackdrop(this.getProject(), this.media).then(() => this.redraw(), () => {});
    this.time = Math.min(this.time, this.duration);
    if (audio && this.playing) this.startAudio(this.time);
    else if (audio) this.mix = null;
  }

  redraw() {
    this.dirty = true;
  }

  setDebug(on: boolean) {
    this.talker.debug = on;
    this.talker.info = '';
    this.redraw();
  }

  async play() {
    if (this.playing || !this.duration) return;
    if (this.time >= this.duration - 0.05) this.time = 0;
    const token = ++this.token;
    this.context ??= new AudioContext({ sampleRate: SR });
    await this.context.resume();
    await prepareAudio(this.getProject(), this.media);
    if (token !== this.token) return;
    this.playing = true;
    this.startAudio(this.time);
    this.onState();
  }

  pause() {
    this.token++;
    if (!this.playing) return;
    this.playing = false;
    this.stopAudio();
    for (const v of this.videos.values()) v.el.pause();
    this.dirty = true;
    this.onState();
  }

  toggle() {
    return this.playing ? this.pause() : this.play();
  }

  seek(t: number) {
    this.time = Math.max(0, Math.min(this.duration, t));
    if (this.playing) this.startAudio(this.time);
    this.dirty = true;
    this.onTime();
  }

  /** Joriy kadr rasm sifatida (sinov va «Avto rang» uchun emas, faqat tekshiruv). */
  snapshot(): Uint8ClampedArray {
    this.render(true);
    const c = this.compositor.canvas;
    const copy = new OffscreenCanvas(c.width, c.height);
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(c, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height).data;
  }

  private resize() {
    const aspect = this.getProject().aspect;
    const { width, height } = outputSize(aspect, aspect === '1:1' ? 720 : 540);
    this.compositor.resize(width, height);
  }

  private startAudio(from: number) {
    this.stopAudio();
    const ctx = this.context!;
    this.mix = buildMix(this.getProject(), this.media);
    this.origin = from;
    this.startAt = ctx.currentTime + 0.06;
    this.scheduled = 0;
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 80);
  }

  private stopAudio() {
    clearInterval(this.timer);
    for (const s of this.sources) {
      s.onended = null;
      s.stop();
      s.disconnect();
    }
    this.sources.clear();
  }

  private schedule() {
    const ctx = this.context!;
    const mix = this.mix!;
    const played = Math.max(0, (ctx.currentTime - this.startAt) * SR);
    const base = Math.round(this.origin * SR);
    while (this.scheduled < played + AHEAD && base + this.scheduled < mix.length) {
      const [left, right] = renderMix(mix, base + this.scheduled, CHUNK);
      const buffer = ctx.createBuffer(2, CHUNK, SR);
      buffer.copyToChannel(left, 0);
      buffer.copyToChannel(right, 1);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(this.startAt + this.scheduled / SR);
      source.onended = () => this.sources.delete(source);
      this.sources.add(source);
      this.scheduled += CHUNK;
    }
  }

  private frame() {
    if (this.playing) {
      const ctx = this.context!;
      this.time = this.origin + Math.max(0, ctx.currentTime - this.startAt - (ctx.outputLatency || 0));
      if (this.time >= this.duration) {
        this.time = this.duration;
        this.pause();
      }
      this.dirty = true;
      this.onTime();
    }
    this.syncVideos();
    if (this.dirty) this.render(false);
  }

  private video(clipId: string, asset: Asset): HTMLVideoElement {
    let entry = this.videos.get(clipId);
    if (!entry || entry.asset !== asset.id) {
      entry?.el.removeAttribute('src');
      const el = document.createElement('video');
      el.muted = true;
      el.playsInline = true;
      el.preload = 'auto';
      el.src = this.media.get(asset.id)!.url;
      const wake = () => (this.dirty = true);
      el.addEventListener('loadeddata', wake);
      el.addEventListener('seeked', wake);
      entry = { el, asset: asset.id, used: 0 };
      this.videos.set(clipId, entry);
    }
    entry.used = this.tick;
    return entry.el;
  }

  private syncVideos() {
    this.tick++;
    const placed = this.scene.placed;
    const project = this.getProject();
    const active = clipsAt(placed, this.time);
    const next = placed.find((p) => p.start > this.time && p.start - this.time < 1.5);
    /** `rate` — manba tezligi; 0 — brauzer o‘zi o‘ynata olmaydi (teskari yoki muzlatilgan): faqat o‘tkaziladi */
    const sync = (id: string, asset: Asset | undefined, want: number, live: boolean, rate = 1) => {
      if (asset?.kind !== 'video' || !this.media.get(asset.id)) return;
      const el = this.video(id, asset);
      if (live && this.playing && rate > 0) {
        const speed = Math.max(0.0625, Math.min(16, rate));
        if (Math.abs(el.playbackRate - speed) > 0.01) el.playbackRate = speed;
        if (el.paused) {
          if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want;
          el.play().catch(() => {});
        } else if (Math.abs(el.currentTime - want) > 0.25 * Math.max(1, speed) && !el.seeking) el.currentTime = want;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.02 && !el.seeking) el.currentTime = want;
      }
    };
    const clip = (p: (typeof placed)[number], live: boolean) => {
      const asset = this.scene.asset(p.clip.assetId);
      if (!asset) return;
      const t = Math.max(this.time, p.start);
      const rate = p.clip.speed?.reverse || p.clip.freeze ? 0 : rateAt(p.clip, t - p.start);
      sync(p.clip.id, asset, sourceTime(p, asset, t), live, rate);
    };
    for (const p of active) clip(p, true);
    if (next && !active.includes(next)) clip(next, false);

    // ustki qatlamlar: hozir ko‘rinadiganlari va tez orada boshlanadiganlari
    const shown = overlaysAt(project, this.time);
    const soon = project.overlays.filter((o) => o.start > this.time && o.start - this.time < 1.5);
    for (const [list, live] of [[shown, true], [soon, false]] as const) {
      for (const o of list) {
        const asset = o.assetId ? this.scene.asset(o.assetId) : undefined;
        if (asset) sync(o.id, asset, overlayTime(o, asset, Math.max(this.time, o.start)), live);
      }
    }

    for (const [id, v] of this.videos) {
      if (v.used === this.tick) continue;
      v.el.pause();
      if (this.tick - v.used > 600 || this.videos.size > 6) {
        v.el.removeAttribute('src');
        v.el.load();
        this.videos.delete(id);
      }
    }
  }

  private picture = (id: string): Picture | null => {
    const el = this.videos.get(id)?.el;
    return el && el.readyState >= 2 && el.videoWidth
      ? { source: el, width: el.videoWidth, height: el.videoHeight, stamp: `${el.src}|${el.currentTime.toFixed(3)}` } : null;
  };

  /** ko‘rish kanvasi o‘lchami */
  get size(): Size {
    const { width, height } = this.compositor.canvas;
    return { width, height };
  }

  /** asosiy klip ko‘rish kadrida qayerda */
  clipView(id: string): View | null {
    return this.scene.clipView(id);
  }

  /** ustki element hozir ko‘rish kadrida qayerda (kanvas pikselida) */
  itemView(id: string): View | null {
    const item = overlaysAt(this.getProject(), this.time).find((o) => o.id === id);
    return item ? (this.scene.itemLayout(item, this.size, this.picture, this.time)?.view ?? null) : null;
  }

  /** kanvas nuqtasidagi eng ustki element (qulflanmagan qatlamlardan) */
  itemAt(x: number, y: number): string | null {
    const project = this.getProject();
    const locked = new Set(project.layers.filter((l) => l.locked).map((l) => l.id));
    return overlaysAt(project, this.time).findLast((o) => {
      if (locked.has(o.layerId)) return false;
      const layout = this.scene.itemLayout(o, this.size, this.picture, this.time);
      return !!layout && hits(this.size, layout.view, x, y);
    })?.id ?? null;
  }

  private render(force: boolean) {
    // video hali tayyor bo‘lmasa, oldingi kadr ekranda qoladi
    const loading = (id: string, assetId: string | null) => {
      if (!assetId || this.scene.asset(assetId)?.kind !== 'video') return false;
      const el = this.videos.get(id)?.el;
      return !!el && !el.error && (el.readyState < 2 || (!this.playing && el.seeking));
    };
    const waiting = clipsAt(this.scene.placed, this.time).some((p) => loading(p.clip.id, p.clip.assetId))
      || overlaysAt(this.getProject(), this.time).some((o) => loading(o.id, o.assetId));
    if (waiting && !force) return;
    this.dirty = false;
    this.talker.info = '';
    this.scene.draw(this.compositor, this.time, this.picture);
    this.onFrame();
    this.onDebug(this.talker.debug ? this.talker.info || 'Kursor ostida gapiradigan rasm yo‘q' : '');
  }
}
