/**
 * Rasmdagi yuzlarni topish: MediaPipe Face Landmarker. Model va WASM loyiha
 * ichida (public/mediapipe), rasm kompyuterdan chiqmaydi.
 */
import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import type { DetectedFace } from '../core/types';

const BASE = `${import.meta.env.BASE_URL}mediapipe`;

/** 468 yuz nuqtasi va 10 qorachiq nuqtasi (468–477): nigoh qorachiqni aniq suradi */
export const POINTS = 478;
/** bundan kichik yuzni jonlantirib bo‘lmaydi, piksel */
const MIN_FACE = 32;

let job: Promise<FaceLandmarker> | null = null;

function landmarker(): Promise<FaceLandmarker> {
  if (!job) {
    job = (async () => {
      const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
      return FaceLandmarker.createFromOptions(
        { wasmLoaderPath: `${BASE}/wasm/vision_wasm_internal.js`, wasmBinaryPath: `${BASE}/wasm/vision_wasm_internal.wasm` },
        {
          baseOptions: { modelAssetPath: `${BASE}/face_landmarker.task`, delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 6,
          // standart 0.5 da xira fondagi dog‘ ham «yuz» bo‘lib chiqadi
          minFaceDetectionConfidence: 0.65,
          minFacePresenceConfidence: 0.65,
          outputFaceBlendshapes: true,
        },
      );
    })();
    job.catch(() => (job = null)); // keyingi safar qayta urinib ko‘riladi
  }
  return job;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Kadrni qoplaydigan, bir-birining ustiga chiqqan kvadrat bo‘laklar. */
export function tiles(width: number, height: number, divisor: number): Box[] {
  const side = Math.min(width, height) / divisor;
  const axis = (length: number) => {
    const count = Math.max(1, Math.ceil((length - side) / (side * 0.6)) + 1);
    return Array.from({ length: count }, (_, i) => (count === 1 ? (length - side) / 2 : (i * (length - side)) / (count - 1)));
  };
  return axis(height).flatMap((y) => axis(width).map((x) => ({ x, y, w: side, h: side })));
}

interface Found {
  /** manba pikselida, [x, y, z, …] */
  mesh: number[];
  box: Box;
  jawOpen: number;
}

/** `area` qismini kvadratlamasdan kanvasga olib, undagi yuzlarni manba koordinatasida qaytaradi. */
function detectIn(model: FaceLandmarker, source: ImageBitmap, area: Box, canvas: HTMLCanvasElement): Found[] {
  // kichik bo‘lak kattalashtiriladi, juda katta rasm kichraytiriladi
  const scale = Math.min(1280, Math.max(640, Math.max(area.w, area.h))) / Math.max(area.w, area.h);
  canvas.width = Math.max(2, Math.round(area.w * scale));
  canvas.height = Math.max(2, Math.round(area.h * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, -area.x * scale, -area.y * scale, source.width * scale, source.height * scale);
  const result: FaceLandmarkerResult = model.detect(canvas);
  return result.faceLandmarks.map((points, f) => {
    const mesh: number[] = [];
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < POINTS; i++) {
      const x = area.x + points[i].x * area.w;
      const y = area.y + points[i].y * area.h;
      // z kengligi x bilan bir xil o‘lchovda
      mesh.push(x, y, points[i].z * area.w);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const jawOpen = result.faceBlendshapes?.[f]?.categories.find((c) => c.categoryName === 'jawOpen')?.score ?? 0;
    return { mesh, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, jawOpen };
  });
}

const size = (b: Box) => Math.max(b.w, b.h);

/**
 * Video kadridagi eng katta yuzning markazi (0…1) — bitta tez o‘tish (kuzatish uchun).
 * Topilmasa null.
 */
export async function faceCenter(source: ImageBitmap): Promise<{ x: number; y: number } | null> {
  const model = await landmarker();
  const canvas = document.createElement('canvas');
  const found = detectIn(model, source, { x: 0, y: 0, w: source.width, h: source.height }, canvas)
    .sort((a, b) => size(b.box) - size(a.box))[0];
  return found ? { x: (found.box.x + found.box.w / 2) / source.width, y: (found.box.y + found.box.h / 2) / source.height } : null;
}

function sameFace(a: Box, b: Box): boolean {
  const distance = Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);
  return distance < 0.45 * Math.max(size(a), size(b));
}

/** Burilish va og‘iz ochiqligi — ogohlantirishlar uchun. */
function measure(f: Found): DetectedFace {
  const p = (i: number) => ({ x: f.mesh[i * 3], y: f.mesh[i * 3 + 1], z: f.mesh[i * 3 + 2] });
  const left = p(234);
  const right = p(454);
  const inner = p(78);
  const outer = p(308);
  const up = p(13);
  const down = p(14);
  return {
    mesh: f.mesh.map((v) => Math.round(v * 10) / 10),
    yaw: Math.round((Math.atan2(right.z - left.z, right.x - left.x) * 180) / Math.PI),
    mouthOpen: Math.round((Math.hypot(down.x - up.x, down.y - up.y) / (Math.hypot(outer.x - inner.x, outer.y - inner.y) || 1)) * 100) / 100,
    jawOpen: Math.round(f.jawOpen * 100) / 100,
  };
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Rasmdagi barcha yuzlar, chapdan o‘ngga. Avval butun rasm, keyin kichik yuzlar
 * uchun bo‘laklar kattalashtirib tekshiriladi; har bir topilgan yuz o‘z atrofi
 * qirqib olinib qayta aniqlanadi.
 */
export async function findFaces(source: ImageBitmap): Promise<DetectedFace[]> {
  const model = await landmarker();
  const canvas = document.createElement('canvas');
  const rough: Box[] = [];
  const scan = async (areas: Box[]) => {
    for (let i = 0; i < areas.length; i++) {
      for (const f of detectIn(model, source, areas[i], canvas)) {
        if (size(f.box) >= MIN_FACE && !rough.some((b) => sameFace(b, f.box))) rough.push(f.box);
      }
      if (i % 4 === 3) await pause();
    }
    await pause();
  };
  const { width, height } = source;
  await scan([{ x: 0, y: 0, w: width, h: height }]);
  await scan(tiles(width, height, 1.6));
  await scan(tiles(width, height, 2.6));
  if (!rough.length) await scan(tiles(width, height, 4.2));

  const faces: Found[] = [];
  for (const box of rough) {
    const around = (scale: number) => {
      const side = size(box) * scale;
      return { x: box.x + box.w / 2 - side / 2, y: box.y + box.h / 2 - side / 2, w: side, h: side };
    };
    // yolg‘on topilma ikki xil kattalikdagi qirqimda takrorlanmaydi
    const best = detectIn(model, source, around(1.9), canvas).find((f) => sameFace(f.box, box));
    const again = best && detectIn(model, source, around(2.7), canvas).some((f) => sameFace(f.box, box));
    if (best && again && !faces.some((other) => sameFace(other.box, best.box))) faces.push(best);
    await pause();
  }
  return faces.sort((a, b) => a.box.x + a.box.w / 2 - (b.box.x + b.box.w / 2)).map(measure);
}
