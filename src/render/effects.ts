/**
 * «Effekt» yo‘lagi: asosiy video ustidagi vaqtli effektlar. Toza funksiya —
 * ko‘rish va eksport bir xil kadr beradi.
 */
import type { Effect, EffectId } from '../core/types';
import type { Fx } from '../motion/camera';

export const EFFECTS: readonly { id: EffectId; label: string }[] = [
  { id: 'xira', label: 'Xiralik' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'silkinish', label: 'Silkinish' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'chaqnash', label: 'Chaqnash' },
  { id: 'radial', label: 'Markazga cho‘zish' },
  { id: 'vhs', label: 'Eski kaseta' },
  { id: 'piksel', label: 'Piksel' },
  { id: 'kozgu', label: 'Ko‘zgu' },
];

export const effectLabel = (id: EffectId) => EFFECTS.find((e) => e.id === id)?.label ?? id;

export const neutralFx = (t: number): Fx => ({
  zoom: 1, x: 0, y: 0, angle: 0, rgb: 0, slice: 0, blur: 0, flash: [0, 0, 0, 0],
  grain: 0, scan: 0, vignette: 0, seed: Math.round(t * 30) % 997,
});

export const effectsAt = (effects: Effect[] | undefined, t: number): Effect[] =>
  (effects ?? []).filter((e) => t >= e.start - 1e-6 && t < e.start + e.duration - 1e-6);

export function applyEffects(base: Fx, effects: Effect[], t: number): Fx {
  const fx: Fx = { ...base, flash: [...base.flash] };
  for (const e of effects) {
    const s = e.strength;
    const local = t - e.start;
    /** chetlarida 0,12 s da paydo bo‘lib, yo‘qoladi */
    const edge = Math.max(0, Math.min(1, local / 0.12, (e.duration - local) / 0.12));
    if (e.type === 'xira') fx.gauss = Math.max(fx.gauss ?? 0, 0.04 * s * edge);
    else if (e.type === 'zoom') fx.zoom *= 1 + 0.4 * s * (0.5 - 0.5 * Math.cos((2 * Math.PI * local) / e.duration));
    else if (e.type === 'silkinish') {
      fx.x += 0.025 * s * Math.sin(local * 73) * edge;
      fx.y += 0.018 * s * Math.cos(local * 59) * edge;
      // chetlari ochilib qolmasin
      fx.zoom *= 1 + 0.06 * s * edge;
    } else if (e.type === 'glitch') {
      // uzuq-uzuq: har 0,1 s da yoqiladi yoki o‘chadi
      const on = (Math.floor(local * 10) * 7) % 5 < 3 ? 1 : 0.15;
      fx.slice = Math.max(fx.slice, s * on * edge);
      fx.rgb += 0.022 * s * on * edge;
    } else if (e.type === 'chaqnash') fx.flash = [1, 1, 1, Math.max(fx.flash[3], s * Math.max(0, 1 - (local % 0.5) / 0.2))];
    else if (e.type === 'radial') fx.radial = Math.max(fx.radial ?? 0, 0.14 * s * edge);
    else if (e.type === 'vhs') {
      fx.grain += 0.2 * s;
      fx.scan += 0.22 * s;
      fx.rgb += 0.007 * s;
      fx.vignette += 0.35 * s;
      if (local % 1.3 < 0.12) fx.slice = Math.max(fx.slice, 0.35 * s);
    } else if (e.type === 'piksel') fx.pixel = Math.round(270 - 232 * s * edge);
    else if (e.type === 'kozgu') fx.mirror = 1;
  }
  return fx;
}
