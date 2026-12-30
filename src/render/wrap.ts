/** So‘zlarni qatorlarga bo‘lish: oddiy va animatsiyali subtitr uchun bir xil. */

export interface WrappedWord {
  text: string;
  index: number;
  x: number;
  width: number;
}

/** `ctx.font` oldindan o‘rnatilgan bo‘lishi kerak. */
export function wrapWords(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, words: string[], maxWidth: number, space: number,
): WrappedWord[][] {
  const lines: WrappedWord[][] = [[]];
  let lineWidth = 0;
  words.forEach((text, index) => {
    const w = ctx.measureText(text).width;
    if (lineWidth && lineWidth + space + w > maxWidth) {
      lines.push([]);
      lineWidth = 0;
    }
    const x = lineWidth ? lineWidth + space : 0;
    lines.at(-1)!.push({ text, index, x, width: w });
    lineWidth = x + w;
  });
  return lines;
}
