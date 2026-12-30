/** Vaqt chizig‘i hisobi va tahrirlash amallari. Toza funksiyalar: brauzersiz sinaladi. */
import { windowKeys } from './keys';
import { anchorRange, anchorTime, localAt, rateAt, sourceLength, windowOf } from './speed';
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
  /** bog‘langan klip tugaydigan vaqt: subtitr keyingi kadrga o‘tib ketmaydi */
  until?: number;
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
      start = host.start + Math.max(0, localAt(host.clip, item.start));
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
    let until: number | undefined;
    if (cue.anchor) {
      const host = byId.get(cue.anchor);
      if (!host) continue;
      const { clip } = host;
      const [from, to] = anchorRange(clip);
      until = host.end;
      words = cue.words
        .filter((w) => {
          const mid = (w.start + w.end) / 2;
          return mid >= from - 1e-6 && mid < to;
        })
        .map((w) => {
          // teskari klipda boshi va oxiri o‘rin almashadi
          const [a, b] = [localAt(clip, w.start), localAt(clip, w.end)].sort((x, y) => x - y);
          return { text: w.text, start: Math.max(host.start, host.start + a), end: Math.min(host.end, host.start + b) };
        })
        .sort((a, b) => a.start - b.start);
    }
    if (words.length) out.push({ cue, words, start: words[0].start, end: words.at(-1)!.end, ...(until !== undefined ? { until } : {}) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Vaqt chizig‘idagi t ga mos klip va vaqtni shu klipning manba vaqtiga o‘girish (subtitr va ovozni bog‘lash uchun). */
export function anchorAt(placed: Placed[], t: number): { anchor: string | null; at: (time: number) => number } {
  const host = [...placed].reverse().find((p) => t >= p.start - 1e-6 && t < p.end);
  return host
    ? { anchor: host.clip.id, at: (time) => anchorTime(host.clip, time - host.start) }
    : { anchor: null, at: (time) => time };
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
    ...structuredClone(clip),
    ...windowOf(clip, a, b),
    keys: windowKeys(clip.keys, a, b),
    fadeIn: i === 0 ? clip.fadeIn : undefined,
    fadeOut: i === parts.length - 1 ? clip.fadeOut : undefined,
    id: i === 0 ? clip.id : uid(),
    transition: i === 0 ? { ...clip.transition } : { type: 'none', duration: clip.transition.duration },
  }));

  /** mahalliy vaqt qaysi bo‘lakka tushadi; o‘chirilgan joy keyingi bo‘lakka suriladi */
  const pieceFor = (local: number) => {
    const i = parts.findIndex(([, b]) => local < b - 1e-6);
    return i < 0 ? pieces.length - 1 : i;
  };
  /** bog‘langan vaqtni yangi bo‘lak o‘lchoviga o‘tkazadi */
  const moved = (i: number, local: number) => anchorTime(pieces[i], local - parts[i][0]);

  for (const item of project.audio) {
    if (item.anchor !== clipId) continue;
    const local = localAt(clip, item.start);
    const i = pieceFor(local);
    item.anchor = pieces[i].id;
    item.start = moved(i, Math.max(parts[i][0], local));
  }

  const cues: Cue[] = [];
  for (const cue of project.cues) {
    if (cue.anchor !== clipId) {
      cues.push(cue);
      continue;
    }
    const groups = new Map<number, Word[]>();
    for (const w of cue.words) {
      const mid = localAt(clip, (w.start + w.end) / 2);
      const i = parts.findIndex(([a, b]) => mid >= a - 1e-6 && mid < b);
      if (i < 0) continue;
      const list = groups.get(i) ?? [];
      const [from, to] = [moved(i, localAt(clip, w.start)), moved(i, localAt(clip, w.end))].sort((x, y) => x - y);
      list.push({ text: w.text, start: from, end: to });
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
    start: host ? host.at(t) : t,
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
    item.start = host.at(start);
    item.volume = 1;
    item.fadeIn = 0;
    item.fadeOut = 0;
  } else {
    item.anchor = null;
    item.start = start;
    item.volume = role === 'music' ? 0.6 : 0.8;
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
  // rasm va muzlatilgan kadr manbaga bog‘liq emas
  const endless = asset.kind === 'image' || !!source.freeze;
  const reverse = !!source.speed?.reverse;
  /** klipdan keyin va oldin manbada qolgan qism */
  const after = Math.max(0, asset.duration - source.in - sourceLength(source));
  let a = 0;
  let b = source.duration;
  if (edge === 'start') {
    const spare = reverse ? after : source.in;
    const min = endless ? -3600 : -spare / rateAt(source, 0);
    a = Math.max(min, Math.min(source.duration - MIN_CLIP, delta));
  } else {
    // takrorlanayotgan (manbadan uzun) klip o‘z uzunligidan oshirilmaydi
    const spare = reverse ? source.in : after;
    const max = endless ? 3600 : spare / rateAt(source, source.duration);
    b = source.duration + Math.max(MIN_CLIP - source.duration, Math.min(max, delta));
  }
  Object.assign(clip, windowOf(source, a, b));
  if (asset.kind === 'image') clip.in = source.in;
  clip.keys = windowKeys(source.keys, a, b);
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
  for (const c of project.clips) {
    if (c.color.lut === assetId) c.color.lut = null;
    if (c.cutbg?.asset === assetId) c.cutbg = { ...c.cutbg, mode: 'blur', asset: undefined };
  }
}
