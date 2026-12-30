/** Loyihadan miks rejasi: qaysi ovoz qayerda, qanday balandlikda. */
import { visibleOverlays } from '../core/layers';
import { isPlain, sourceAt } from '../core/speed';
import { duration, place, placeAudio, placeCues } from '../core/timeline';
import type { Clip, Project, VoiceEffect } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import type { Media } from '../media/library';
import { motionFrame, soundHits } from '../motion/plan';
import { SFX_GAIN, SFX_LEAD, sfxWave } from '../motion/sfx';
import { denoise } from './denoise';
import { stretch, voiceEffect } from './dsp';
import type { Master } from './loudness';
import { activeLevel, buildDuck, measureMaster, normalizeGain, type Mix, type MixItem } from './mix';

const SPEECH_DB = -18;
const MUSIC_DB = -20;

const levels = new WeakMap<Pcm, number>();
const level = (pcm: Pcm) => {
  let v = levels.get(pcm);
  if (v === undefined) levels.set(pcm, (v = activeLevel(pcm.left)));
  return v;
};

/** tozalangan, effekt qo‘yilgan yoki tezligi o‘zgargan nusxalar: har manba uchun */
const variants = new WeakMap<Pcm, Map<string, Pcm>>();
/** bitta manbaning shuncha nusxasi xotirada turadi */
const KEEP = 6;

function cached(pcm: Pcm, key: string, make: () => Pcm): Pcm {
  let map = variants.get(pcm);
  if (!map) variants.set(pcm, (map = new Map()));
  let out = map.get(key);
  if (!out) {
    map.set(key, (out = make()));
    for (const old of map.keys()) {
      if (map.size <= KEEP) break;
      map.delete(old);
    }
  }
  return out;
}

interface Treatment {
  denoise?: boolean;
  voice?: VoiceEffect;
}

/** shovqindan tozalangan (tayyor bo‘lsa) va ovoz effekti qo‘yilgan manba */
function treated(raw: Pcm, o: Treatment): Pcm {
  const clean = o.denoise ? (variants.get(raw)?.get('toza') ?? raw) : raw;
  return o.voice ? cached(clean, o.voice, () => voiceEffect(clean, o.voice!)) : clean;
}

/** tezligi o‘zgargan klipning ovozi: klip uzunligida, balandligi saqlangan */
function retimed(pcm: Pcm, clip: Clip): Pcm {
  return cached(pcm, JSON.stringify(['tez', clip.in, clip.duration, clip.speed]), () =>
    stretch(pcm, Math.round(clip.duration * SR), (i) => sourceAt(clip, i / SR) * SR, !!clip.speed?.reverse));
}

/**
 * Loyihadagi barcha ovozlarni dekodlaydi va kerak bo‘lsa shovqinini tozalaydi;
 * o‘qilmaganlari tashlab o‘tiladi.
 */
export async function prepareAudio(project: Project, media: Media): Promise<string[]> {
  const ids = new Set<string>();
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  for (const id of [...project.clips.map((c) => c.assetId), ...project.audio.map((a) => a.assetId), ...project.overlays.map((o) => o.assetId)]) {
    if (id && assets.get(id)?.hasAudio) ids.add(id);
  }
  const noisy = new Set([...project.clips, ...project.audio].filter((x) => x.denoise).map((x) => x.assetId));
  const failed: string[] = [];
  await Promise.all([...ids].map(async (id) => {
    try {
      const pcm = await media.pcm(id);
      if (pcm && noisy.has(id) && !variants.get(pcm)?.has('toza')) {
        const clean = await denoise(pcm);
        cached(pcm, 'toza', () => clean);
      }
    } catch (e) {
      console.warn(e);
      failed.push(assets.get(id)!.name);
    }
  }));
  return failed;
}

