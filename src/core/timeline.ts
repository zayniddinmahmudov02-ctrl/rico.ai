/** Vaqt chizig‘i hisobi va tahrirlash amallari. Toza funksiyalar: brauzersiz sinaladi. */
import { uid, type Asset, type AudioClip, type Clip, type Cue, type Project, type Word } from './types';

export const MIN_CLIP = 0.1;

export interface Placed {
  clip: Clip;
  index: number;
  start: number;
  end: number;
  /** oldingi klip bilan ustma-ust tushgan (o‘tish) vaqti */
  overlap: number;
}

export function place(clips: Clip[]): Placed[] {
  const out: Placed[] = [];
  let end = 0;
  clips.forEach((clip, index) => {
    const prev = clips[index - 1];
    const overlap = prev && clip.transition.type !== 'none'
      ? Math.max(0, Math.min(clip.transition.duration, prev.duration / 2, clip.duration / 2))
      : 0;
    const start = end - overlap;
    end = start + clip.duration;
    out.push({ clip, index, start, end, overlap });
  });
  return out;
}

/** t vaqtida ko‘rinadigan kliplar: bitta, o‘tish paytida ikkita [ketayotgan, kelayotgan]. */
export function clipsAt(placed: Placed[], t: number): Placed[] {
  const found = placed.filter((p) => t >= p.start - 1e-6 && t < p.end - 1e-6);
  // eng oxirgi kadr: chiziq oxirida oxirgi klip ko‘rinib turadi
  if (!found.length && placed.length && t >= placed.at(-1)!.end - 1e-6) return [placed.at(-1)!];
  return found.slice(-2);
}

export interface PlacedAudio {
  item: AudioClip;
  start: number;
  end: number;
}

export interface PlacedCue {
  cue: Cue;
  start: number;
  end: number;
  words: Word[];
}

/** kadr tezligi: ko‘rish, tahrir va eksport bir xil to‘rda */
export const FPS = 30;

/** vaqtni eng yaqin kadr boshiga keltiradi */
export const toFrame = (t: number) => Math.round(t * FPS) / FPS;

/** ustki qatlamlar tugaydigan vaqt */
export const overlayEnd = (project: Project): number =>
  project.overlays.reduce((end, o) => Math.max(end, o.start + o.duration), 0);

/** Video uzunligi: asosiy yo‘lak, ustki qatlamlar yoki AI ovoz — qaysi uzun bo‘lsa. Musiqa uzaytirmaydi. */
export function duration(project: Project): number {
  const placed = place(project.clips);
  let end = Math.max(placed.at(-1)?.end ?? 0, overlayEnd(project));
  for (const a of placeAudio(project, placed)) if (a.item.role === 'voice') end = Math.max(end, a.end);
  return end;
}

