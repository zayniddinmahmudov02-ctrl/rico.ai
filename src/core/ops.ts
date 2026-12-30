/**
 * Har qanday element ustidagi tahrirlash amallari: bo‘lish, kursorgacha kesish,
 * birlashtirish, nusxalash, qo‘yish, o‘chirish. Toza funksiyalar.
 */
import { animated, valuesAt, windowKeys } from './keys';
import { freeLayer, layerOf, pruneLayers, removeOverlay, trackFlags } from './layers';
import { anchorTime, curveAt, isPlain, sourceAt, sourceLength } from './speed';
import {
  anchorAt, cutClip, duration, MIN_CLIP, place, placeAudio, placeCues, removeClip, splitAt, splitAudio,
} from './timeline';
import {
  uid, type AudioClip, type Clip, type Cue, type Effect, type Overlay, type Project, type SpeedPoint, type Title,
} from './types';

export interface ItemRef {
  kind: 'clip' | 'audio' | 'cue' | 'title' | 'overlay' | 'effect';
  id: string;
}

/** bir-biriga ulanayotgan bo‘laklar orasidagi ruxsat etilgan farq: yarim kadrdan sal ko‘p */
const TOUCH = 0.02;

/** Element turgan yo‘lak qulflanganmi. */
export function isLocked(project: Project, ref: ItemRef): boolean {
  if (ref.kind === 'clip') return !!trackFlags(project, 'main').locked;
  if (ref.kind === 'title') return !!trackFlags(project, 'title').locked;
  if (ref.kind === 'cue') return !!trackFlags(project, 'cue').locked;
  if (ref.kind === 'effect') return !!trackFlags(project, 'effect').locked;
  if (ref.kind === 'audio') {
    const role = project.audio.find((a) => a.id === ref.id)?.role ?? 'music';
    return !!trackFlags(project, role).locked;
  }
  const overlay = project.overlays.find((o) => o.id === ref.id);
  return !!(overlay && layerOf(project, overlay)?.locked);
}

export function exists(project: Project, ref: ItemRef): boolean {
  return listOf(project, ref.kind).some((x) => x.id === ref.id);
}

/** shu turdagi elementlar ro‘yxati */
export function listOf(project: Project, kind: ItemRef['kind']): { id: string }[] {
  return {
    clip: project.clips, audio: project.audio, cue: project.cues,
    title: project.titles, overlay: project.overlays, effect: project.effects ?? [],
  }[kind];
}

/** vaqt chizig‘i vaqtida turadigan element: yozuv, ustki element yoki effekt */
const timed = (project: Project, ref: ItemRef) =>
  listOf(project, ref.kind).find((x) => x.id === ref.id) as Title | Overlay | Effect | undefined;

/** Elementning vaqt chizig‘idagi o‘rni. */
export function spanOf(project: Project, ref: ItemRef): { start: number; end: number } | null {
  if (ref.kind === 'clip') return place(project.clips).find((p) => p.clip.id === ref.id) ?? null;
  if (ref.kind === 'audio') return placeAudio(project).find((a) => a.item.id === ref.id) ?? null;
  if (ref.kind === 'cue') return placeCues(project).find((c) => c.cue.id === ref.id) ?? null;
  const item = timed(project, ref);
  return item ? { start: item.start, end: item.start + item.duration } : null;
}

/** Magnit uchun: hamma elementlarning chetlari (`skip` — sudralayotgani). */
export function edgesOf(project: Project, skip?: string): number[] {
  const placed = place(project.clips);
  const spans = [
    ...placed.filter((p) => p.clip.id !== skip),
    ...placeAudio(project, placed).filter((a) => a.item.id !== skip),
    ...placeCues(project, placed).filter((c) => c.cue.id !== skip),
    ...[...project.titles, ...project.overlays, ...(project.effects ?? [])].filter((x) => x.id !== skip)
      .map((x) => ({ start: x.start, end: x.start + x.duration })),
  ];
  return [...new Set([0, ...spans.flatMap((s) => [s.start, s.end]), ...(project.markers ?? [])])];
}

