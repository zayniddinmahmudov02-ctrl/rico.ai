/**
 * Og‘iz ichi: tish va til rasmlari (USC ICT-FaceKit, MIT — public/assets/mouth).
 * Rasmlar bir marta yuklanadi; chizuvchi ularni sinxron oladi.
 */
import './ogiz.js';
import type { Gender, OgizSet } from './ogiz.js';

/** public/assets/mouth — sinov sahifalarida ham to‘g‘ri manzil chiqishi uchun BASE_URL dan */
const BASE = `${import.meta.env.BASE_URL}assets/mouth`;

const jobs = new Map<Gender, Promise<OgizSet>>();
const ready = new Map<Gender, OgizSet>();

/** Rasmlarni yuklaydi (keshlanadi). Eksportdan oldin kutiladi. */
export function loadTeeth(gender: Gender): Promise<OgizSet> {
  let job = jobs.get(gender);
  if (!job) {
    job = Ogiz.load(BASE, gender).then((set) => {
      ready.set(gender, set);
      return set;
    }, (e: unknown) => {
      jobs.delete(gender); // keyingi safar qayta urinib ko‘riladi
      throw e;
    });
    jobs.set(gender, job);
  }
  return job;
}

/** Yuklangan to‘plam yoki null (hali yuklanmagan). */
export const teethSet = (gender: Gender): OgizSet | null => ready.get(gender) ?? null;

/** Og‘iz atrofidagi teri yorug‘ligi (rasm piksellaridagi to‘rtburchak). */
export function brightnessAround(source: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number): number {
  const ctx = source.getContext('2d', { willReadFrequently: true });
  const left = Math.max(0, Math.floor(x0));
  const top = Math.max(0, Math.floor(y0));
  const w = Math.min(source.width, Math.ceil(x1)) - left;
  const h = Math.min(source.height, Math.ceil(y1)) - top;
  if (!ctx || w < 2 || h < 2) return 0.9;
  return Ogiz.brightnessFrom(ctx.getImageData(left, top, w, h));
}
