/** Tugma va klavishlardan chaqiriladigan umumiy amallar. */
import { place, removeClip, splitAt, splitAudio } from '../core/timeline';
import type { Ctx } from './context';

export function splitSelected(ctx: Ctx) {
  const { store, player, selection } = ctx;
  const t = player.time;
  if (selection?.kind === 'audio') {
    const part = splitAudio(store.project, selection.id, t);
    if (!part) return ctx.toast('Bo‘lish uchun kursorni tanlangan ovozning o‘rtasiga qo‘ying.', true);
    store.commit();
    return ctx.select({ kind: 'audio', id: part });
  }
  // tanlangan klip kursor ostida bo‘lsa — uni, aks holda kursordagi klipni
  const placed = place(store.project.clips);
  const chosen = selection?.kind === 'clip' ? placed.find((p) => p.clip.id === selection.id && t > p.start && t < p.end) : undefined;
  const id = splitAt(store.project, t, chosen?.clip.id);
  if (!id) return ctx.toast('Bo‘lish uchun kursorni klip o‘rtasiga qo‘ying.', true);
  store.commit();
  ctx.select({ kind: 'clip', id });
}

export function deleteSelected(ctx: Ctx) {
  const s = ctx.selection;
  if (!s) return;
  ctx.select(null);
  ctx.store.update((p) => {
    if (s.kind === 'clip') removeClip(p, s.id);
    else if (s.kind === 'audio') p.audio = p.audio.filter((a) => a.id !== s.id);
    else if (s.kind === 'title') p.titles = p.titles.filter((t) => t.id !== s.id);
    else p.cues = p.cues.filter((c) => c.id !== s.id);
  });
}
