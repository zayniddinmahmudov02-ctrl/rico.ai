/**
 * Segmentatsiya niqobini tozalash: model 256×256 da ishlaydi, shuning uchun chet
 * rasmning o‘z chiziqlariga moslanadi (guided filter), keyin yumshatiladi va
 * chetdagi eski fon rangi tozalanadi. Toza funksiyalar: brauzersiz sinaladi.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** (2r+1)×(2r+1) oyna o‘rtachasi; chetda oyna qisqaradi. */
export function boxMean(src: Float32Array, width: number, height: number, r: number): Float32Array {
  const row = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const at = y * width;
    let sum = 0;
    for (let x = 0; x <= Math.min(r, width - 1); x++) sum += src[at + x];
    for (let x = 0; x < width; x++) {
      row[at + x] = sum / (Math.min(width - 1, x + r) - Math.max(0, x - r) + 1);
      if (x + r + 1 < width) sum += src[at + x + r + 1];
      if (x - r >= 0) sum -= src[at + x - r];
    }
  }
  const sums = new Float64Array(width);
  for (let y = 0; y <= Math.min(r, height - 1); y++) for (let x = 0; x < width; x++) sums[x] += row[y * width + x];
  for (let y = 0; y < height; y++) {
    const count = Math.min(height - 1, y + r) - Math.max(0, y - r) + 1;
    for (let x = 0; x < width; x++) {
      out[y * width + x] = sums[x] / count;
      if (y + r + 1 < height) sums[x] += row[(y + r + 1) * width + x];
      if (y - r >= 0) sums[x] -= row[(y - r) * width + x];
    }
  }
  return out;
}

