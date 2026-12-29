/**
 * Ko‘z qatlami uchun tekstura tayyorlash: qorachiqsiz ko‘z oqi (chetlari
 * kengaytirilgan) va alohida qorachiq. AI ishlatilmaydi — oddiy piksel
 * to‘ldirish.
 */
import { EYES, type Pt } from '../face/template';
import { inPolygon } from '../mesh/triangulate';

export interface EyeAsset {
  /** asl rasm bo‘lagi: ko‘z tinch holatda bo‘lganda aynan shu ko‘rinadi */
  original: ImageData;
  sclera: ImageData;
  iris: ImageData;
  /** ko‘z oqi bo‘lagining rasm ichidagi o‘rni */
  x: number;
  y: number;
  /** qorachiq markazi va sprayt yarim o‘lchami, rasm piksellarida */
  irisX: number;
  irisY: number;
  irisHalf: number;
  /** ko‘z oqining o‘rtacha rangi (0..255) — tish rangi shu yorug‘likka moslanadi */
  white: [number, number, number];
}

const clampInt = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Math.round(v)));

export function prepareEyes(source: HTMLCanvasElement, points: Pt[]): EyeAsset[] {
  const ctx = source.getContext('2d', { willReadFrequently: true })!;
  const iod = Math.hypot(
    points[EYES[1].pupil].x - points[EYES[0].pupil].x, points[EYES[1].pupil].y - points[EYES[0].pupil].y);
  // qovoq chetidagi kiprik/teri aralash piksellar qatlamga o‘tmasligi kerak
  const rim = Math.max(2, Math.round(iod * 0.016));
  return EYES.map((eye) => {
    const poly = [...eye.upper.map((i) => points[i]), ...eye.lower.slice(1, -1).reverse().map((i) => points[i])];
    const center = points[eye.pupil];
    const radius = Math.max(2, Math.hypot(points[eye.iris].x - center.x, points[eye.iris].y - center.y));

    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const span = Math.max(...xs) - Math.min(...xs);
    const pad = Math.ceil(Math.max(span * 0.35, radius));
    const x0 = clampInt(Math.min(...xs) - pad, 0, source.width - 1);
    const y0 = clampInt(Math.min(...ys) - pad, 0, source.height - 1);
    const w = Math.max(2, clampInt(Math.max(...xs) + pad, 0, source.width) - x0);
    const h = Math.max(2, clampInt(Math.max(...ys) + pad, 0, source.height) - y0);

    const original = ctx.getImageData(x0, y0, w, h);
    const src = original.data;
    const inside = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        inside[y * w + x] = inPolygon(x0 + x + 0.5, y0 + y + 0.5, poly) ? 1 : 0;
      }
    }

    const cx = center.x - x0;
    const cy = center.y - y0;
    const removeR = radius * 1.14;
    const distIris = (x: number, y: number) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy);

    // Ko‘z oqining o‘rtacha rangi (eng yorug‘ yarmi)
    const samples: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (inside[i] && distIris(i % w, Math.floor(i / w)) > removeR) samples.push(i);
    }
    const luma = (i: number) => src[i * 4] + src[i * 4 + 1] + src[i * 4 + 2];
    samples.sort((a, b) => luma(b) - luma(a));
    const bright = samples.slice(0, Math.max(1, samples.length >> 1));
    const white = [0, 1, 2].map((c) =>
      samples.length ? bright.reduce((sum, i) => sum + src[i * 4 + c], 0) / bright.length : 225);

    // 1) Qorachiqni olib tashlash: qatorma-qator ikki yondan interpolyatsiya
    const sclera = new ImageData(new Uint8ClampedArray(src), w, h);
    const out = sclera.data;
    for (let y = 0; y < h; y++) {
      const pick = (dir: number) => {
        for (let x = Math.round(cx); x >= 0 && x < w; x += dir) {
          if (distIris(x, y) <= removeR) continue;
          const i = y * w + x;
          return inside[i] && luma(i) > (white[0] + white[1] + white[2]) * 0.6 ? i : -1;
        }
        return -1;
      };
      const l = pick(-1);
      const r = pick(1);
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (distIris(x, y) > removeR) continue;
        const t = Math.min(1, Math.max(0, (x - (cx - removeR)) / (2 * removeR)));
        for (let c = 0; c < 3; c++) {
          const a = l >= 0 ? src[l * 4 + c] : white[c];
          const b = r >= 0 ? src[r * 4 + c] : white[c];
          out[i * 4 + c] = a + (b - a) * t;
        }
      }
    }

    // 2) Konturdan tashqarini ko‘z oqi bilan kengaytirish (ko‘z katta ochilganda)
    const base = new Uint8ClampedArray(out);
    const columns: ([number, number] | null)[] = [];
    for (let x = 0; x < w; x++) {
      let top = -1;
      let bottom = -1;
      for (let y = 0; y < h; y++) {
        if (inside[y * w + x]) {
          if (top < 0) top = y;
          bottom = y;
        }
      }
      if (top < 0) columns.push(null);
      else {
        const cut = Math.min(rim, Math.floor((bottom - top) / 3));
        columns.push([top + cut, bottom - Math.floor(cut / 2)]);
      }
    }
    const first = columns.findIndex((c) => c);
    let last = first;
    columns.forEach((c, i) => c && (last = i));
    if (first >= 0) {
      const margin = Math.min(rim + 1, Math.floor((last - first) / 4));
      for (let x = 0; x < w; x++) {
        const sx = clampInt(x, first + margin, last - margin);
        const col = columns[sx];
        if (!col) continue;
        const inset = Math.round((col[1] - col[0]) * 0.14);
        const own = columns[x];
        for (let y = 0; y < h; y++) {
          if (own && y >= own[0] && y <= own[1]) continue;
          const sy = clampInt(y, col[0] + inset, col[1] - inset);
          for (let c = 0; c < 3; c++) out[(y * w + x) * 4 + c] = base[(sy * w + sx) * 4 + c];
        }
      }
    }

    // 3) Qorachiq sprayti: qovoq ostidagi qismi simmetriya bo‘yicha tiklanadi
    const half = Math.ceil(removeR + 2);
    const size = half * 2;
    const iris = new ImageData(size, size);
    const big = ctx.getImageData(Math.round(center.x) - half, Math.round(center.y) - half, size, size).data;
    const ox = Math.round(center.x) - half;
    const oy = Math.round(center.y) - half;
    const visible = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < size && y < size
      && inPolygon(ox + x + 0.5, oy + y + 0.5, poly)
      && inPolygon(ox + x + 0.5, oy + y + 0.5 - rim, poly)
      && inPolygon(ox + x + 0.5, oy + y + 0.5 + rim / 2, poly);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(ox + x + 0.5 - center.x, oy + y + 0.5 - center.y);
        // iris chetidan keyin yumshoq so‘nadi, shunda halqa ko‘rinmaydi
        const alpha = Math.min(1, Math.max(0, (removeR + 0.3 - d) / (removeR - radius + 0.3)));
        if (alpha <= 0) continue;
        const mirrors: [number, number][] = [[x, y], [x, size - 1 - y], [size - 1 - x, y], [size - 1 - x, size - 1 - y]];
        // qorachiq radial simmetrik: ko‘rinmasa, shu radiusdagi gorizontal nuqta olinadi
        for (const k of [1, 0.85, 0.65, 0.4]) {
          const dx = Math.round((x < half ? -d : d) * k);
          mirrors.push([half + dx, half], [half - dx, half]);
        }
        const found = mirrors.find(([mx, my]) => visible(mx, my)) ?? [half, half];
        const j = (found[1] * size + found[0]) * 4;
        const i = (y * size + x) * 4;
        iris.data[i] = big[j];
        iris.data[i + 1] = big[j + 1];
        iris.data[i + 2] = big[j + 2];
        iris.data[i + 3] = alpha * 255;
      }
    }

    return {
      original, sclera, iris, x: x0, y: y0, irisX: ox + half, irisY: oy + half, irisHalf: half,
      white: [white[0], white[1], white[2]],
    };
  });
}