const audioSpan = (project: Project, item: AudioClip) => {
  const asset = project.assets.find((a) => a.id === item.assetId);
  return Math.max(MIN_CLIP, (asset?.duration ?? item.in + item.duration) - item.in);
};

const isVideo = (project: Project, assetId: string | null) => project.assets.find((a) => a.id === assetId)?.kind === 'video';

/** t nuqtasida bo‘ladi; yangi (o‘ng) bo‘lakni qaytaradi. */
export function splitItem(project: Project, ref: ItemRef, t: number): ItemRef | null {
  const made = (id: string | null): ItemRef | null => (id ? { kind: ref.kind, id } : null);
  if (ref.kind === 'clip') {
    const p = place(project.clips).find((x) => x.clip.id === ref.id);
    return p && t > p.start && t < p.end ? made(splitAt(project, t, ref.id)) : null;
  }
  if (ref.kind === 'audio') return made(splitAudio(project, ref.id, t));

  const span = spanOf(project, ref);
  if (!span || t - span.start < MIN_CLIP || span.end - t < MIN_CLIP) return null;
  if (ref.kind === 'title' || ref.kind === 'effect') {
    const item = timed(project, ref) as Title | Effect;
    const rest = { ...item, id: uid(), start: t, duration: span.end - t };
    item.duration = t - span.start;
    (listOf(project, ref.kind) as (Title | Effect)[]).push(rest);
    return made(rest.id);
  }
  if (ref.kind === 'overlay') {
    const item = project.overlays.find((x) => x.id === ref.id)!;
    const local = t - item.start;
    const rest: Overlay = {
      ...structuredClone(item), id: uid(), start: t, duration: item.duration - local,
      in: isVideo(project, item.assetId) ? item.in + local : item.in,
      keys: windowKeys(item.keys, local, item.duration),
    };
    item.keys = windowKeys(item.keys, 0, local);
    item.duration = local;
    delete item.fadeOut;
    delete rest.fadeIn;
    project.overlays.push(rest);
    return made(rest.id);
  }
  // subtitr: so‘zlar o‘rtasiga qarab ikkiga ajraladi
  const cue = project.cues.find((c) => c.id === ref.id)!;
  const placed = placeCues(project).find((c) => c.cue.id === ref.id)!;
  const shift = cue.words[0].start - placed.words[0].start;
  const left = cue.words.filter((w) => (w.start + w.end) / 2 - shift < t);
  const right = cue.words.slice(left.length);
  if (!left.length || !right.length) return null;
  const rest: Cue = { id: uid(), anchor: cue.anchor, words: right };
  cue.words = left;
  project.cues.splice(project.cues.indexOf(cue) + 1, 0, rest);
  return made(rest.id);
}

/** Elementning kursordan oldingi (`start`) yoki keyingi (`end`) qismini kesib tashlaydi. */
export function trimTo(project: Project, ref: ItemRef, t: number, side: 'start' | 'end'): boolean {
  const span = spanOf(project, ref);
  if (!span || t - span.start < MIN_CLIP || span.end - t < MIN_CLIP) return false;
  const cut = t - span.start;
  const length = span.end - span.start;
  if (ref.kind === 'clip') {
    cutClip(project, ref.id, [side === 'start' ? [cut, length] : [0, cut]]);
    return true;
  }
  if (ref.kind === 'cue') {
    const cue = project.cues.find((c) => c.id === ref.id)!;
    const shift = cue.words[0].start - placeCues(project).find((c) => c.cue.id === ref.id)!.words[0].start;
    const keep = cue.words.filter((w) => ((w.start + w.end) / 2 - shift < t) === (side === 'end'));
    if (!keep.length || keep.length === cue.words.length) return false;
    cue.words = keep;
    return true;
  }
  if (ref.kind === 'audio') {
    const item = project.audio.find((a) => a.id === ref.id)!;
    if (side === 'end') {
      item.duration = cut;
      item.loop = false;
      return true;
    }
    const repeat = audioSpan(project, item);
    item.in += item.loop ? cut % repeat : cut;
    item.duration = Math.max(MIN_CLIP, length - cut);
    item.fadeIn = 0;
    if (item.anchor) {
      const host = anchorAt(place(project.clips), t);
      item.anchor = host.anchor;
      item.start = host.at(t);
    } else item.start = t;
    return true;
  }
  const item = timed(project, ref)!;
  if (ref.kind === 'overlay') {
    const o = item as Overlay;
    o.keys = windowKeys(o.keys, side === 'end' ? 0 : cut, side === 'end' ? cut : length);
  }
  if (side === 'end') item.duration = cut;
  else {
    item.start = t;
    item.duration = length - cut;
    if ('in' in item && isVideo(project, (item as Overlay).assetId)) (item as Overlay).in += cut;
  }
  return true;
}

