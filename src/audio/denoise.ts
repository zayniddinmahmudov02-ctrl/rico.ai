/**
 * Shovqinni tozalash: RNNoise (WASM, Apache-2.0 o‘rami, BSD model). Shu
 * kompyuterda ishlaydi; kutubxona faqat birinchi ishlatilganda yuklanadi.
 */
import type { Stereo } from './dsp';

/** RNNoise natijasi ikki kadr (20 ms) kechikadi — o‘lchab tekshirilgan */
const DELAY = 960;

export async function denoise(source: Stereo): Promise<Stereo> {
  const { Rnnoise } = await import('@shiguredo/rnnoise-wasm');
  const rnnoise = await Rnnoise.load();
  const size = rnnoise.frameSize;
  const clean = async (data: Float32Array) => {
    const state = rnnoise.createDenoiseState();
    const out = new Float32Array(data.length);
    const frame = new Float32Array(size);
    try {
      for (let at = 0, n = 0; at < data.length + DELAY; at += size, n++) {
        frame.fill(0);
        // model 16 bitli qiymatlarni kutadi
        for (let i = 0; i < size && at + i < data.length; i++) frame[i] = data[at + i] * 32768;
        state.processFrame(frame);
        for (let i = 0; i < size; i++) {
          const to = at + i - DELAY;
          if (to >= 0 && to < out.length) out[to] = frame[i] / 32768;
        }
        // uzun faylda interfeys qotib qolmasin
        if (n % 500 === 499) await new Promise((resolve) => setTimeout(resolve));
      }
    } finally {
      state.destroy();
    }
    return out;
  };
  const left = await clean(source.left);
  return { left, right: source.right === source.left ? left : await clean(source.right) };
}
