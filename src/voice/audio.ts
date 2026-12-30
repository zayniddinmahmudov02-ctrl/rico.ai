/** Ovoz yozuvini tayyorlash: sifatini tekshirish, pauzalarni olib tashlash, balandlikni tenglash. Toza funksiyalar. */
import { periods } from '../audio/voice';

/** ovoz almashtirish modeli ishlaydigan chastota */
export const VC_RATE = 16000;
/** yozuvdagi eng kam nutq, soniya */
export const MIN_SPEECH = 15;
/** bundan qisqa yozuvda ba’zi tovushlar yetishmay qolishi mumkin */
export const GOOD_SPEECH = 30;
/** o‘rganishga shuncha nutq yetadi: ko‘prog‘i natijani yaxshilamaydi, xotirani band qiladi */
export const MAX_SPEECH = 60;
/**
 * Model balandlikka sezgir: past yozilgan namunada o‘xshashlik ancha tushadi.
 * 0.07–0.1 oralig‘i sinovda eng yaxshi natija bergan.
 */
const LEVEL = 0.08;
const FRAME = 0.02;

function levels(audio: Float32Array, rate: number): number[] {
  const size = Math.round(rate * FRAME);
  const out: number[] = [];
  for (let at = 0; at + size <= audio.length; at += size) {
    let energy = 0;
    for (let i = at; i < at + size; i++) energy += audio[i] * audio[i];
    out.push(10 * Math.log10(energy / size + 1e-10));
  }
  return out;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? -100;
}

/** Faqat gapirilgan qismlar, pauzalarsiz. */
export function speechOnly(audio: Float32Array, rate = VC_RATE): Float32Array {
  const size = Math.round(rate * FRAME);
  const db = levels(audio, rate);
  const threshold = Math.max(-60, percentile(db, 0.95) - 30);
  // so‘z boshi va oxiri kesilib qolmasin
  const keep = db.map((_, i) => db.slice(Math.max(0, i - 4), i + 5).some((v) => v > threshold));
  const out = new Float32Array(keep.filter(Boolean).length * size);
  let at = 0;
  keep.forEach((use, i) => {
    if (!use) return;
    out.set(audio.subarray(i * size, (i + 1) * size), at);
    at += size;
  });
  return out;
}

/** Pauzalarsiz nutqning o‘rtacha (RMS) balandligi. */
export function loudness(audio: Float32Array, rate = VC_RATE): number {
  const speech = speechOnly(audio, rate);
  let energy = 0;
  for (const v of speech) energy += v * v;
  return speech.length ? Math.sqrt(energy / speech.length) : 0;
}

/** Nutq balandligini `level` ga (odatda model kutgan darajaga) keltiradi. */
export function leveled(audio: Float32Array, rate = VC_RATE, level = LEVEL): Float32Array {
  const current = loudness(audio, rate);
  if (!current) return audio;
  const gain = level / current;
  return audio.map((v) => Math.max(-1, Math.min(1, v * gain)));
}

/**
 * Asl AI ovozi jim bo‘lgan joyda o‘tkazilgan ovoz ham jim bo‘ladi: model u yerga yozuvdagi
 * shovqinni qo‘yadi, natijada gap chetidagi jimlik kesilmay, video cho‘zilib ketadi.
 */
export function hush(audio: Float32Array, source: Float32Array, rate = VC_RATE): Float32Array {
  const size = Math.round(rate * FRAME);
  const db = levels(source, rate);
  if (!db.length) return audio;
  // so‘z boshi va oxiri uchun bir kadr zaxira
  const open = db.map((_, i) => (db.slice(Math.max(0, i - 1), i + 2).some((v) => v > -50) ? 1 : 0));
  const last = open.length - 1;
  return audio.map((v, i) => {
    // kadr o‘rtalari orasida ravon o‘tish: chertki eshitilmaydi
    const x = Math.min(last, Math.max(0, i / size - 0.5));
    const a = Math.floor(x);
    return v * (open[a] + (open[Math.min(last, a + 1)] - open[a]) * (x - a));
  });
}

export interface Quality {
  /** pauzalarsiz nutq uzunligi, soniya */
  speech: number;
  /** saqlashga to‘sqinlik qiladigan kamchilik */
  error: string | null;
  warnings: string[];
}

export function checkRecording(audio: Float32Array, rate = VC_RATE): Quality {
  const db = levels(audio, rate);
  const loud = percentile(db, 0.95);
  const speech = speechOnly(audio, rate).length / rate;
  const fail = (error: string): Quality => ({ speech, error, warnings: [] });
  if (loud < -55) return fail('Ovoz deyarli eshitilmayapti. Mikrofonni tekshirib, qayta yozing.');
  if (speech < MIN_SPEECH) return fail(`Atigi ${Math.floor(speech)} soniya nutq bor, kamida ${MIN_SPEECH} soniya kerak. Matnni oxirigacha o‘qing.`);

  const warnings: string[] = [];
  if (speech < GOOD_SPEECH) warnings.push('Yozuv qisqa: matn to‘liq o‘qilsa, talaffuz aniqroq chiqadi.');
  let clipped = 0;
  for (const v of audio) if (Math.abs(v) > 0.99) clipped++;
  if (clipped > audio.length * 0.001) warnings.push('Ovoz juda baland va buzilgan joylari bor. Mikrofondan uzoqroq gapiring.');
  if (loud - percentile(db, 0.05) < 20) warnings.push('Fonda shovqin ko‘p. Tinchroq joyda yozsangiz, ovoz aniqroq o‘xshaydi.');
  return { speech, error: null, warnings };
}

/** O‘rtacha (median) ovoz balandligi, Hz; ovozli joy bo‘lmasa 0. */
export function medianPitch(audio: Float32Array, rate = VC_RATE): number {
  const found = periods(audio, rate).filter(Boolean).sort();
  return found.length ? rate / found[found.length >> 1] : 0;
}

/** Matnni o‘qiydigan AI ovoz foydalanuvchining balandligiga yaqini bo‘ladi. */
export const baseFor = (pitch: number): 'f1' | 'm1' => (pitch >= 165 ? 'f1' : 'm1');

/** `max` soniyadan oshmaydigan bo‘laklar; kesish joyi — bo‘lak oxiridagi eng sokin nuqta. */
export function chunks(audio: Float32Array, rate = VC_RATE, max = 15): Float32Array[] {
  const limit = Math.round(max * rate);
  const size = Math.round(rate * FRAME);
  const out: Float32Array[] = [];
  let from = 0;
  while (audio.length - from > limit) {
    let best = from + limit;
    let quiet = Infinity;
    for (let at = from + Math.round(limit * 0.6); at + size <= from + limit; at += size) {
      let energy = 0;
      for (let i = at; i < at + size; i++) energy += audio[i] * audio[i];
      if (energy < quiet) {
        quiet = energy;
        best = at + (size >> 1);
      }
    }
    out.push(audio.subarray(from, best));
    from = best;
  }
  out.push(audio.subarray(from));
  return out;
}