/**
 * Tanlangan bo‘lakni keyingisi bilan birlashtiradi (bo‘lishning teskarisi): bitta
 * fayl, yonma-yon va manbada uzluksiz bo‘lishi kerak. Keyingisi bo‘lmasa — oldingisi bilan.
 */
export function mergeItem(project: Project, ref: ItemRef): ItemRef | null {
  if (ref.kind === 'clip') {
    const at = project.clips.findIndex((c) => c.id === ref.id);
    if (at < 0) return null;
    for (const first of [at, at - 1]) {
      const [a, b] = [project.clips[first], project.clips[first + 1]];
      if (a && b && joinClips(project, a, b)) return { kind: 'clip', id: a.id };
    }
    return null;
  }
  if (ref.kind === 'audio') {
    const placed = placeAudio(project);
    const own = placed.find((a) => a.item.id === ref.id);
    if (!own) return null;
    const same = placed.filter((a) => a.item.assetId === own.item.assetId && a.item.role === own.item.role && a !== own);
    const next = same.find((a) => Math.abs(a.start - own.end) < TOUCH);
    const prev = same.find((a) => Math.abs(a.end - own.start) < TOUCH);
    for (const [x, y] of [[own, next], [prev, own]]) {
      if (!x || !y || x.item.loop || y.item.loop || Math.abs(x.item.in + x.item.duration - y.item.in) > TOUCH) continue;
      x.item.duration += y.item.duration;
      x.item.fadeOut = y.item.fadeOut;
      project.audio = project.audio.filter((a) => a !== y.item);
      return { kind: 'audio', id: x.item.id };
    }
    return null;
  }
  if (ref.kind === 'overlay') {
    const own = project.overlays.find((o) => o.id === ref.id);
    if (!own) return null;
    const video = isVideo(project, own.assetId);
    const same = project.overlays.filter((o) => o !== own && o.layerId === own.layerId && o.assetId === own.assetId && o.sticker === own.sticker);
    const next = same.find((o) => Math.abs(o.start - (own.start + own.duration)) < TOUCH);
    const prev = same.find((o) => Math.abs(o.start + o.duration - own.start) < TOUCH);
    for (const [x, y] of [[own, next], [prev, own]]) {
      if (!x || !y || (video && Math.abs(x.in + x.duration - y.in) > TOUCH)) continue;
      if (x.keys || y.keys) x.keys = [...(x.keys ?? []), ...(y.keys ?? []).map((k) => ({ ...k, at: k.at + y.start - x.start }))];
      x.duration = y.start + y.duration - x.start;
      project.overlays = project.overlays.filter((o) => o !== y);
      return { kind: 'overlay', id: x.id };
    }
  }
  return null;
}

