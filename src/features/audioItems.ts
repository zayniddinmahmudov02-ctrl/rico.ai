/** Ovoz elementlarini vaqt chizig‘iga qo‘shish: nutq (yozuv, matndan) va tovush effekti. */
import { anchorAt, place, placeAudio } from '../core/timeline';
import { uid, type Asset, type AudioClip, type Project } from '../core/types';
import { SR } from '../media/decode';
import type { Media } from '../media/library';
import { detectBeats, timelineBeats } from './beats';

export function addSound(project: Project, asset: Asset, role: 'voice' | 'sfx', t: number): AudioClip {
  // nutq ostidagi klipga bog‘lanadi, effekt vaqt chizig‘ida turadi
  const host = role === 'voice' ? anchorAt(place(project.clips), t) : null;
  const item: AudioClip = {
    id: uid(), assetId: asset.id, role, anchor: host?.anchor ?? null, start: host ? host.at(t) : t,
    in: 0, duration: asset.duration, volume: role === 'voice' ? 1 : 0.8, fadeIn: 0, fadeOut: 0, loop: false,
  };
  project.audio.push(item);
  return item;
}

/** takrorlanmaydigan, tartiblangan belgilar */
export function addMarkers(project: Project, times: number[]): void {
  const all = [...(project.markers ?? []), ...times].sort((a, b) => a - b);
  project.markers = all.filter((t, i) => !i || t - all[i - 1] > 0.04);
}

/**
 * Vaqt chizig‘idagi musiqaning (yoki `itemId` dagi ovozning) zarbalari.
 * Ovoz yo‘q bo‘lsa null, ritm topilmasa bo‘sh ro‘yxat.
 */
export async function beatsOf(project: Project, media: Media, itemId?: string): Promise<number[] | null> {
  const placed = placeAudio(project);
  const found = placed.find((a) => a.item.id === itemId) ?? placed.find((a) => a.item.role === 'music') ?? placed[0];
  if (!found) return null;
  const pcm = await media.pcm(found.item.assetId);
  const result = pcm && detectBeats(pcm.left, SR);
  if (!pcm || !result) return [];
  return timelineBeats(result.beats, found.start, found.end, found.item.in, pcm.left.length / SR, found.item.loop);
}
