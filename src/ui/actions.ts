/** Tugma va klavishlardan chaqiriladigan umumiy amallar. */
import {
  copyItem, duplicateItem, isLocked, mergeItem, pasteItem, removeItem, spanOf, splitItem, trimTo, type Clipboard,
} from '../core/ops';
import { setTrackFlag } from '../core/layers';
import { place, toFrame } from '../core/timeline';
import { addOverlayItem } from '../features/edit';
import type { Ctx, Selection } from './context';

const LOCKED = 'Qatlam qulflangan — avval qulfni oching.';

/**
 * Amal qaysi elementga tegadi: tanlangani, u bo‘lmasa (yoki `under` da kursor
 * ostida turmasa) kursordagi asosiy klip. Element yo‘q bo‘lsa null; qulflangan
 * bo‘lsa xabar chiqib, undefined — chaqiruvchi boshqa xabar chiqarmaydi.
 */
function target(ctx: Ctx, under = false): Selection | null | undefined {
  const { store, player, selection } = ctx;
  const t = toFrame(player.time);
  let ref = selection;
  const span = ref && spanOf(store.project, ref);
  if (ref?.kind === 'clip' && under && span && !(t > span.start && t < span.end)) ref = null;
  if (!ref) {
    const host = place(store.project.clips).findLast((p) => t > p.start && t < p.end);
    ref = host ? { kind: 'clip', id: host.clip.id } : null;
  }
  if (ref && isLocked(store.project, ref)) {
    ctx.toast(LOCKED, true);
    return undefined;
  }
  return ref;
}

export function splitSelected(ctx: Ctx) {
  const { store, player } = ctx;
  const ref = target(ctx, true);
  if (ref === undefined) return;
  const made = ref && splitItem(store.project, ref, toFrame(player.time));
  if (!made) return ctx.toast('Bo‘lish uchun kursorni element o‘rtasiga qo‘ying.', true);
  store.commit();
  ctx.select(made);
}

/** Tanlangan elementning kursordan oldingi (`start`) yoki keyingi (`end`) qismini kesadi. */
export function trimSelected(ctx: Ctx, side: 'start' | 'end') {
  const { store, player } = ctx;
  const ref = target(ctx, true);
  if (ref === undefined) return;
  const t = toFrame(player.time);
  const from = ref && spanOf(store.project, ref)?.start;
  if (!ref || !trimTo(store.project, ref, t, side)) return ctx.toast('Kesish uchun kursorni element o‘rtasiga qo‘ying.', true);
  store.commit();
  // asosiy klip boshidan kesilsa, qolgani o‘z joyiga siljiydi: kursor ham boshiga o‘tadi
  if (ref.kind === 'clip' && side === 'start' && from !== undefined && from !== null) player.seek(from);
}

export function mergeSelected(ctx: Ctx) {
  const ref = target(ctx);
  if (ref === undefined) return;
  const made = ref && mergeItem(ctx.store.project, ref);
  if (!made) return ctx.toast('Birlashtirish uchun yonma-yon turgan, bitta fayldan bo‘lingan bo‘lakni tanlang.', true);
  ctx.store.commit();
  ctx.select(made);
}

export function duplicateSelected(ctx: Ctx) {
  const ref = target(ctx);
  if (ref === undefined) return;
  const made = ref && duplicateItem(ctx.store.project, ref);
  if (!made) return ctx.toast('Nusxalash uchun elementni tanlang.', true);
  ctx.store.commit();
  ctx.select(made);
}

let clipboard: Clipboard | null = null;

export function copySelected(ctx: Ctx) {
  if (!ctx.selection) return false;
  clipboard = copyItem(ctx.store.project, ctx.selection);
  if (clipboard) ctx.toast('Nusxa olindi. Ctrl+V — kursorga qo‘yish.');
  return !!clipboard;
}

export function paste(ctx: Ctx) {
  if (!clipboard) return false;
  const track = clipboard.kind === 'clip' ? 'main' : clipboard.kind === 'title' ? 'title' : clipboard.kind === 'cue' ? 'cue'
    : clipboard.kind === 'audio' ? (clipboard.item.role === 'voice' ? 'voice' : 'music') : null;
  if (track && ctx.store.project.tracks[track]?.locked) {
    ctx.toast(LOCKED, true);
    return true;
  }
  const made = pasteItem(ctx.store.project, clipboard, toFrame(ctx.player.time));
  if (!made) {
    ctx.toast('Nusxadagi fayl bu loyihada yo‘q.', true);
    return true;
  }
  ctx.store.commit();
  ctx.select(made);
  return true;
}

export function deleteSelected(ctx: Ctx) {
  const s = ctx.selection;
  if (!s) return;
  if (isLocked(ctx.store.project, s)) return ctx.toast(LOCKED, true);
  ctx.select(null);
  ctx.store.update((p) => removeItem(p, s));
}

/** Faylni yoki tayyor stikerni ustki qatlamga, kursor joyiga qo‘yadi. */
export function addToLayer(ctx: Ctx, source: { assetId: string } | { sticker: string }) {
  let made: Selection | null = null;
  ctx.store.update((p) => (made = addOverlayItem(p, source, toFrame(ctx.player.time))));
  if (made) ctx.select(made);
}

export function toggleTrack(ctx: Ctx, track: string, flag: 'hidden' | 'locked') {
  const { project } = ctx.store;
  const flags = project.layers.find((l) => l.id === track) ?? project.tracks[track as keyof typeof project.tracks];
  ctx.store.update((p) => setTrackFlag(p, track, flag, !flags?.[flag]));
  if (ctx.selection && isLocked(ctx.store.project, ctx.selection)) ctx.select(null);
}
