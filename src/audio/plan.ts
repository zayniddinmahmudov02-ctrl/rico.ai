/** Loyihadan miks rejasi: qaysi ovoz qayerda, qanday balandlikda. */
import { duration, place, placeAudio } from '../core/timeline';
import type { Project } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import type { Media } from '../media/library';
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
  for (const id of [...project.clips.map((c) => c.assetId), ...project.audio.map((a) => a.assetId)]) {
    if (assets.get(id)?.hasAudio) ids.add(id);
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
    if (!pcm || !p.clip.volume) return;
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
    if (!pcm || !a.item.volume) continue;
    const music = a.item.role === 'music';
    items.push({
      left: pcm.left, right: pcm.right,
      start: at(a.start), length: at(a.end - a.start), offset: at(a.item.in),
      gain: a.item.volume * gainFor(pcm, music ? MUSIC_DB : SPEECH_DB),
      fadeIn: Math.max(at(a.item.fadeIn), at(0.008)),
      fadeOut: Math.max(at(a.item.fadeOut), at(0.008)),
      loop: a.item.loop, music,
    });
  }

  return { items, length, duck: project.mix.duck && items.some((i) => i.music) ? buildDuck(items, length, project.mix.duckDb) : null };
}
