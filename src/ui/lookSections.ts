/** Asosiy klip va ustki element uchun umumiy bo‘limlar: keyframe, niqob, chroma key, aralashtirish. */
import { change, clearKeys, EASES, keyAt, removeKey, setKey, valuesAt, type Owner } from '../core/keys';
import { place } from '../core/timeline';
import type { BlendMode, Chroma, Mask, MaskType, Overlay } from '../core/types';
import type { Ctx } from './context';
import { button, checkbox, field, h, select, slider } from './dom';

const percent = (v: number) => `${Math.round(v * 100)}%`;

const isOverlay = (o: Owner): o is Overlay => 'layerId' in o;

/** element boshlanish vaqti */
export const startOf = (ctx: Ctx, owner: Owner): number =>
  isOverlay(owner) ? owner.start : (place(ctx.store.project.clips).find((p) => p.clip.id === owner.id)?.start ?? 0);

/** kursorning element ichidagi vaqti */
export const localOf = (ctx: Ctx, owner: Owner): number =>
  Math.max(0, Math.min(owner.duration, ctx.player.time - startOf(ctx, owner)));

/** bo‘limning ochiq-yopiq holati panel qayta chizilganda saqlanadi */
const opened = new Set<string>();

const seeded = new Set<string>();

export function section(id: string, title: string, children: (Node | null)[], initially = false): HTMLElement {
  // `initially` — birinchi ko‘rsatilganda ochiq; foydalanuvchi yopsa, yopiq qoladi
  if (initially && !seeded.has(id)) {
    seeded.add(id);
    opened.add(id);
  }
  const el = h('details', { class: 'frame', open: opened.has(id), 'data-section': id },
    h('summary', {}, title), ...children.filter((c): c is Node => !!c));
  el.addEventListener('toggle', () => (el.open ? opened.add(id) : opened.delete(id)));
  return el;
}

/** kursordagi keyframeni qo‘yadi yoki olib tashlaydi */
export function toggleKey(ctx: Ctx, owner: Owner): void {
  const local = localOf(ctx, owner);
  if (keyAt(owner, local)) removeKey(owner, local);
  else setKey(owner, local);
  ctx.store.commit();
}

export function keySection(ctx: Ctx, owner: Owner, filtered: boolean): HTMLElement {
  const { store, player } = ctx;
  const start = startOf(ctx, owner);
  const local = localOf(ctx, owner);
  const keys = owner.keys ?? [];
  const here = keyAt(owner, local);
  const active = here ?? keys.filter((k) => k.at <= local).at(-1) ?? keys[0];
  const go = (direction: 1 | -1) => {
    const next = direction > 0 ? keys.find((k) => k.at > local + 0.02) : [...keys].reverse().find((k) => k.at < local - 0.02);
    if (next) player.seek(start + next.at);
  };
  const now = valuesAt(owner, local);
  const value = (id: string, name: string, key: 'opacity' | 'strength') => {
    const el = slider(name, now[key], {
      min: 0, max: 1, step: 0.02, reset: 1, format: percent,
      input: (v) => { change(owner, localOf(ctx, owner), { [key]: v }); store.preview(); },
      change: () => store.commit(),
    });
    el.querySelector('input')!.id = id;
    return el;
  };
  return section('keys', `Animatsiya (keyframe)${keys.length ? ` · ${keys.length}` : ''}`, [
    h('div', { class: 'row' },
      button('‹', () => go(-1), { title: 'Oldingi keyframe', id: 'keyPrev', disabled: !keys.length }),
      button(here ? '◆ Olib tashlash' : '◇ Keyframe qo‘yish', () => toggleKey(ctx, owner), { id: 'keyToggle', title: 'K' }),
      button('›', () => go(1), { title: 'Keyingi keyframe', id: 'keyNext', disabled: !keys.length })),
    h('p', { class: 'hint' }, keys.length
      ? 'Kursorni suring va joylashuv, o‘lcham, burish yoki shaffoflikni o‘zgartiring — keyframe o‘zi qo‘yiladi.'
      : 'Birinchi keyframeni qo‘ying, kursorni suring va elementni o‘zgartiring.'),
    active ? field('Shu nuqtadan keyingi harakat', select(EASES, active.ease, (v) => {
      active.ease = v;
      store.commit();
    }, { id: 'keyEase' })) : null,
    value('opacity', 'Shaffofmaslik', 'opacity'),
    filtered ? value('keyStrength', 'Filtr kuchi', 'strength') : null,
    keys.length ? button('Hamma keyframeni o‘chirish', () => {
      clearKeys(owner, localOf(ctx, owner));
      store.commit();
    }, { class: 'wide danger', id: 'keyClear' }) : null,
  ]);
}

