/** MP4 (H.264 + AAC) eksporti: Mediabunny + WebCodecs. */
import {
  ALL_FORMATS, AudioSample, AudioSampleSource, BlobSource, BufferTarget, canEncodeAudio, canEncodeVideo,
  CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output, type WrappedCanvas,
} from 'mediabunny';
import { renderMix } from '../audio/mix';
import { buildMix, prepareAudio } from '../audio/plan';
import { prepareBackdrop } from '../backdrop/library';
import { loadTeeth } from '../../portret/src/mouth/teeth';
import { overlaysAt } from '../core/layers';
import { clipsAt, duration } from '../core/timeline';
import type { Asset, Keyframe, Project, Transform } from '../core/types';
import { SR } from '../media/decode';
import type { Media } from '../media/library';
import { Compositor } from '../render/compositor';
import { PersonCutter } from '../render/cutbg';
import { loadFonts } from '../render/fonts';
import { outputSize, overlayTime, Scene, sourceTime, type Picture } from '../render/scene';
import { cropOf } from '../render/transform';
import { talks, voicedClips } from '../face/face';
import { Talker } from '../talk/talker';

export type Quality = 'past' | 'orta' | 'yuqori';
export type Short = 720 | 1080 | 2160;
export type Fps = 30 | 60;

/** video oqimi tezligi, bit/s */
export function bitrateFor(short: Short, fps: Fps, quality: Quality): number {
  const base = { 720: 5_000_000, 1080: 8_000_000, 2160: 32_000_000 }[short];
  return Math.round(base * { past: 0.6, orta: 1, yuqori: 1.6 }[quality] * (fps === 60 ? 1.5 : 1));
}

export interface ExportOptions {
  project: Project;
  media: Media;
  /** qisqa tomon: 720, 1080 yoki 2160 (4K) */
  short: Short;
  fps?: Fps;
  quality?: Quality;
  signal: AbortSignal;
  onProgress: (done: number, total: number, stage: string) => void;
}

const AUDIO = { numberOfChannels: 2, sampleRate: SR, bitrate: 192_000 };

let aacRegistered = false;

/** brauzerda AAC kodlovchi bo‘lmasa, WASM kodlovchi ulanadi */
export async function ensureAac(): Promise<void> {
  if (aacRegistered || (await canEncodeAudio('aac', AUDIO))) return;
  // FFmpeg asosidagi kodlovchi (~1 MB) faqat brauzerning o‘zida AAC bo‘lmasa yuklanadi
  const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
  registerAacEncoder();
  aacRegistered = true;
}

const yieldToUi = () => new Promise<void>((resolve) => {
  // setTimeout orqa fondagi oynada sekinlashadi, MessageChannel — yo‘q
  const channel = new MessageChannel();
  channel.port1.onmessage = () => resolve();
  channel.port2.postMessage(null);
});

interface Reader {
  next(): Promise<Picture | null>;
  close(): Promise<void>;
}

/** Bitta klip kadrlarini ketma-ket dekodlaydi. */
class ClipFrames implements Reader {
  private last: Picture | null = null;

  private constructor(private input: Input, private frames: AsyncGenerator<WrappedCanvas | null, void, unknown>) {}

