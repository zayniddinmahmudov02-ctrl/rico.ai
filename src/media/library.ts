/** Yuklangan fayllar: o‘qish, keshlash va brauzer xotirasida saqlash. */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { dbDelete, dbGet, dbKeys, dbPut } from '../core/db';
import { uid, type Asset, type AssetKind, type Project } from '../core/types';
import { findFaces } from '../face/detect';
import { largest, manualFace } from '../face/face';
import { parseCube, type Lut } from '../render/lut';
import { decodeAudio, type Pcm } from './decode';

const MAX_IMAGE = 4096;
const MAX_MEDIA_SECONDS = 2 * 60 * 60;

export interface MediaEntry {
  blob: Blob;
  url: string;
  bitmap?: ImageBitmap;
  lut?: Lut;
  thumbnail?: string;
  pcm?: Promise<Pcm | null>;
  /** pcm tayyor bo‘lgach */
  decoded?: Pcm | null;
}

function thumb(source: CanvasImageSource, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d')!;
  const scale = Math.max(canvas.width / width, canvas.height / height);
  ctx.drawImage(source, (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale);
  // WEBP shaffoflikni saqlaydi (JPEG da shaffof logo qora bo‘lib qoladi)
  return canvas.toDataURL('image/webp', 0.8);
}

/** createImageBitmap SVG ni o‘qimaydi: avval kanvasga chiziladi. */
async function rasterSvg(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob.type === 'image/svg+xml' ? blob : new Blob([blob], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || 1024;
    const height = image.naturalHeight || 1024;
    const scale = 1024 / Math.max(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadImage(blob: Blob, svg: boolean): Promise<ImageBitmap> {
  let bitmap = await (svg ? rasterSvg(blob) : createImageBitmap(blob, { imageOrientation: 'from-image' })).catch(() => {
    throw new Error('Rasmni o‘qib bo‘lmadi (PNG, JPG, WEBP yoki SVG sinab ko‘ring).');
  });
  const scale = MAX_IMAGE / Math.max(bitmap.width, bitmap.height);
  if (scale < 1) {
    const small = await createImageBitmap(bitmap, {
      resizeWidth: Math.round(bitmap.width * scale), resizeHeight: Math.round(bitmap.height * scale), resizeQuality: 'high',
    });
    bitmap.close();
    bitmap = small;
  }
  return bitmap;
}

export class Media {
  private entries = new Map<string, MediaEntry>();
  /** ovoz dekodlanib bo‘lganda chaqiriladi (to‘lqin shaklini chizish uchun) */
  onDecoded: () => void = () => {};
  /** uzoqroq ishlar haqida xabar */
  onStatus: (message: string) => void = () => {};

  get(id: string): MediaEntry | undefined {
    return this.entries.get(id);
  }

  /** Rasmdagi yuzlarni topib `asset.face` ga yozadi; xato importni to‘xtatmaydi. */
  private async scan(asset: Asset, entry: MediaEntry) {
    if (asset.kind !== 'image' || !entry.bitmap || asset.face?.found) return;
    this.onStatus(`Yuz qidirilmoqda: ${asset.name}`);
    try {
      const found = await findFaces(entry.bitmap);
      asset.face = { points: asset.face?.points ?? [], gender: asset.face?.gender ?? 'erkak', found, selected: largest(found) };
    } catch (e) {
      console.warn(e);
      this.onStatus('Yuzni avtomatik aniqlab bo‘lmadi — «Klip» bo‘limida qo‘lda belgilang.');
    }
  }

  async import(file: File, options: { faces?: boolean } = {}): Promise<Asset> {
    if (/\.srt$/i.test(file.name)) throw new Error('SRT faylni «Subtitr» bo‘limidan yuklang.');
    const id = uid();
    const { asset, entry } = await this.read(id, file, file.name);
    this.entries.set(id, entry);
    if (options.faces !== false) await this.scan(asset, entry);
    await dbPut('files', id, file);
    void navigator.storage?.persist?.();
    return asset;
  }

  /** Saqlangan loyiha fayllarini qayta ochadi; topilmaganlar ro‘yxatini qaytaradi. */
  async restore(project: Project): Promise<string[]> {
    const missing: string[] = [];
    for (const asset of project.assets) {
      if (this.entries.has(asset.id)) continue;
      try {
        const blob = await dbGet<Blob>('files', asset.id);
        if (!blob) throw new Error('yo‘q');
        const { entry } = await this.read(asset.id, blob, asset.name, asset.kind);
        this.entries.set(asset.id, entry);
        // eski loyihada vaqt chizig‘idagi, qo‘lda belgilanmagan rasmlar ham tekshiriladi (logotip emas)
        if (!manualFace(asset.face) && project.clips.some((c) => c.assetId === asset.id)) await this.scan(asset, entry);
      } catch {
        missing.push(asset.name);
      }
    }
    return missing;
  }

  /** Hech bir saqlangan loyihada ishlatilmaydigan eski fayllarni o‘chiradi. */
  async prune(keep: Set<string>) {
    for (const key of await dbKeys('files')) {
      if (!keep.has(String(key))) await dbDelete('files', String(key));
    }
  }

  /** `keep` dan boshqa fayllarni xotiradan bo‘shatadi; diskdagisi qoladi. */
  retain(keep: Set<string>) {
    for (const [id, e] of this.entries) {
      if (keep.has(id)) continue;
      URL.revokeObjectURL(e.url);
      e.bitmap?.close();
      this.entries.delete(id);
    }
  }

  /** Fayl ovozi (48 kHz stereo); bir marta dekodlanadi. */
  pcm(id: string): Promise<Pcm | null> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.resolve(null);
    if (!entry.pcm) {
      entry.pcm = decodeAudio(entry.blob).then((pcm) => {
        entry.decoded = pcm;
        this.onDecoded();
        return pcm;
      });
      entry.pcm.catch(() => (entry.pcm = undefined));
    }
    return entry.pcm;
  }

  private async read(id: string, blob: Blob, name: string, known?: AssetKind): Promise<{ asset: Asset; entry: MediaEntry }> {
    const entry: MediaEntry = { blob, url: '' };
    const asset: Asset = { id, kind: 'video', name, size: blob.size, duration: 0, width: 0, height: 0, hasAudio: false };
    const isLut = known ? known === 'lut' : /\.cube$/i.test(name);
    const isImage = known ? known === 'image' : blob.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name);

    if (isLut) {
      asset.kind = 'lut';
      entry.lut = parseCube(await blob.text());
    } else if (isImage) {
      asset.kind = 'image';
      entry.bitmap = await loadImage(blob, blob.type === 'image/svg+xml' || /\.svg$/i.test(name));
      asset.width = entry.bitmap.width;
      asset.height = entry.bitmap.height;
      entry.thumbnail = thumb(entry.bitmap, asset.width, asset.height);
    } else {
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      try {
        if (!(await input.canRead())) throw new Error(`«${name}» — bu turdagi faylni o‘qib bo‘lmaydi.`);
        const video = await input.getPrimaryVideoTrack();
        const audio = await input.getPrimaryAudioTrack();
        if (!video && !audio) throw new Error(`«${name}» ichida video ham, ovoz ham yo‘q.`);
        asset.kind = video ? 'video' : 'audio';
        asset.hasAudio = !!audio;
        asset.duration = await input.computeDuration();
        if (asset.duration > MAX_MEDIA_SECONDS) throw new Error('Fayl 2 soatdan uzun.');
        if (video) {
          if (!(await video.canDecode())) {
            throw new Error(`«${name}»: ${((await video.getCodec()) ?? 'noma’lum').toUpperCase()} video kodeki bu kompyuterda o‘qilmaydi. H.264 MP4 sinab ko‘ring.`);
          }
          asset.width = await video.getDisplayWidth();
          asset.height = await video.getDisplayHeight();
          const sink = new CanvasSink(video, { width: 320 });
          const first = await video.getFirstTimestamp();
          const frame = await sink.getCanvas(Math.max(first, Math.min(1, asset.duration / 3)));
          if (frame) entry.thumbnail = thumb(frame.canvas, frame.canvas.width, frame.canvas.height);
        }
      } finally {
        input.dispose();
      }
    }
    entry.url = URL.createObjectURL(blob);
    return { asset, entry };
  }
}
