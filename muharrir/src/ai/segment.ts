/** Uzun yozuvni jimlik joyidan 15 soniyadan qisqa bo‘laklarga ajratadi. */
import { autoThreshold, envelope } from '../audio/analyze';

const WIN = 0.02;
const PAD = 0.2;
/** zaxira bilan birga 15 s dan oshmaydi */
const MAX = 14.5;
const MIN = 6;

/** [boshlanish, tugash] namunalarda. Butunlay jim joylar tashlab ketiladi. */
export function splitSpeech(audio: Float32Array, sampleRate: number): [number, number][] {
  const env = envelope(audio, sampleRate, WIN);
  const threshold = autoThreshold(env);
  const speech = (i: number) => env[i] > threshold;
  const n = env.length;
  const at = (seconds: number) => Math.round(seconds / WIN);
  const out: [number, number][] = [];

  let pos = 0;
  while (pos < n) {
    if (!speech(pos)) {
      pos++;
      continue;
    }
    let end = n;
    if (pos + at(MAX) < n) {
      // eng uzun jimlikning o‘rtasidan; jimlik bo‘lmasa eng sokin joydan
      let bestRun = 0;
      let quiet = Infinity;
      let cut = pos + at(MAX);
      let quietCut = cut;
      let run = 0;
      for (let i = pos + at(MIN); i <= pos + at(MAX); i++) {
        run = speech(i) ? 0 : run + 1;
        if (run >= bestRun && run >= 5) {
          bestRun = run;
          cut = i - (run >> 1);
        }
        const local = env[i - 2] + env[i - 1] + env[i];
        if (local < quiet) {
          quiet = local;
          quietCut = i - 1;
        }
      }
      end = bestRun ? cut : quietCut;
    }
    let last = end;
    while (last > pos + 1 && !speech(last - 1)) last--;
    const from = Math.max(out.length ? out.at(-1)![1] : 0, Math.round((pos * WIN - PAD) * sampleRate));
    const to = Math.min(audio.length, Math.round((last * WIN + PAD) * sampleRate));
    // bitta qisqa shiqillash so‘z emas
    if ((last - pos) * WIN >= 0.1) out.push([from, to]);
    pos = end;
  }
  return out;
}
