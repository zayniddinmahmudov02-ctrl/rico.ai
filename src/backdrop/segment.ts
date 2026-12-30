/**
 * Personajni fondan ajratish: MediaPipe Image Segmenter (selfie multiclass).
 * Model loyiha ichida (public/mediapipe), rasm kompyuterdan chiqmaydi.
 */
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { alphaBox, applyMatte, featherEdges, refine, resize, roundShoulders, tighten, type Box } from './matte';

export interface Cutout {
  /** asl rasm o‘lchamida, foni shaffof */
  bitmap: ImageBitmap;
  /** odam turgan joy, rasm pikselida */
  box: Box;
}

const BASE = `${import.meta.env.BASE_URL}mediapipe`;
/** model baribir 256×256 ga kichraytiradi; kattaroq kirish foyda bermaydi */
const INPUT = 768;
/** shundan kam joyni egallagan «odam» — topilmagan hisoblanadi */
const MIN_COVER = 0.02;

let job: Promise<ImageSegmenter> | null = null;

function segmenter(): Promise<ImageSegmenter> {
  if (!job) {
    job = (async () => {
      const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
      return ImageSegmenter.createFromOptions(
        { wasmLoaderPath: `${BASE}/wasm/vision_wasm_internal.js`, wasmBinaryPath: `${BASE}/wasm/vision_wasm_internal.wasm` },
        {
          baseOptions: { modelAssetPath: `${BASE}/selfie_multiclass_256x256.tflite`, delegate: 'CPU' },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        },
      );
    })();
    job.catch(() => (job = null)); // keyingi safar qayta urinib ko‘riladi
  }
  return job;
}

/** Har pikselning «odam» ehtimoli, rasm o‘lchamida. Rasm kvadratga joylanadi: cho‘zilmaydi. */
async function personMask(source: ImageBitmap): Promise<Float32Array> {
  const model = await segmenter();
  const { width, height } = source;
  const scale = INPUT / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const side = Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, side, side);
  const left = Math.floor((side - w) / 2);
  const top = Math.floor((side - h) / 2);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, left, top, w, h);

  const result = model.segment(canvas);
  try {
    // 0-sinf — fon; qolgani soch, teri, kiyim va boshqalar
    const background = result.confidenceMasks?.[0];
    if (!background) throw new Error('Segmentatsiya natija bermadi.');
    const data = background.getAsFloat32Array();
    const k = background.width / side;
    const inner = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = Math.min(background.height - 1, Math.round((y + top) * k)) * background.width;
      for (let x = 0; x < w; x++) inner[y * w + x] = 1 - data[row + Math.min(background.width - 1, Math.round((x + left) * k))];
    }
    return resize(inner, w, h, width, height);
  } finally {
    result.close();
  }
}

function read(source: ImageBitmap): ImageData {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, source.width, source.height);
}

/** Shaffof rasm tayyor: ajratish shart emas, faqat ko‘rinadigan joyi o‘lchanadi. */
export async function fromTransparent(source: ImageBitmap): Promise<Cutout | null> {
  const box = alphaBox(read(source).data, source.width, source.height);
  return box && { bitmap: await createImageBitmap(source), box };
}

/** Odam topilmasa null. */
export async function cutOut(source: ImageBitmap): Promise<Cutout | null> {
  const rough = await personMask(source);
  const { width, height } = source;
  const image = read(source);
  const mask = tighten(refine(image.data, rough, width, height));
  // tartib muhim: yumshatilgan chet ustunida «odam» qolmaydi, burchak topilmay qoladi
  roundShoulders(mask, width, height);
  featherEdges(mask, width, height);
  applyMatte(image.data, mask, width, height);
  const box = alphaBox(image.data, width, height);
  if (!box || box.w * box.h < width * height * MIN_COVER) return null;
  return { bitmap: await createImageBitmap(image), box };
}
