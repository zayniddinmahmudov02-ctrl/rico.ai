/**
 * Keyframe: joylashuv, o‘lcham, burilish, shaffoflik va filtr kuchi vaqt bo‘yicha.
 * Vaqt — element boshidan soniyada. Toza funksiyalar.
 */
import { defaultTransform, type Clip, type Ease, type Keyframe, type Overlay, type Transform } from './types';

export const EASES: readonly (readonly [Ease, string])[] = [
  ['linear', 'Tekis'], ['in', 'Sekin boshlanish'], ['out', 'Sekin tugash'], ['inout', 'Ikkala chetda sekin'],
  ['back', 'Oshib qaytish'], ['hold', 'Sakrab (kutib)'],
];

export function ease(kind: Ease, u: number): number {
  if (kind === 'in') return u ** 3;
  if (kind === 'out') return 1 - (1 - u) ** 3;
  if (kind === 'inout') return u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
  if (kind === 'back') return 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
  if (kind === 'hold') return 0;
  return u;
}

const PROPS = ['x', 'y', 'scale', 'rotation', 'opacity', 'strength'] as const;
export type Animated = Pick<Keyframe, (typeof PROPS)[number]>;

/** keyframe qo‘llanadigan element: asosiy klip yoki ustki element */
export type Owner = Clip | Overlay;

const isOverlay = (o: Owner): o is Overlay => 'layerId' in o;

/** yarim kadr: shu yaqinlikdagi keyframe «shu joyda» hisoblanadi */
const NEAR = 1 / 60 + 1e-6;

/** elementning keyframesiz (doimiy) qiymatlari */
export function staticValues(owner: Owner): Animated {
  const t = owner.transform ?? defaultTransform();
  return {
    x: t.x, y: t.y, scale: t.scale, rotation: t.rotation,
    opacity: owner.opacity ?? 1,
    strength: isOverlay(owner) ? 1 : owner.color.filterStrength,
  };
}

export function interpolate(keys: Keyframe[], at: number): Animated {
  let i = keys.findIndex((k) => k.at > at);
  if (i < 0) i = keys.length;
  const a = keys[Math.max(0, i - 1)];
  const b = keys[Math.min(keys.length - 1, i)];
  const u = b.at - a.at > 1e-9 ? ease(a.ease, Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at)))) : 0;
  return Object.fromEntries(PROPS.map((p) => [p, a[p] + (b[p] - a[p]) * u])) as unknown as Animated;
}

export const valuesAt = (owner: Owner, local: number): Animated =>
  owner.keys?.length ? interpolate(owner.keys, local) : staticValues(owner);

/** paydo bo‘lish va so‘nishning t vaqtidagi ulushi: 0 — ko‘rinmaydi, 1 — to‘liq */
export function fadeAt(owner: Owner, local: number): number {
  let k = 1;
  if (owner.fadeIn) k = Math.min(k, local / owner.fadeIn);
  if (owner.fadeOut) k = Math.min(k, (owner.duration - local) / owner.fadeOut);
  return Math.max(0, Math.min(1, k));
}

/** t vaqtidagi ko‘rinish: joylashuv, shaffoflik, filtr kuchi */
export function animated(owner: Owner, local: number): { transform: Transform; opacity: number; strength: number } {
  const base = owner.transform ?? defaultTransform();
  const fade = fadeAt(owner, local);
  if (!owner.keys?.length) return { transform: base, opacity: (owner.opacity ?? 1) * fade, strength: staticValues(owner).strength };
  const v = interpolate(owner.keys, local);
  return { transform: { ...base, x: v.x, y: v.y, scale: v.scale, rotation: v.rotation }, opacity: v.opacity * fade, strength: v.strength };
}

export const keyAt = (owner: Owner, local: number): Keyframe | undefined =>
  owner.keys?.find((k) => Math.abs(k.at - local) <= NEAR);

/** shu vaqtga keyframe qo‘yadi yoki mavjudini yangilaydi */
export function setKey(owner: Owner, local: number, patch: Partial<Animated> & { ease?: Ease } = {}): Keyframe {
  const at = Math.max(0, Math.min(owner.duration, local));
  let key = keyAt(owner, at);
  if (!key) {
    const keys = owner.keys ?? [];
    const prev = keys.filter((k) => k.at < at).at(-1);
    key = { at, ...valuesAt(owner, at), ease: prev?.ease ?? 'inout' };
    owner.keys = [...keys, key].sort((a, b) => a.at - b.at);
  }
  Object.assign(key, patch);
  return key;
}

export function removeKey(owner: Owner, local: number): void {
  const found = keyAt(owner, local);
  if (!found) return;
  // oxirgi keyframe olinsa, uning qiymati doimiy bo‘lib qoladi
  if (owner.keys!.length === 1) clearKeys(owner, local);
  else owner.keys = owner.keys!.filter((k) => k !== found);
}

/** hamma keyframe o‘chadi; `local` dagi ko‘rinish saqlanadi */
export function clearKeys(owner: Owner, local: number): void {
  if (!owner.keys?.length) return;
  const v = interpolate(owner.keys, local);
  delete owner.keys;
  write(owner, v);
}

function write(owner: Owner, patch: Partial<Animated>): void {
  const { opacity, strength, ...move } = patch;
  if (Object.keys(move).length) Object.assign((owner.transform ??= defaultTransform()), move);
  if (opacity !== undefined) owner.opacity = opacity;
  if (strength !== undefined && !isOverlay(owner)) owner.color.filterStrength = strength;
}

/** Foydalanuvchi o‘zgartirishi: keyframe bor bo‘lsa shu vaqtga yoziladi, bo‘lmasa doimiy qiymatga. */
export function change(owner: Owner, local: number, patch: Partial<Animated>): void {
  if (owner.keys?.length) setKey(owner, local, patch);
  else write(owner, patch);
}

/** bo‘lish va kesishda: [a, b] oralig‘iga tushadigan keyframelar, chetlarida oraliq qiymat bilan */
export function windowKeys(keys: Keyframe[] | undefined, a: number, b: number): Keyframe[] | undefined {
  if (!keys?.length) return undefined;
  const sample = (at: number): Keyframe => ({ at: at - a, ...interpolate(keys, at), ease: (keys.filter((k) => k.at <= at).at(-1) ?? keys[0]).ease });
  const inside = keys.filter((k) => k.at >= a - 1e-6 && k.at <= b + 1e-6).map((k) => ({ ...k, at: Math.max(0, k.at - a) }));
  const out = [...inside];
  if (keys[0].at < a - 1e-6 && !(inside[0] && inside[0].at < 1e-6)) out.unshift(sample(a));
  if (keys.at(-1)!.at > b + 1e-6 && !(inside.at(-1) && inside.at(-1)!.at > b - a - 1e-6)) out.push(sample(b));
  return out.length ? out : [sample(a)];
}

export const scaleKeys = (keys: Keyframe[] | undefined, k: number): Keyframe[] | undefined =>
  keys?.map((x) => ({ ...x, at: x.at * k }));