/** Bilinear o‘lcham o‘zgartirish (piksel markazlari mos). */
export function resize(src: Float32Array, width: number, height: number, toWidth: number, toHeight: number): Float32Array {
  const out = new Float32Array(toWidth * toHeight);
  const sx = width / toWidth;
  const sy = height / toHeight;
  for (let y = 0; y < toHeight; y++) {
    const v = Math.max(0, Math.min(height - 1, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(v);
    const y1 = Math.min(height - 1, y0 + 1);
    const fy = v - y0;
    for (let x = 0; x < toWidth; x++) {
      const u = Math.max(0, Math.min(width - 1, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(u);
      const x1 = Math.min(width - 1, x0 + 1);
      const fx = u - x0;
      const top = src[y0 * width + x0] * (1 - fx) + src[y0 * width + x1] * fx;
      const bottom = src[y1 * width + x0] * (1 - fx) + src[y1 * width + x1] * fx;
      out[y * toWidth + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

/** RGBA dan uchta 0…1 kanal. */
function channels(rgba: Uint8ClampedArray): [Float32Array, Float32Array, Float32Array] {
  const n = rgba.length / 4;
  const out: [Float32Array, Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c][i] = rgba[i * 4 + c] / 255;
  return out;
}

/** guided filter shu o‘lchamdan katta ishlamaydi (tezlik uchun) */
const GUIDE_SIDE = 640;

/**
 * Rangli «guided filter»: niqob chetini rasmdagi rang chegarasiga yopishtiradi.
 * `rgba` va `mask` bir o‘lchamda; koeffitsiyentlar kichik nusxada hisoblanadi.
 */
export function refine(rgba: Uint8ClampedArray, mask: Float32Array, width: number, height: number, radius = 0.012, eps = 1e-4): Float32Array {
  const scale = Math.min(1, GUIDE_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const r = Math.max(1, Math.round(radius * Math.max(w, h)));
  const full = channels(rgba);
  const I = full.map((c) => resize(c, width, height, w, h));
  const p = resize(mask, width, height, w, h);
  const n = w * h;
  const mean = (src: Float32Array) => boxMean(src, w, h, r);
  const product = (a: Float32Array, b: Float32Array) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = a[i] * b[i];
    return out;
  };

  const meanI = I.map(mean);
  const meanP = mean(p);
  const covIp = I.map((c, k) => {
    const m = mean(product(c, p));
    for (let i = 0; i < n; i++) m[i] -= meanI[k][i] * meanP[i];
    return m;
  });
  // kovariatsiya matritsasi: rr rg rb gg gb bb
  const PAIRS = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]] as const;
  const variance = PAIRS.map(([a, b]) => {
    const m = mean(product(I[a], I[b]));
    for (let i = 0; i < n; i++) m[i] -= meanI[a][i] * meanI[b][i];
    return m;
  });

  const A = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const rr = variance[0][i] + eps;
    const rg = variance[1][i];
    const rb = variance[2][i];
    const gg = variance[3][i] + eps;
    const gb = variance[4][i];
    const bb = variance[5][i] + eps;
    // simmetrik 3×3 matritsaga teskari
    const c00 = gg * bb - gb * gb;
    const c01 = gb * rb - rg * bb;
    const c02 = rg * gb - gg * rb;
    const c11 = rr * bb - rb * rb;
    const c12 = rb * rg - rr * gb;
    const c22 = rr * gg - rg * rg;
    const det = rr * c00 + rg * c01 + rb * c02 || 1e-12;
    const [x, y, z] = [covIp[0][i], covIp[1][i], covIp[2][i]];
    const a0 = (c00 * x + c01 * y + c02 * z) / det;
    const a1 = (c01 * x + c11 * y + c12 * z) / det;
    const a2 = (c02 * x + c12 * y + c22 * z) / det;
    A[0][i] = a0;
    A[1][i] = a1;
    A[2][i] = a2;
    B[i] = meanP[i] - a0 * meanI[0][i] - a1 * meanI[1][i] - a2 * meanI[2][i];
  }

  const up = (src: Float32Array) => resize(mean(src), w, h, width, height);
  const a = A.map(up);
  const b = up(B);
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = clamp01(a[0][i] * full[0][i] + a[1][i] * full[1][i] + a[2][i] * full[2][i] + b[i]);
  return out;
}

/** Xira «tuman»ni olib tashlaydi va chetni biroz ichkariga suradi; o‘tish yumshoq qoladi. */
export function tighten(mask: Float32Array, low = 0.2, high = 0.85): Float32Array {
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = smoothstep(low, high, mask[i]);
  return out;
}

/**
 * Odam rasm chetida kesilgan bo‘lsa (yelka), yangi fonda tik chiziq ko‘rinmasin:
 * chap, o‘ng va yuqori chetga mayin so‘nish. Pastki chet kadr pastida turadi — unga tegilmaydi.
 */
export function featherEdges(mask: Float32Array, width: number, height: number, side = 0.03, top = 0.012): void {
  const sx = Math.max(1, Math.round(width * side));
  const sy = Math.max(1, Math.round(height * top));
  for (let y = 0; y < height; y++) {
    const fy = y < sy ? smoothstep(0, sy, y + 0.5) : 1;
    for (let x = 0; x < width; x++) {
      const near = Math.min(x, width - 1 - x);
      const f = fy * (near < sx ? smoothstep(0, sx, near + 0.5) : 1);
      if (f < 1) mask[y * width + x] *= f;
    }
  }
}

/**
 * Yelka rasm chetida kesilgan joydagi o‘tkir burchakni yumaloqlaydi: kesik chiziq
 * yelkaning davomiga o‘xshab qoladi. Atrofida odam kam (burchak) piksellar olinadi;
 * to‘g‘ri va qiya chiziqlarda atrofning qariyb yarmi odam, shuning uchun ular qoladi.
 */
export function roundShoulders(mask: Float32Array, width: number, height: number, radius = 0.2): void {
  const r = Math.max(2, Math.round(width * radius));
  // rasmdan tashqari — bo‘sh
  const wide = width + 2 * r;
  const padded = new Float32Array(wide * height);
  for (let y = 0; y < height; y++) padded.set(mask.subarray(y * width, (y + 1) * width), y * wide + r);
  const cover = boxMean(padded, wide, height, r);
  for (const right of [false, true]) {
    const column = right ? width - 2 : 1;
    let top = 0;
    while (top < height && mask[top * width + column] < 0.5) top++;
    if (top === 0 || top >= height) continue;
    for (let y = Math.max(0, top - r); y < Math.min(height, top + r); y++) {
      for (let k = 0; k < r; k++) {
        const x = right ? width - 1 - k : k;
        mask[y * width + x] *= smoothstep(0.34, 0.46, cover[y * wide + x + r]);
      }
    }
  }
}

/**
 * Alfa kanalini yozadi va yarim shaffof chetdagi eski fon rangini yaqin atrofdagi
 * aniq odam rangi bilan almashtiradi (och fondagi rasm to‘q fonga qo‘yilganda oq hoshiya chiqmasin).
 */
export function applyMatte(rgba: Uint8ClampedArray, mask: Float32Array, width: number, height: number): void {
  const scale = Math.min(1, GUIDE_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const r = Math.max(2, Math.round(0.012 * Math.max(w, h)));
  const solid = resize(mask, width, height, w, h);
  for (let i = 0; i < solid.length; i++) solid[i] = smoothstep(0.85, 1, solid[i]);
  const weight = boxMean(solid, w, h, r);
  const front = channels(rgba).map((channel) => {
    const small = resize(channel, width, height, w, h);
    for (let i = 0; i < small.length; i++) small[i] *= solid[i];
    return boxMean(small, w, h, r);
  });
  for (let i = 0; i < w * h; i++) for (const c of front) c[i] = weight[i] > 1e-4 ? c[i] / weight[i] : -1;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / height));
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const alpha = mask[i];
      if (alpha > 0.02 && alpha < 0.98) {
        const k = fy * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / width));
        const keep = alpha * alpha;
        if (front[0][k] >= 0) {
          for (let c = 0; c < 3; c++) rgba[i * 4 + c] = rgba[i * 4 + c] * keep + front[c][k] * 255 * (1 - keep);
        }
      }
      rgba[i * 4 + 3] = Math.round(rgba[i * 4 + 3] * alpha);
    }
  }
}

/** Ko‘rinadigan (alfa ≥ chegara) qismning o‘rni; bo‘sh bo‘lsa null. */
export function alphaBox(rgba: Uint8ClampedArray, width: number, height: number, threshold = 128): Box | null {
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