export function placeAudio(project: Project, placed = place(project.clips)): PlacedAudio[] {
  const byId = new Map(placed.map((p) => [p.clip.id, p]));
  const mainEnd = Math.max(placed.at(-1)?.end ?? 0, overlayEnd(project));
  const out: PlacedAudio[] = [];
  for (const item of project.audio) {
    let start = item.start;
    if (item.anchor) {
      const host = byId.get(item.anchor);
      if (!host) continue;
      start = host.start + Math.max(0, item.start - host.clip.in);
    }
    let end = start + item.duration;
    if (item.loop && item.role === 'music') end = Math.max(start, mainEnd);
    if (end > start) out.push({ item, start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}

export function placeCues(project: Project, placed = place(project.clips)): PlacedCue[] {
  const byId = new Map(placed.map((p) => [p.clip.id, p]));
  const out: PlacedCue[] = [];
  for (const cue of project.cues) {
    let words = cue.words;
    if (cue.anchor) {
      const host = byId.get(cue.anchor);
      if (!host) continue;
      const { clip } = host;
      const shift = host.start - clip.in;
      words = cue.words
        .filter((w) => {
          const mid = (w.start + w.end) / 2;
          return mid >= clip.in - 1e-6 && mid < clip.in + clip.duration;
        })
        .map((w) => ({ text: w.text, start: Math.max(host.start, w.start + shift), end: Math.min(host.end, w.end + shift) }));
    }
    if (words.length) out.push({ cue, words, start: words[0].start, end: words.at(-1)!.end });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Vaqt chizig‘idagi t ga mos klip va shu klipning manba vaqti (subtitr va ovozni bog‘lash uchun). */
export function anchorAt(placed: Placed[], t: number): { anchor: string | null; shift: number } {
  const host = [...placed].reverse().find((p) => t >= p.start - 1e-6 && t < p.end);
  return host ? { anchor: host.clip.id, shift: host.clip.in - host.start } : { anchor: null, shift: 0 };
}

/**
 * Klipni bo‘laklarga ajratadi. `keep` — klip boshidan hisoblangan, saqlanadigan
 * oraliqlar; orasidagi qismlar o‘chadi. Bog‘langan ovoz va subtitrlar mos bo‘lakka o‘tadi.
 */
export function cutClip(project: Project, clipId: string, keep: [number, number][]): string[] {
  const at = project.clips.findIndex((c) => c.id === clipId);
  if (at < 0) return [];
  const clip = project.clips[at];
  const parts = keep
    .map(([a, b]) => [Math.max(0, a), Math.min(clip.duration, b)] as const)
    .filter(([a, b]) => b - a >= MIN_CLIP);
  if (!parts.length) {
    removeClip(project, clipId);
    return [];
  }
  const pieces: Clip[] = parts.map(([a, b], i) => ({
    ...clip,
    color: { ...clip.color },
    id: i === 0 ? clip.id : uid(),
    in: clip.in + a,
    duration: b - a,
    transition: i === 0 ? { ...clip.transition } : { type: 'none', duration: clip.transition.duration },
  }));

  /** manba vaqti qaysi bo‘lakka tushadi; o‘chirilgan joy keyingi bo‘lakka suriladi */
  const pieceFor = (sourceTime: number) => {
    const local = sourceTime - clip.in;
    const i = parts.findIndex(([, b]) => local < b - 1e-6);
    return i < 0 ? pieces.length - 1 : i;
  };

  for (const item of project.audio) {
    if (item.anchor !== clipId) continue;
    const piece = pieces[pieceFor(item.start)];
    item.anchor = piece.id;
    item.start = Math.max(piece.in, item.start);
  }

  const cues: Cue[] = [];
  for (const cue of project.cues) {
    if (cue.anchor !== clipId) {
      cues.push(cue);
      continue;
    }
    const groups = new Map<number, Word[]>();
    for (const w of cue.words) {
      const mid = (w.start + w.end) / 2 - clip.in;
      const i = parts.findIndex(([a, b]) => mid >= a - 1e-6 && mid < b);
      if (i < 0) continue;
      const list = groups.get(i) ?? [];
      list.push(w);
      groups.set(i, list);
    }
    let first = true;
    for (const [i, words] of groups) {
      cues.push({ id: first ? cue.id : uid(), anchor: pieces[i].id, words });
      first = false;
    }
  }
  project.cues = cues;
  project.clips.splice(at, 1, ...pieces);
  return pieces.map((p) => p.id);
}

/** t nuqtasida klipni ikkiga bo‘ladi; yangi (o‘ng) klip id sini qaytaradi. */
export function splitAt(project: Project, t: number, clipId?: string): string | null {
  const placed = place(project.clips);
  const host = clipId
    ? placed.find((p) => p.clip.id === clipId)
    : [...placed].reverse().find((p) => t > p.start && t < p.end);
  if (!host) return null;
  const local = t - host.start;
  if (local < MIN_CLIP || host.clip.duration - local < MIN_CLIP) return null;
  return cutClip(project, host.clip.id, [[0, local], [local, host.clip.duration]])[1] ?? null;
}

/** Musiqa yoki nutq klipini t nuqtasida ikkiga bo‘ladi; yangi (o‘ng) bo‘lak id sini qaytaradi. */
export function splitAudio(project: Project, id: string, t: number): string | null {
  const placed = place(project.clips);
  const found = placeAudio(project, placed).find((a) => a.item.id === id);
  if (!found || t - found.start < MIN_CLIP || found.end - t < MIN_CLIP) return null;
  const { item } = found;
  const local = t - found.start;
  const asset = project.assets.find((a) => a.id === item.assetId);
  const span = Math.max(MIN_CLIP, (asset?.duration ?? item.in + item.duration) - item.in);
  const host = item.anchor ? anchorAt(placed, t) : null;
  const rest: AudioClip = {
    ...item,
    id: uid(),
    anchor: host?.anchor ?? null,
    start: host?.anchor ? t + host.shift : t,
    // takrorlanayotgan ovozda manba ichidagi joriy nuqtadan davom etadi
    in: item.in + (item.loop ? local % span : local),
    duration: Math.max(MIN_CLIP, found.end - t),
    fadeIn: 0,
  };
  item.duration = local;
  item.loop = false;
  item.fadeOut = 0;
  project.audio.splice(project.audio.indexOf(item) + 1, 0, rest);
  return rest.id;
}

/**
 * Ovoz klipining turini almashtiradi. Nutq ostidagi asosiy klipga bog‘lanadi va
 * takrorlanmaydi: og‘iz, subtitr va musiqani pasaytirish shunga qarab ishlaydi.
 */
export function setAudioRole(project: Project, id: string, role: AudioClip['role']): void {
  const item = project.audio.find((a) => a.id === id);
  if (!item || item.role === role) return;
  const placed = place(project.clips);
  const start = placeAudio(project, placed).find((a) => a.item.id === id)?.start ?? item.start;
  const asset = project.assets.find((a) => a.id === item.assetId);
  if (asset) item.duration = Math.min(item.duration, asset.duration - item.in);
  item.role = role;
  item.loop = false;
  if (role === 'voice') {
    const host = anchorAt(placed, start);
    item.anchor = host.anchor;
    item.start = start + host.shift;
    item.volume = 1;
    item.fadeIn = 0;
    item.fadeOut = 0;
  } else {
    item.anchor = null;
    item.start = start;
    item.volume = 0.6;
  }
}

export function removeClip(project: Project, clipId: string): void {
  project.clips = project.clips.filter((c) => c.id !== clipId);
  project.audio = project.audio.filter((a) => a.anchor !== clipId);
  project.cues = project.cues.filter((c) => c.anchor !== clipId);
  if (project.clips[0]) project.clips[0].transition.type = 'none';
}

export function moveClip(project: Project, clipId: string, index: number): void {
  const from = project.clips.findIndex((c) => c.id === clipId);
  if (from < 0) return;
  const [clip] = project.clips.splice(from, 1);
  project.clips.splice(Math.max(0, Math.min(project.clips.length, index)), 0, clip);
  project.clips[0].transition.type = 'none';
}

/**
 * Klip chetini surish. `delta` — soniyada, o‘ngga musbat. `source` — dastlabki klip
 * holati: sudrash paytida har safar o‘shandan hisoblanadi.
 */
export function trimClip(clip: Clip, source: Clip, asset: Asset, edge: 'start' | 'end', delta: number): void {
  const endless = asset.kind === 'image';
  if (edge === 'start') {
    const max = source.duration - MIN_CLIP;
    const min = endless ? -3600 : -source.in;
    const d = Math.max(min, Math.min(max, delta));
    clip.in = endless ? source.in : source.in + d;
    clip.duration = source.duration - d;
  } else {
    // takrorlanayotgan (manbadan uzun) klip o‘z uzunligidan oshirilmaydi
    const max = endless ? 3600 : Math.max(source.duration, asset.duration - source.in) - source.duration;
    const d = Math.max(MIN_CLIP - source.duration, Math.min(max, delta));
    clip.duration = source.duration + d;
  }
}

/** Fayl o‘chirilganda unga tayangan hamma narsa olib tashlanadi. */
export function removeAsset(project: Project, assetId: string): void {
  for (const c of project.clips.filter((c) => c.assetId === assetId)) removeClip(project, c.id);
  project.audio = project.audio.filter((a) => a.assetId !== assetId);
  project.assets = project.assets.filter((a) => a.id !== assetId);
  project.overlays = project.overlays.filter((o) => o.assetId !== assetId);
  project.layers = project.layers.filter((l) => project.overlays.some((o) => o.layerId === l.id));
  if (project.logo?.assetId === assetId) project.logo = null;
  if (project.backdrop?.id === `asset:${assetId}`) project.backdrop = null;
  for (const c of project.clips) if (c.color.lut === assetId) c.color.lut = null;
}
