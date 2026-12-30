/** Ustki qatlamlar va yo‘lak bayroqlari. Toza funksiyalar. */
import {
  uid, type FixedTrack, type LayerTrack, type Overlay, type Project, type TrackFlags,
} from './types';

/** bir qatlamdagi elementlar ustma-ust tushmaydi (chetlari tegishi mumkin) */
const collides = (a: { start: number; duration: number }, b: { start: number; duration: number }) =>
  a.start < b.start + b.duration - 1e-4 && b.start < a.start + a.duration - 1e-4;

export const trackFlags = (project: Project, track: FixedTrack): TrackFlags => project.tracks[track] ?? {};

export function setTrackFlag(project: Project, track: FixedTrack | string, flag: keyof TrackFlags, value: boolean): void {
  const layer = project.layers.find((l) => l.id === track);
  if (layer) layer[flag] = value;
  else {
    const key = track as FixedTrack;
    project.tracks[key] = { ...project.tracks[key], [flag]: value };
  }
}

export const layerOf = (project: Project, overlay: Overlay): LayerTrack | undefined =>
  project.layers.find((l) => l.id === overlay.layerId);

/** t vaqtida ko‘rinadigan ustki elementlar, pastdan yuqoriga. */
export function overlaysAt(project: Project, t: number): Overlay[] {
  return project.layers
    .filter((l) => !l.hidden)
    .flatMap((l) => project.overlays.filter((o) => o.layerId === l.id && t >= o.start - 1e-6 && t < o.start + o.duration - 1e-6));
}

/** yashirilmagan qatlamlardagi elementlar (ovoz va eksport uchun) */
export function visibleOverlays(project: Project): Overlay[] {
  const hidden = new Set(project.layers.filter((l) => l.hidden).map((l) => l.id));
  return project.overlays.filter((o) => !hidden.has(o.layerId));
}

/**
 * `from` dan yuqorida shu vaqt bo‘sh bo‘lgan birinchi qatlam; bunday qatlam bo‘lmasa
 * yangisi eng ustiga qo‘shiladi.
 */
export function freeLayer(project: Project, item: { start: number; duration: number; id?: string }, from = 0): string {
  for (const layer of project.layers.slice(Math.max(0, from))) {
    if (layer.locked || layer.hidden) continue;
    const busy = project.overlays.some((o) => o.layerId === layer.id && o.id !== item.id && collides(o, item));
    if (!busy) return layer.id;
  }
  const layer = { id: uid() };
  project.layers.push(layer);
  return layer.id;
}

export function addOverlay(project: Project, item: Omit<Overlay, 'id' | 'layerId'>): Overlay {
  const overlay: Overlay = { ...item, id: uid(), layerId: freeLayer(project, item) };
  project.overlays.push(overlay);
  return overlay;
}

/** Bo‘sh qolgan qatlamlar olib tashlanadi. */
export function pruneLayers(project: Project): void {
  const used = new Set(project.overlays.map((o) => o.layerId));
  project.layers = project.layers.filter((l) => used.has(l.id));
}

export function removeOverlay(project: Project, id: string): void {
  project.overlays = project.overlays.filter((o) => o.id !== id);
  pruneLayers(project);
}

/**
 * Elementni boshqa vaqt va qatlamga ko‘chiradi. `level` — qatlam tartib raqami
 * (pastdan 0; qatlamlar sonidan katta — yangi qatlam). Joy band bo‘lsa, yuqoriroqdagi
 * bo‘sh qatlamga tushadi.
 */
export function moveOverlay(project: Project, id: string, start: number, level: number): void {
  const overlay = project.overlays.find((o) => o.id === id);
  if (!overlay) return;
  overlay.start = Math.max(0, start);
  if (level >= project.layers.length) {
    const layer = { id: uid() };
    project.layers.push(layer);
    overlay.layerId = layer.id;
  } else overlay.layerId = freeLayer(project, overlay, Math.max(0, level));
}

/** Qatlamni bir pog‘ona yuqoriga (+1) yoki pastga (−1) suradi. */
export function shiftLayer(project: Project, layerId: string, delta: 1 | -1): void {
  const at = project.layers.findIndex((l) => l.id === layerId);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= project.layers.length) return;
  [project.layers[at], project.layers[to]] = [project.layers[to], project.layers[at]];
}