/** ikki bo‘lakning tezlik egri chizig‘i bitta klip uzunligiga yoyiladi */
function joinSpeed(a: Clip, b: Clip): Clip['speed'] | null {
  const rate = (c: Clip) => c.speed?.rate ?? 1;
  if (!!a.speed?.reverse !== !!b.speed?.reverse || !!a.freeze !== !!b.freeze) return null;
  if (!a.speed?.curve && !b.speed?.curve) return Math.abs(rate(a) - rate(b)) < 1e-6 ? a.speed : null;
  const points = (c: Clip): SpeedPoint[] => c.speed?.curve ?? [{ p: 0, v: rate(c) }, { p: 1, v: rate(c) }];
  const split = a.duration / (a.duration + b.duration);
  const curve = [
    ...points(a).map((x) => ({ p: x.p * split, v: x.v })),
    ...points(b).map((x) => ({ p: split + x.p * (1 - split), v: x.v })),
  ];
  // ulanish nuqtasi ikkala tomonda ham bir xil bo‘lishi kerak
  if (Math.abs(curveAt(points(a), 1) - curveAt(points(b), 0)) > 0.02) return null;
  return { rate: rate(a), reverse: a.speed?.reverse, curve };
}

function joinClips(project: Project, a: Clip, b: Clip): boolean {
  if (a.assetId !== b.assetId || b.transition.type !== 'none') return false;
  const speed = joinSpeed(a, b);
  if (speed === null) return false;
  const video = isVideo(project, a.assetId);
  // manbada uzluksiz bo‘lishi kerak (teskari klipda keyingisi manbada oldinroq turadi);
  // rasmning «manba vaqti» yo‘q: u istalgan joydan ulanadi
  const gap = a.speed?.reverse ? b.in + sourceLength(b) - a.in : a.freeze ? a.in - b.in : a.in + sourceLength(a) - b.in;
  if (video && Math.abs(gap) > TOUCH) return false;
  const joined: Clip = { ...a, in: a.speed?.reverse ? b.in : a.in, duration: a.duration + b.duration, speed, fadeOut: b.fadeOut };
  if (a.keys || b.keys) joined.keys = [...(a.keys ?? []), ...(b.keys ?? []).map((k) => ({ ...k, at: k.at + a.duration }))];
  /** b dagi bog‘langan vaqt → birlashgan klipdagi vaqt */
  const shift = (time: number) => (video ? time : anchorTime(joined, a.duration + time - b.in));
  for (const item of project.audio) {
    if (item.anchor !== b.id) continue;
    item.anchor = a.id;
    item.start = shift(item.start);
  }
  for (const cue of project.cues) {
    if (cue.anchor !== b.id) continue;
    cue.anchor = a.id;
    cue.words = cue.words.map((w) => ({ text: w.text, start: shift(w.start), end: shift(w.end) }));
  }
  if (a.mood || b.mood) joined.mood = [...(a.mood ?? []), ...(b.mood ?? []).map((m) => ({ ...m, at: shift(m.at) }))];
  Object.assign(a, joined);
  project.clips = project.clips.filter((c) => c !== b);
  return true;
}

export type Clipboard =
  | { kind: 'clip'; clip: Clip; audio: AudioClip[]; cues: Cue[] }
  | { kind: 'audio'; item: AudioClip; length: number }
  | { kind: 'cue'; words: Cue['words'] }
  | { kind: 'title'; item: Title }
  | { kind: 'effect'; item: Effect }
  | { kind: 'overlay'; item: Overlay };

export function copyItem(project: Project, ref: ItemRef): Clipboard | null {
  if (ref.kind === 'clip') {
    const clip = project.clips.find((c) => c.id === ref.id);
    if (!clip) return null;
    return structuredClone({
      kind: 'clip', clip,
      audio: project.audio.filter((a) => a.anchor === clip.id),
      cues: project.cues.filter((c) => c.anchor === clip.id),
    });
  }
  if (ref.kind === 'audio') {
    const found = placeAudio(project).find((a) => a.item.id === ref.id);
    return found ? { kind: 'audio', item: structuredClone(found.item), length: found.end - found.start } : null;
  }
  if (ref.kind === 'cue') {
    const found = placeCues(project).find((c) => c.cue.id === ref.id);
    return found ? { kind: 'cue', words: structuredClone(found.words) } : null;
  }
  if (ref.kind === 'title') {
    const item = project.titles.find((t) => t.id === ref.id);
    return item ? { kind: 'title', item: { ...item } } : null;
  }
  if (ref.kind === 'effect') {
    const item = project.effects?.find((x) => x.id === ref.id);
    return item ? { kind: 'effect', item: { ...item } } : null;
  }
  const item = project.overlays.find((o) => o.id === ref.id);
  return item ? { kind: 'overlay', item: structuredClone(item) } : null;
}