  /** `scale` — manbaga nisbatan dekodlash o‘lchami, 0…1 */
  static async create(media: Media, asset: Asset, times: number[], scale: number) {
    const input = new Input({ source: new BlobSource(media.get(asset.id)!.blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error(`«${asset.name}» ichida video yo‘q.`);
    const first = await track.getFirstTimestamp();
    const sink = new CanvasSink(track, { width: Math.max(2, Math.round((asset.width * scale) / 2) * 2), poolSize: 2 });
    return new ClipFrames(input, sink.canvasesAtTimestamps(times.map((t) => Math.max(first, t))));
  }

  async next(): Promise<Picture | null> {
    const frame = (await this.frames.next()).value;
    if (frame) this.last = { source: frame.canvas, width: frame.canvas.width, height: frame.canvas.height };
    return this.last;
  }

  async close() {
    await this.frames.return();
    this.input.dispose();
  }
}

/**
 * Teskari o‘ynatish: vaqtlar bo‘lak-bo‘lak oldinga o‘qiladi va rasmlari saqlab,
 * teskari tartibda beriladi (har kadr uchun qayta qidirish juda sekin bo‘lardi).
 */
class ReverseFrames implements Reader {
  private static readonly CHUNK = 24;
  private ready: (ImageBitmap | null)[] = [];
  private shown: ImageBitmap | null = null;
  private at = 0;

  private constructor(private input: Input, private sink: CanvasSink, private times: number[]) {}

  static async create(media: Media, asset: Asset, times: number[], scale: number) {
    const input = new Input({ source: new BlobSource(media.get(asset.id)!.blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error(`«${asset.name}» ichida video yo‘q.`);
    const first = await track.getFirstTimestamp();
    const sink = new CanvasSink(track, { width: Math.max(2, Math.round((asset.width * scale) / 2) * 2), poolSize: 2 });
    return new ReverseFrames(input, sink, times.map((t) => Math.max(first, t)));
  }

  private async fill() {
    const part = this.times.slice(this.at, this.at + ReverseFrames.CHUNK);
    this.at += part.length;
    const order = part.map((_, i) => i).sort((a, b) => part[a] - part[b]);
    const out = new Array<ImageBitmap | null>(part.length).fill(null);
    let k = 0;
    for await (const frame of this.sink.canvasesAtTimestamps(order.map((i) => part[i]))) {
      if (frame) out[order[k]] = await createImageBitmap(frame.canvas);
      k++;
    }
    this.ready = out;
  }

  async next(): Promise<Picture | null> {
    if (!this.ready.length) await this.fill();
    const frame = this.ready.shift();
    if (frame) {
      this.shown?.close();
      this.shown = frame;
    }
    return this.shown && { source: this.shown, width: this.shown.width, height: this.shown.height };
  }

  async close() {
    this.shown?.close();
    for (const frame of this.ready) frame?.close();
    this.ready = [];
    this.input.dispose();
  }
}

/**
 * Katta manbani chiqishdan ancha katta o‘lchamda dekodlash shart emas. Qirqilgan
 * yoki kattalashtirilgan tasvirga mos ravishda ko‘proq piksel olinadi.
 */
function decodeScale(
  asset: Asset, width: number, height: number, transform: Transform | undefined, item: boolean, keys?: Keyframe[],
): number {
  const [, , w, h] = transform ? cropOf(transform) : [0, 0, 1, 1];
  const zoom = keys?.length ? Math.max(...keys.map((k) => k.scale)) : (transform?.scale ?? 1);
  const need = item ? (width * zoom) / (asset.width * w) : Math.max(width / (asset.width * w), height / (asset.height * h)) * Math.max(1, zoom);
  return Math.min(1, need * 1.2);
}

/** Sahna va t kadridagi video manbalar: video va muqova eksporti uchun umumiy tayyorgarlik. */
async function prepareScene(project: Project, media: Media, stage: (text: string) => void) {
  // birinchi kadrdan fon va ajratilgan personaj tayyor bo‘lsin
  if (project.backdrop) {
    stage('Fon tayyorlanmoqda…');
    await prepareBackdrop(project, media);
  }

  // birinchi kadrdan tish va til chizilsin
  const voiced = voicedClips(project);
  for (const clip of project.clips) {
    const face = project.assets.find((a) => a.id === clip.assetId)?.face;
    if (face && talks(clip, face, voiced.has(clip.id))) await loadTeeth(face.gender);
  }
  await loadFonts(project);
  const talker = new Talker();
  let cutter: PersonCutter | null = null;
  if (project.clips.some((c) => c.cutbg)) {
    stage('Fonni ajratish tayyorlanmoqda…');
    cutter = new PersonCutter();
    await cutter.load();
  }
  const scene = new Scene(project, media, talker, undefined, cutter);
  /** t kadridagi video manbalar va ularning manba vaqti */
  const active = (t: number) => {
    const out: { id: string; asset: Asset; time: number; transform?: Transform; keys?: Keyframe[]; reverse: boolean; item: boolean }[] = [];
    if (!project.tracks.main?.hidden) {
      for (const p of clipsAt(scene.placed, t)) {
        const asset = scene.asset(p.clip.assetId);
        if (asset?.kind === 'video') {
          const { clip } = p;
          out.push({ id: clip.id, asset, time: sourceTime(p, asset, t), transform: clip.transform, keys: clip.keys, reverse: !!clip.speed?.reverse, item: false });
        }
      }
    }
    for (const item of overlaysAt(project, t)) {
      const asset = item.assetId ? scene.asset(item.assetId) : undefined;
      if (asset?.kind === 'video') {
        out.push({ id: item.id, asset, time: overlayTime(item, asset, t), transform: item.transform, keys: item.keys, reverse: false, item: true });
      }
    }
    return out;
  };
  return { scene, talker, active };
}

/** Muqova: t dagi kadr to‘liq o‘lchamda, PNG. */
export async function exportFrame(source: Project, media: Media, t: number, short: Short = 1080): Promise<Blob> {
  const project = structuredClone(source);
  if (!duration(project)) throw new Error('Vaqt chizig‘i bo‘sh — avval video yoki rasm qo‘shing.');
  const at = Math.max(0, Math.min(t, duration(project) - 1 / 30));
  const { width, height } = outputSize(project.aspect, short);
  const { scene, talker, active } = await prepareScene(project, media, () => {});
  const canvas = document.createElement('canvas');
  const compositor = new Compositor(canvas);
  const readers: Reader[] = [];
  try {
    compositor.resize(width, height);
    const pictures = new Map<string, Picture | null>();
    for (const { id, asset, time, transform, keys, item } of active(at)) {
      const reader = await ClipFrames.create(media, asset, [time], decodeScale(asset, width, height, transform, item, keys));
      readers.push(reader);
      pictures.set(id, await reader.next());
    }
    scene.draw(compositor, at, (id) => pictures.get(id) ?? null);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Kadrni saqlab bo‘lmadi.'))), 'image/png'));
  } finally {
    for (const reader of readers) await reader.close().catch(() => {});
    compositor.dispose();
    talker.dispose();
  }
}

export async function exportVideo(o: ExportOptions): Promise<Blob> {
  // eksport davomidagi tahrirlar natijaga ta’sir qilmasin
  const project = structuredClone(o.project);
  const fps = o.fps ?? 30;
  const total = Math.round(duration(project) * fps);
  if (!total) throw new Error('Vaqt chizig‘i bo‘sh — avval video yoki rasm qo‘shing.');

  const { width, height } = outputSize(project.aspect, o.short);
  const bitrate = bitrateFor(o.short, fps, o.quality ?? 'orta');
  if (!(await canEncodeVideo('avc', { width, height, bitrate, frameRate: fps }))) {
    throw new Error(`Bu kompyuter ${width}×${height}, ${fps} kadr/s H.264 kodlay olmaydi. Pastroq sifat yoki 720p ni sinab ko‘ring.`);
  }
  await ensureAac();

  o.onProgress(0, total, 'Ovoz tayyorlanmoqda…');
  const failed = await prepareAudio(project, o.media);
  if (failed.length) throw new Error(`Ovozni o‘qib bo‘lmadi: ${failed.join(', ')}`);
  const mix = buildMix(project, o.media);

  const { scene, talker, active } = await prepareScene(project, o.media, (stage) => o.onProgress(0, total, stage));
  /** har video manba (klip yoki ustki element) uchun kerakli kadr vaqtlari */
  const sources = new Map<string, { asset: Asset; scale: number; times: number[]; reverse: boolean }>();
  for (let i = 0; i < total; i++) {
    for (const { id, asset, time, transform, keys, reverse, item } of active(i / fps)) {
      let source = sources.get(id);
      if (!source) sources.set(id, (source = { asset, scale: decodeScale(asset, width, height, transform, item, keys), times: [], reverse }));
      source.times.push(time);
    }
  }

  const canvas = document.createElement('canvas');
  const compositor = new Compositor(canvas);
  compositor.resize(width, height);
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
  const audio = new AudioSampleSource({ codec: 'aac', bitrate: AUDIO.bitrate });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);

  const readers = new Map<string, Reader>();
  const used = new Map<string, number>();
  const check = () => {
    if (o.signal.aborted) throw new DOMException('Eksport to‘xtatildi', 'AbortError');
  };

  try {
    await output.start();
    let written = 0;
    const writeAudio = async (until: number) => {
      while (written < Math.min(until, mix.length)) {
        const length = Math.min(SR / 2, mix.length - written);
        const [left, right] = renderMix(mix, written, length);
        const data = new Float32Array(length * 2);
        data.set(left, 0);
        data.set(right, length);
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: SR, timestamp: written / SR });
        await audio.add(sample);
        sample.close();
        written += length;
      }
    };

    for (let i = 0; i < total; i++) {
      check();
      const t = i / fps;
      const pictures = new Map<string, Picture | null>();
      for (const { id, asset } of active(t)) {
        let reader = readers.get(id);
        if (!reader) {
          const source = sources.get(id)!;
          reader = await (source.reverse ? ReverseFrames : ClipFrames).create(o.media, asset, source.times, source.scale);
          readers.set(id, reader);
        }
        const picture = await reader.next();
        pictures.set(id, picture && { ...picture, stamp: String(i) });
        used.set(id, (used.get(id) ?? 0) + 1);
      }
      scene.draw(compositor, t, (id) => pictures.get(id) ?? null);
      await video.add(t, 1 / fps);
      await writeAudio(Math.round((t + 0.5) * SR));

      for (const [id, reader] of readers) {
        if (used.get(id) === sources.get(id)!.times.length) {
          await reader.close();
          readers.delete(id);
        }
      }
      if (i % 5 === 0) {
        o.onProgress(i, total, 'Video yozilmoqda…');
        await yieldToUi();
      }
    }
    await writeAudio(mix.length);
    check();
    o.onProgress(total, total, 'Fayl yakunlanmoqda…');
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const reader of readers.values()) await reader.close().catch(() => {});
    compositor.dispose();
    talker.dispose();
  }
}
