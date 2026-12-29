/** Ochko‘z CTC dekodlash, so‘z vaqtlari bilan. Bo‘sh belgi (blank) = lug‘at uzunligi. */
import type { Word } from '../core/types';

export function decodeCtc(
  logProbs: Float32Array, frames: number, vocab: string[], frameSeconds: number, offset = 0,
): Word[] {
  const size = vocab.length + 1;
  const blank = vocab.length;
  const words: Word[] = [];
  let text = '';
  let start = 0;
  let end = 0;
  let previous = blank;
  const push = () => {
    // yakka tinish belgisi oldingi so‘zga qo‘shiladi
    if (text && !/[\p{L}\p{N}]/u.test(text) && words.length) words.at(-1)!.text += text;
    else if (text) words.push({ text, start: offset + start * frameSeconds, end: offset + end * frameSeconds });
    text = '';
  };
  for (let t = 0; t < frames; t++) {
    let best = 0;
    for (let i = 1; i < size; i++) if (logProbs[t * size + i] > logProbs[t * size + best]) best = i;
    if (best !== blank) {
      const char = vocab[best];
      if (best !== previous) {
        if (char === ' ') push();
        else {
          if (!text) start = t;
          text += char;
          // tinish belgisi so‘zning tugash vaqtini cho‘zmaydi
          if (/[\p{L}\p{N}ʻ’]/u.test(char)) end = t + 1;
        }
      } else if (char !== ' ' && /[\p{L}\p{N}ʻ’]/u.test(char)) end = t + 1;
    }
    previous = best;
  }
  push();
  return words;
}
