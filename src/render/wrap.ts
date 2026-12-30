/** So‘zlarni qatorlarga bo‘lish: oddiy va animatsiyali subtitr uchun bir xil. */

export interface WrappedWord {
  text: string;
  index: number;
  x: number;
  width: number;
}

/** `count` so‘z ko‘pi bilan `max` tadan, yakka so‘z qolmaydigan bo‘laklarga: [boshi, oxiri). */
export function chunk(count: number, max: number): [number, number][] {
  const n = Math.ceil(count / max);
  return Array.from({ length: n }, (_, i): [number, number] => [Math.round((i * count) / n), Math.round(((i + 1) * count) / n)]);
}

/**
 * `ctx.font` oldindan o‘rnatilgan bo‘lishi kerak. Sig‘masa ikki qator qilinadi:
 * uzunliklari yaqin va (uch so‘zdan boshlab) yakka so‘z qolmaydigan bo‘linish.
 */
export function wrapWords(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, words: string[], maxWidth: number, space: number,
): WrappedWord[][] {
  const widths = words.map((text) => ctx.measureText(text).width);
  const lineOf = (from: number, to: number) => {
    let x = 0;
    return words.slice(from, to).map((text, i): WrappedWord => {
      const width = widths[from + i];
      const word = { text, index: from + i, x, width };
      x += width + space;
      return word;
    });
  };
  const wide = (from: number, to: number) => widths.slice(from, to).reduce((a, b) => a + b, 0) + space * Math.max(0, to - from - 1);
  const n = words.length;
  if (wide(0, n) <= maxWidth) return [lineOf(0, n)];

  let best = 0;
  let score = Infinity;
  for (let at = 1; at < n; at++) {
    const [a, b] = [wide(0, at), wide(at, n)];
    if (a > maxWidth || b > maxWidth) continue;
    const orphan = n > 2 && (at === 1 || n - at === 1) ? maxWidth : 0;
    const value = Math.max(a, b) + orphan;
    if (value < score) [best, score] = [at, value];
  }
  if (best) return [lineOf(0, best), lineOf(best, n)];

  // ikki qatorga sig‘maydi: ketma-ket to‘ldiriladi (chaqiruvchi shriftni kichraytiradi)
  const lines: WrappedWord[][] = [];
  let from = 0;
  for (let to = 1; to <= n; to++) {
    if (to - from > 1 && wide(from, to) > maxWidth) {
      lines.push(lineOf(from, to - 1));
      from = to - 1;
    }
  }
  lines.push(lineOf(from, n));
  return lines;
}
