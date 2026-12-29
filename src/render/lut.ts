/** .cube LUT o‘qish. Natija: RGBA8, qizil eng tez o‘zgaradi (3D tekstura tartibi). */
export interface Lut {
  size: number;
  data: Uint8Array;
}

export function parseCube(text: string): Lut {
  let size = 0;
  let oneD = false;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'TITLE') continue;
    if (key === 'LUT_3D_SIZE') size = Number(parts[1]);
    else if (key === 'LUT_1D_SIZE') {
      size = Number(parts[1]);
      oneD = true;
    } else if (key === 'DOMAIN_MIN') min = parts.slice(1, 4).map(Number);
    else if (key === 'DOMAIN_MAX') max = parts.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(key)) values.push(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  }
  if (!Number.isInteger(size) || size < 2 || size > (oneD ? 65536 : 129)) throw new Error('.cube fayli noto‘g‘ri: LUT o‘lchami topilmadi.');
  const expected = (oneD ? size : size ** 3) * 3;
  if (values.length !== expected || values.some((v) => !Number.isFinite(v))) {
    throw new Error(`.cube fayli noto‘g‘ri: ${expected / 3} qator kutilgan, ${Math.floor(values.length / 3)} ta topildi.`);
  }
  const byte = (v: number, c: number) => Math.round(255 * Math.max(0, Math.min(1, (v - min[c]) / (max[c] - min[c] || 1))));
  // 1D LUT har kanal egri chizig‘i — 33³ kubga aylantiriladi
  const out = oneD ? 33 : size;
  const data = new Uint8Array(out ** 3 * 4);
  let i = 0;
  for (let b = 0; b < out; b++) {
    for (let g = 0; g < out; g++) {
      for (let r = 0; r < out; r++) {
        if (oneD) {
          [r, g, b].forEach((v, c) => {
            data[i + c] = byte(values[Math.round((v / (out - 1)) * (size - 1)) * 3 + c], c);
          });
        } else {
          const at = (r + size * (g + size * b)) * 3;
          for (let c = 0; c < 3; c++) data[i + c] = byte(values[at + c], c);
        }
        data[i + 3] = 255;
        i += 4;
      }
    }
  }
  return { size: out, data };
}
