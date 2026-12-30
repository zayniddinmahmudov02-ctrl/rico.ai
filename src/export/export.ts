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
import type { Asset, Project, Transform } from '../core/types';
import { SR } from '../media/decode';
import type { Media } from '../media/library';
import { Compositor } from '../render/compositor';
import { FPS, outputSize, overlayTime, Scene, sourceTime, type Picture } from '../render/scene';
import { cropOf } from '../render/transform';
import { talks, voicedClips } from '../face/face';
import { Talker } from '../talk/talker';

export interface ExportOptions {
  project: Project;
  media: Media;
  /** qisqa tomon: 1080 yoki 720 */
  short: 1080 | 720;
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

/** Bitta klip kadrlarini ketma-ket dekodlaydi. */
class ClipFrames {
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
 * Katta manbani chiqishdan ancha katta o‘lchamda dekodlash shart emas. Qirqilgan
 * yoki kattalashtirilgan tasvirga mos ravishda ko‘proq piksel olinadi.
 */
function decodeScale(asset: Asset, width: number, height: number, transform: Transform | undefined, item: boolean): number {
  const [, , w, h] = transform ? cropOf(transform) : [0, 0, 1, 1];
  const zoom = transform?.scale ?? 1;
  const need = item ? (width * zoom) / (asset.width * w) : Math.max(width / (asset.width * w), height / (asset.height * h)) * Math.max(1, zoom);
  return Math.min(1, need * 1.2);
}

export async function exportVideo(o: ExportOptions): Promise<Blob> {
  // eksport davomidagi tahrirlar natijaga ta’sir qilmasin
  const project = structuredClone(o.project);
  const total = Math.round(duration(project) * FPS);
  if (!total) throw new Error('Vaqt chizig‘i bo‘sh — avval video yoki rasm qo‘shing.');

  const { width, height } = outputSize(project.aspect, o.short);
  const bitrate = o.short === 1080 ? 8_000_000 : 5_000_000;
  if (!(await canEncodeVideo('avc', { width, height, bitrate }))) {
    throw new Error(`Bu kompyuter ${width}×${height} H.264 kodlay olmaydi. 720p ni sinab ko‘ring.`);
  }
  await ensureAac();

  o.onProgress(0, total, 'Ovoz tayyorlanmoqda…');
  const failed = await prepareAudio(project, o.media);
  if (failed.length) throw new Error(`Ovozni o‘qib bo‘lmadi: ${failed.join(', ')}`);
  const mix = buildMix(project, o.media);

  // birinchi kadrdan fon va ajratilgan personaj tayyor bo‘lsin
  if (project.backdrop) {
    o.onProgress(0, total, 'Fon tayyorlanmoqda…');
    await prepareBackdrop(project, o.media);
  }

  // birinchi kadrdan tish va til chizilsin
  const voiced = voicedClips(project);
  for (const clip of project.clips) {
    const face = project.assets.find((a) => a.id === clip.assetId)?.face;
    if (face && talks(clip, face, voiced.has(clip.id))) await loadTeeth(face.gender);
  }
  const talker = new Talker();
  const scene = new Scene(project, o.media, talker);
  /** har video manba (klip yoki ustki element) uchun kerakli kadr vaqtlari */
  const sources = new Map<string, { asset: Asset; scale: number; times: number[] }>();
  /** t kadridagi video manbalar va ularning manba vaqti */
  const active = (t: number) => {
    const out: { id: string; asset: Asset; time: number; transform?: Transform; item: boolean }[] = [];
    if (!project.tracks.main?.hidden) {
      for (const p of clipsAt(scene.placed, t)) {
        const asset = scene.asset(p.clip.assetId);
        if (asset?.kind === 'video') out.push({ id: p.clip.id, asset, time: sourceTime(p, asset, t), transform: p.clip.transform, item: false });
      }
    }
    for (const item of overlaysAt(project, t)) {
      const asset = item.assetId ? scene.asset(item.assetId) : undefined;
      if (asset?.kind === 'video') out.push({ id: item.id, asset, time: overlayTime(item, asset, t), transform: item.transform, item: true });
    }
    return out;
  };
  for (let i = 0; i < total; i++) {
    for (const { id, asset, time, transform, item } of active(i / FPS)) {
      let source = sources.get(id);
      if (!source) sources.set(id, (source = { asset, scale: decodeScale(asset, width, height, transform, item), times: [] }));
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
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);

  const readers = new Map<string, ClipFrames>();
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
      const t = i / FPS;
      const pictures = new Map<string, Picture | null>();
      for (const { id, asset } of active(t)) {
        let reader = readers.get(id);
        if (!reader) {
          const source = sources.get(id)!;
          reader = await ClipFrames.create(o.media, asset, source.times, source.scale);
          readers.set(id, reader);
        }
        pictures.set(id, await reader.next());
        used.set(id, (used.get(id) ?? 0) + 1);
      }
      scene.draw(compositor, t, (id) => pictures.get(id) ?? null);
      await video.add(t, 1 / FPS);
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