/** Faqat tayyor (dekodlangan) ovozlardan reja tuzadi. */
export function buildMix(project: Project, media: Media): Mix {
  const placed = place(project.clips);
  const length = Math.round(duration(project) * SR);
  const items: MixItem[] = [];
  const at = (seconds: number) => Math.round(seconds * SR);
  const gainFor = (pcm: Pcm, target: number) => (project.mix.normalize ? normalizeGain(level(pcm), target) : 1);

  placed.forEach((p, i) => {
    const raw = media.get(p.clip.assetId)?.decoded;
    if (!raw || !p.clip.volume || p.clip.freeze || project.tracks.main?.hidden) return;
    const own = treated(raw, p.clip);
    const plain = isPlain(p.clip);
    const pcm = plain ? own : retimed(own, p.clip);
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(p.start), length: at(p.end - p.start), offset: plain ? at(p.clip.in) : 0,
      gain: p.clip.volume * gainFor(pcm, SPEECH_DB),
      // o‘tishda ovozlar bir-biriga singadi; kesilgan joyda shiqillash bo‘lmasin
      fadeIn: Math.max(at(p.overlap), at(0.008)),
      fadeOut: Math.max(at(placed[i + 1]?.overlap ?? 0), at(0.008)),
      loop: false, music: false,
    });
  });

  for (const a of placeAudio(project, placed)) {
    const raw = media.get(a.item.assetId)?.decoded;
    const { role } = a.item;
    if (!raw || !a.item.volume || project.tracks[role]?.hidden) continue;
    const pcm = treated(raw, a.item);
    // tovush effektlari tekislanmaydi: ularning balandligi o‘zi tanlangan
    const level = role === 'sfx' ? project.mix.sfxVolume * 2
      : gainFor(pcm, role === 'music' ? MUSIC_DB : SPEECH_DB) * (role === 'music' ? project.mix.musicVolume : project.mix.voiceVolume);
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(a.start), length: at(a.end - a.start), offset: at(a.item.in),
      gain: a.item.volume * level,
      fadeIn: Math.max(at(a.item.fadeIn), at(0.008)),
      fadeOut: Math.max(at(a.item.fadeOut), at(0.008)),
      loop: a.item.loop, music: role === 'music', sfx: role === 'sfx',
    });
  }

  // ustki qatlamdagi videolarning o‘z ovozi
  for (const o of visibleOverlays(project)) {
    const pcm = o.assetId ? media.get(o.assetId)?.decoded : null;
    if (!pcm || !o.volume) continue;
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(o.start), length: at(o.duration), offset: at(o.in),
      gain: o.volume * gainFor(pcm, SPEECH_DB),
      fadeIn: at(0.008), fadeOut: at(0.008), loop: false, music: false,
    });
  }

  items.push(...effects(project, placed));

  const mix: Mix = { items, length, duck: project.mix.duck && items.some((i) => i.music) ? buildDuck(items, length, project.mix.duckDb) : null };
  // faqat effektlardan iborat miks kuchaytirilmaydi: chertishlar baqirib ketadi
  if (project.mix.normalize && items.some((i) => !i.sfx && i.gain)) mix.master = mastered(mix, project.mix.duckDb);
  return mix;
}

const bufferIds = new WeakMap<Float32Array, number>();
const bufferId = (data: Float32Array) => {
  let id = bufferIds.get(data);
  if (id === undefined) bufferIds.set(data, (id = ++buffers));
  return id;
};
let buffers = 0;
let last: { key: string; master: Master } | null = null;

/** o‘lchov butun miksni o‘qiydi: miks o‘zgarmagan bo‘lsa oldingi natija ishlatiladi */
function mastered(mix: Mix, duckDb: number): Master {
  const key = JSON.stringify([mix.length, mix.duck ? duckDb : 0, ...mix.items.map(({ left, ...rest }) => [bufferId(left), { ...rest, right: 0 }])]);
  if (last?.key !== key) last = { key, master: measureMaster(mix) };
  return last.master;
}

/** «Motion» ovoz effektlari; o‘chiq bo‘lsa bo‘sh. */
function effects(project: Project, placed: ReturnType<typeof place>): MixItem[] {
  const cues = placeCues(project, placed);
  const motion = motionFrame(project, placed, cues);
  if (!motion) return [];
  return soundHits(motion, cues).map(({ t, name }) => {
    const wave = sfxWave(name);
    const start = Math.round((t - (SFX_LEAD[name] ?? 0)) * SR);
    // video boshidan oldinga chiqqan qismi tashlab yuboriladi
    const offset = Math.max(0, -start);
    return {
      left: wave, right: wave, start: Math.max(0, start), length: wave.length - offset, offset,
      gain: SFX_GAIN[name] * project.mix.sfxVolume, fadeIn: 0, fadeOut: 0, loop: false, music: false, sfx: true,
    };
  });
}