/** klip va unga bog‘langan ovoz, subtitrni `index` o‘rniga qo‘yadi */
function insertClip(project: Project, board: Extract<Clipboard, { kind: 'clip' }>, index: number): ItemRef {
  const id = uid();
  const clip: Clip = { ...structuredClone(board.clip), id };
  clip.transition = { ...clip.transition, type: 'none' };
  project.clips.splice(index, 0, clip);
  project.audio.push(...board.audio.map((a) => ({ ...a, id: uid(), anchor: id })));
  project.cues.push(...board.cues.map((c) => ({ id: uid(), anchor: id, words: c.words.map((w) => ({ ...w })) })));
  return { kind: 'clip', id };
}

/** Nusxani t vaqtiga qo‘yadi. Fayli bu loyihada bo‘lmasa null. */
export function pasteItem(project: Project, board: Clipboard, t: number): ItemRef | null {
  const has = (id: string | null) => !id || project.assets.some((a) => a.id === id);
  if (board.kind === 'clip') {
    if (!has(board.clip.assetId) || board.audio.some((a) => !has(a.assetId))) return null;
    // kursor ostidagi klipdan keyin; kursor uning birinchi yarmida bo‘lsa — oldiga
    const index = place(project.clips).filter((p) => (p.start + p.end) / 2 <= t).length;
    const ref = insertClip(project, board, index);
    project.clips[0].transition.type = 'none';
    return ref;
  }
  if (board.kind === 'audio') {
    if (!has(board.item.assetId)) return null;
    const host = board.item.role === 'voice' ? anchorAt(place(project.clips), t) : null;
    const item: AudioClip = {
      ...structuredClone(board.item), id: uid(), anchor: host?.anchor ?? null, start: host ? host.at(t) : t, loop: false,
      duration: Math.min(board.length, audioSpan(project, board.item)),
    };
    project.audio.push(item);
    return { kind: 'audio', id: item.id };
  }
  if (board.kind === 'cue') {
    const delta = t - board.words[0].start;
    const host = anchorAt(place(project.clips), t);
    const cue: Cue = {
      id: uid(), anchor: host.anchor,
      words: board.words.map((w) => ({ text: w.text, start: host.at(w.start + delta), end: host.at(w.end + delta) })),
    };
    project.cues.push(cue);
    return { kind: 'cue', id: cue.id };
  }
  if (board.kind === 'title') {
    const item = { ...board.item, id: uid(), start: t };
    project.titles.push(item);
    return { kind: 'title', id: item.id };
  }
  if (board.kind === 'effect') {
    const item = { ...board.item, id: uid(), start: t };
    (project.effects ??= []).push(item);
    return { kind: 'effect', id: item.id };
  }
  if (!has(board.item.assetId)) return null;
  const item: Overlay = { ...structuredClone(board.item), id: uid(), start: t };
  const at = project.layers.findIndex((l) => l.id === board.item.layerId);
  item.layerId = freeLayer(project, item, at);
  project.overlays.push(item);
  return { kind: 'overlay', id: item.id };
}

