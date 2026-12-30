/** Loyihadan miks rejasi: qaysi ovoz qayerda, qanday balandlikda. */
import { visibleOverlays } from '../core/layers';
import { duration, place, placeAudio, placeCues } from '../core/timeline';
import type { Project } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import type { Media } from '../media/library';
import { motionFrame, soundHits } from '../motion/plan';
import { SFX_GAIN, SFX_LEAD, sfxWave } from '../motion/sfx';
import { activeLevel, buildDuck, normalizeGain, type Mix, type MixItem } from './mix';

const SPEECH_DB = -18;
const MUSIC_DB = -20;

const levels = new WeakMap<Pcm, number>();
const level = (pcm: Pcm) => {
  let v = levels.get(pcm);
  if (v === undefined) levels.set(pcm, (v = activeLevel(pcm.left)));
  return v;
};

/** Loyihadagi barcha ovozlarni dekodlaydi; o‘qilmaganlari tashlab o‘tiladi. */
export async function prepareAudio(project: Project, media: Media): Promise<string[]> {
  const ids = new Set<string>();
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  for (const id of [...project.clips.map((c) => c.assetId), ...project.audio.map((a) => a.assetId), ...project.overlays.map((o) => o.assetId)]) {
    if (id && assets.get(id)?.hasAudio) ids.add(id);
  }
  const failed: string[] = [];
  await Promise.all([...ids].map((id) => media.pcm(id).catch(() => failed.push(assets.get(id)!.name))));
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
    const pcm = media.get(p.clip.assetId)?.decoded;
    if (!pcm || !p.clip.volume || project.tracks.main?.hidden) return;
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(p.start), length: at(p.end - p.start), offset: at(p.clip.in),
      gain: p.clip.volume * gainFor(pcm, SPEECH_DB),
      // o‘tishda ovozlar bir-biriga singadi; kesilgan joyda shiqillash bo‘lmasin
      fadeIn: Math.max(at(p.overlap), at(0.008)),
      fadeOut: Math.max(at(placed[i + 1]?.overlap ?? 0), at(0.008)),
      loop: false, music: false,
    });
  });

  for (const a of placeAudio(project, placed)) {
    const pcm = media.get(a.item.assetId)?.decoded;
    const music = a.item.role === 'music';
    if (!pcm || !a.item.volume || project.tracks[music ? 'music' : 'voice']?.hidden) continue;
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(a.start), length: at(a.end - a.start), offset: at(a.item.in),
      gain: a.item.volume * gainFor(pcm, music ? MUSIC_DB : SPEECH_DB) * (music ? project.mix.musicVolume : project.mix.voiceVolume),
      fadeIn: Math.max(at(a.item.fadeIn), at(0.008)),
      fadeOut: Math.max(at(a.item.fadeOut), at(0.008)),
      loop: a.item.loop, music,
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

  return { items, length, duck: project.mix.duck && items.some((i) => i.music) ? buildDuck(items, length, project.mix.duckDb) : null };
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
