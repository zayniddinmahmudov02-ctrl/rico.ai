/** Tish sozlamalari: loyiha bilan saqlanadi. */
import type { Gender } from './ogiz.js';

export type { Gender };

export interface TeethSettings {
  gender: Gender;
  /** tish o‘lchami */
  scale: number;
  /** tish balandligi: − yuqoriga, + pastga */
  shift: number;
}

export const TEETH_SCALE = { min: 0.8, max: 1.2 };
export const TEETH_SHIFT = { min: -0.5, max: 0.5 };

export const defaultTeeth = (): TeethSettings => ({ gender: 'erkak', scale: 1, shift: 0 });

const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** Loyiha faylidagi qiymat; yo‘q yoki noto‘g‘ri bo‘lsa — standart. */
export function parseTeeth(raw: unknown): TeethSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = defaultTeeth();
  return {
    gender: v.gender === 'ayol' || v.gender === 'erkak' ? v.gender : d.gender,
    scale: num(v.scale, d.scale, TEETH_SCALE.min, TEETH_SCALE.max),
    shift: num(v.shift, d.shift, TEETH_SHIFT.min, TEETH_SHIFT.max),
  };
}