/** Nusxasini o‘zidan keyin (asosiy bo‘lmagan yo‘laklarda — ketidan) qo‘yadi. */
export function duplicateItem(project: Project, ref: ItemRef): ItemRef | null {
  const board = copyItem(project, ref);
  const span = spanOf(project, ref);
  if (!board || !span) return null;
  if (board.kind === 'clip') {
    return insertClip(project, board, project.clips.findIndex((c) => c.id === ref.id) + 1);
  }
  if (board.kind === 'title') {
    // video oxiridan keyin yozuv ko‘rinmaydi: o‘sha vaqtda, pastroqda turadi
    const fits = span.end < duration(project) - 0.2;
    const item = {
      ...board.item, id: uid(), start: fits ? span.end : board.item.start,
      y: fits ? board.item.y : Math.min(0.95, board.item.y + 0.12),
    };
    project.titles.push(item);
    return { kind: 'title', id: item.id };
  }
  return pasteItem(project, board, span.end);
}

export function removeItem(project: Project, ref: ItemRef): void {
  if (ref.kind === 'clip') removeClip(project, ref.id);
  else if (ref.kind === 'audio') project.audio = project.audio.filter((a) => a.id !== ref.id);
  else if (ref.kind === 'title') project.titles = project.titles.filter((t) => t.id !== ref.id);
  else if (ref.kind === 'effect') project.effects = project.effects?.filter((x) => x.id !== ref.id);
  else if (ref.kind === 'cue') project.cues = project.cues.filter((c) => c.id !== ref.id);
  else removeOverlay(project, ref.id);
  pruneLayers(project);
}

/** muzlatilgan kadrning dastlabki davomiyligi, soniya */
export const FREEZE_SECONDS = 2;

/**
 * t dagi kadrni to‘xtatib turadigan klip qo‘shadi: klip shu joydan bo‘linadi va
 * orasiga o‘sha kadr qo‘yiladi (boshida yoki oxirida bo‘lsa — oldiga yoki ketiga).
 */
export function freezeFrame(project: Project, clipId: string, t: number): ItemRef | null {
  const host = place(project.clips).find((p) => p.clip.id === clipId);
  if (!host || host.clip.freeze || t < host.start - 1e-6 || t > host.end + 1e-6) return null;
  const local = Math.max(0, Math.min(host.clip.duration - 0.02, t - host.start));
  const source = sourceAt(host.clip, local);
  const look = animated(host.clip, local);
  const frozen: Clip = {
    ...structuredClone(host.clip),
    id: uid(), in: Math.max(0, source), duration: FREEZE_SECONDS, freeze: true, volume: 0, motion: 'none',
    transform: host.clip.transform || host.clip.keys ? { ...look.transform } : undefined,
    opacity: valuesAt(host.clip, local).opacity,
    transition: { type: 'none', duration: 0.5 },
  };
  delete frozen.speed;
  delete frozen.fadeIn;
  delete frozen.fadeOut;
  delete frozen.keys;
  delete frozen.mood;
  const split = splitAt(project, t, clipId);
  const at = project.clips.findIndex((c) => c.id === clipId);
  const index = split || local > host.clip.duration / 2 ? at + 1 : at;
  if (index === 0) frozen.transition.type = 'none';
  project.clips.splice(index, 0, frozen);
  return { kind: 'clip', id: frozen.id };
}

/** Video ovozini alohida yo‘lakka ko‘chiradi: klip ovozsiz qoladi. Tezligi o‘zgargan klipda null. */
export function extractAudio(project: Project, clipId: string): ItemRef | null {
  const clip = project.clips.find((c) => c.id === clipId);
  const asset = project.assets.find((a) => a.id === clip?.assetId);
  if (!clip || !asset?.hasAudio || !clip.volume || !isPlain(clip)) return null;
  const item: AudioClip = {
    id: uid(), assetId: asset.id, role: 'voice', anchor: clip.id, start: clip.in, in: clip.in,
    duration: Math.max(MIN_CLIP, Math.min(clip.duration, asset.duration - clip.in)),
    volume: clip.volume, fadeIn: 0, fadeOut: 0, loop: false, denoise: clip.denoise, voice: clip.voice,
  };
  project.audio.push(item);
  clip.volume = 0;
  return { kind: 'audio', id: item.id };
}
