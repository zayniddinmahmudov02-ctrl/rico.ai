/**
 * Video kadridagi odamni fondan ajratish (MediaPipe, shu kompyuterda). Natija —
 * manba nisbatidagi, foni shaffof kanvas.
 */
import type { ImageSegmenter } from '@mediapipe/tasks-vision';

const BASE = `${import.meta.env.BASE_URL}mediapipe`;
/** chiqadigan kanvasning uzun tomoni: kattaroq kirish aniqlik bermaydi, sekinlashtiradi */
const LONG = 960;
/** model kirishi kvadrat */
const SIDE = 256;

export class PersonCutter {
  private model: ImageSegmenter | null = null;
  private loading: Promise<void> | null = null;
  private input: HTMLCanvasElement | null = null;
  private frames = new Map<string, { canvas: OffscreenCanvas; stamp: string }>();
  private mask: OffscreenCanvas | null = null;
  /** model tayyor bo‘lgach (ko‘rish qayta chiziladi) */
  onReady: () => void = () => {};
  onError: (message: string) => void = () => {};

  load(): Promise<void> {
    this.loading ??= (async () => {
      const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
      this.model = await ImageSegmenter.createFromOptions(
        { wasmLoaderPath: `${BASE}/wasm/vision_wasm_internal.js`, wasmBinaryPath: `${BASE}/wasm/vision_wasm_internal.wasm` },
        {
          baseOptions: { modelAssetPath: `${BASE}/selfie_multiclass_256x256.tflite`, delegate: 'CPU' },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        },
      );
      this.onReady();
    })();
    this.loading.catch((e: unknown) => {
      this.loading = null;
      console.warn(e);
      this.onError('Fonni ajratish modeli yuklanmadi.');
    });
    return this.loading;
  }

  /**
   * `key` — element id si, `stamp` — kadr belgisi: o‘zgarmagan bo‘lsa qayta
   * hisoblanmaydi. Model hali yuklanmagan bo‘lsa null.
   */
  cut(key: string, source: TexImageSource, width: number, height: number, stamp: string): OffscreenCanvas | null {
    if (!this.model) {
      void this.load().catch(() => {});
      return null;
    }
    const scale = Math.min(1, LONG / Math.max(width, height));
    const w = Math.max(2, Math.round(width * scale));
    const h = Math.max(2, Math.round(height * scale));
    let frame = this.frames.get(key);
    if (frame && frame.stamp === stamp && frame.canvas.width === w && frame.canvas.height === h) return frame.canvas;
    if (!frame) {
      this.frames.set(key, (frame = { canvas: new OffscreenCanvas(w, h), stamp: '' }));
      // eski kliplarning kanvaslari to‘planmasin
      if (this.frames.size > 4) this.frames.delete(this.frames.keys().next().value!);
    }
    frame.canvas.width = w;
    frame.canvas.height = h;
    frame.stamp = stamp;

    const input = (this.input ??= document.createElement('canvas'));
    input.width = input.height = SIDE;
    const small = input.getContext('2d', { willReadFrequently: true })!;
    small.drawImage(source as CanvasImageSource, 0, 0, SIDE, SIDE);
    const result = this.model.segment(input);
    try {
      // 0-sinf — fon
      const background = result.confidenceMasks![0];
      const data = background.getAsFloat32Array();
      const image = new ImageData(background.width, background.height);
      for (let i = 0; i < data.length; i++) {
        const person = 1 - data[i];
        // o‘rta qiymatlar keskinlashtiriladi: chet tiniqroq
        const a = Math.max(0, Math.min(1, (person - 0.3) / 0.4));
        image.data[i * 4 + 3] = a * a * (3 - 2 * a) * 255;
      }
      const mask = (this.mask ??= new OffscreenCanvas(background.width, background.height));
      mask.width = background.width;
      mask.height = background.height;
      mask.getContext('2d')!.putImageData(image, 0, 0);
      const g = frame.canvas.getContext('2d')!;
      g.clearRect(0, 0, w, h);
      g.drawImage(source as CanvasImageSource, 0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      g.imageSmoothingQuality = 'high';
      g.drawImage(mask, 0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    } finally {
      result.close();
    }
    return frame.canvas;
  }
}