const MASKS: readonly (readonly [MaskType | '', string])[] = [
  ['', 'Niqobsiz'], ['linear', 'Chiziq (yarmi)'], ['mirror', 'Yo‘lak'], ['circle', 'Doira'], ['rect', 'To‘rtburchak'],
  ['heart', 'Yurak'], ['star', 'Yulduz'],
];

export function maskSection(ctx: Ctx, owner: Owner): HTMLElement {
  const { store } = ctx;
  const { mask } = owner;
  const num = (name: string, key: 'x' | 'y' | 'size' | 'rotation' | 'feather', min: number, max: number, step: number, reset: number) => {
    const el = slider(name, mask![key], {
      min, max, step, reset, format: key === 'rotation' ? (v) => `${Math.round(v)}°` : percent,
      input: (v) => { mask![key] = v; store.preview(); },
      change: () => store.commit(),
    });
    el.querySelector('input')!.id = `mask-${key}`;
    return el;
  };
  return section('mask', 'Niqob', [
    field('Shakl', select(MASKS, mask?.type ?? '', (v) => {
      if (!v) delete owner.mask;
      else {
        const base: Mask = { type: v, x: 0, y: 0, size: 0.8, rotation: 0, feather: 0.02, invert: false };
        owner.mask = { ...base, ...owner.mask, type: v };
      }
      store.commit();
    }, { id: 'maskType' })),
    ...(mask ? [
      mask.type === 'linear' ? null : num('O‘lcham', 'size', 0.05, 1.8, 0.01, 0.8),
      num('Chapga — o‘ngga', 'x', -0.6, 0.6, 0.01, 0),
      num('Yuqoriga — pastga', 'y', -0.6, 0.6, 0.01, 0),
      num('Burish', 'rotation', -180, 180, 1, 0),
      num('Chet yumshoqligi', 'feather', 0, 0.5, 0.01, 0.02),
      checkbox('Teskari (ichi ochiq)', mask.invert, (v) => { mask.invert = v; store.commit(); }),
    ] : []),
  ]);
}

export function chromaSection(ctx: Ctx, owner: Owner): HTMLElement {
  const { store } = ctx;
  const { chroma } = owner;
  const num = (name: string, key: keyof Omit<Chroma, 'color'>, reset: number) => {
    const el = slider(name, chroma![key], {
      min: 0, max: 1, step: 0.01, reset, format: percent,
      input: (v) => { chroma![key] = v; store.preview(); },
      change: () => store.commit(),
    });
    el.querySelector('input')!.id = `chroma-${key}`;
    return el;
  };
  const color = h('input', { type: 'color', value: chroma?.color ?? '#00ff00', id: 'chromaColor' });
  color.addEventListener('input', () => { chroma!.color = color.value; store.preview(); });
  color.addEventListener('change', () => store.commit());
  return section('chroma', 'Chroma key (yashil ekran)', [
    checkbox('Rang bo‘yicha shaffof qilish', !!chroma, (v) => {
      if (v) owner.chroma = { color: '#00ff00', similarity: 0.45, smooth: 0.3, spill: 0.6 };
      else delete owner.chroma;
      store.commit();
    }),
    ...(chroma ? [
      h('label', { class: 'check' }, color, 'Olib tashlanadigan rang'),
      num('O‘xshashlik', 'similarity', 0.45),
      num('Yumshoqlik', 'smooth', 0.3),
      num('Rang qoldig‘ini o‘chirish', 'spill', 0.6),
    ] : []),
  ]);
}

export const BLEND_OPTIONS: readonly (readonly [BlendMode, string])[] = [
  ['normal', 'Oddiy'], ['multiply', 'Ko‘paytirish'], ['screen', 'Ekran'], ['overlay', 'Qoplash'],
  ['darken', 'Qoraytirish'], ['lighten', 'Yoritish'], ['add', 'Qo‘shish'], ['difference', 'Farq'], ['softlight', 'Yumshoq yorug‘lik'],
];

export function blendField(ctx: Ctx, item: Overlay): HTMLElement {
  return field('Aralashtirish rejimi', select(BLEND_OPTIONS, item.blend ?? 'normal', (v) => {
    if (v === 'normal') delete item.blend;
    else item.blend = v;
    ctx.store.commit();
  }, { id: 'blend' }));
}
