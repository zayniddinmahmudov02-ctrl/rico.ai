/**
 * Ovozni tonini o‘zgartirmasdan sekinlashtirish (WSOLA). 0.5× ijroda ovoz
 * "yo‘g‘onlashib" ketmaydi va lablar bilan solishtirish oson bo‘ladi.
 * Chiqishdagi t vaqt kirishdagi t·rate ga ±8 ms aniqlikda mos keladi.
 */
export function stretch(x: Float32Array, sampleRate: number, rate: number): Float32Array<ArrayBuffer> {
  const N = 2 * Math.round(sampleRate * 0.02); // 40 ms oyna
  const hop = N / 2; // chiqishdagi qadam — Hann oynalari yig‘indisi 1 ga teng
  const tolerance = Math.round(sampleRate * 0.008);
  const sparse = Math.max(1, Math.round(sampleRate / 8000)); // o‘xshashlik siyrak hisoblanadi
  const length = Math.ceil(x.length / rate);
  const out = new Float32Array(length + N);
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const at = (i: number) => (i >= 0 && i < x.length ? x[i] : 0);

  let prev = 0;
  for (let k = 0; k * hop < length; k++) {
    const nominal = Math.round(k * hop * rate);
    let best = nominal;
    if (k > 0) {
      // oldingi bo‘lakning tabiiy davomiga eng o‘xshash joy — to‘lqin uzilmaydi
      const natural = prev + hop;
      let score = -Infinity;
      for (let d = -tolerance; d <= tolerance; d += sparse) {
        let sum = 0;
        for (let i = 0; i < hop; i += sparse) sum += at(natural + i) * at(nominal + d + i);
        if (sum > score) {
          score = sum;
          best = nominal + d;
        }
      }
    }
    const o = k * hop;
    for (let i = 0; i < N; i++) out[o + i] += at(best + i) * win[i];
    prev = best;
  }
  return out.subarray(0, length);
}
