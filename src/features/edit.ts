/** Vaqt chizig‘iga fayl qo‘shish qoidalari. */
import { addOverlay } from '../core/layers';
import { duration } from '../core/timeline';
import { defaultColor, defaultTransform, uid, type Asset, type Clip, type Project } from '../core/types';

export const IMAGE_SECONDS = 4;
/** ustki qatlamdagi rasm va stikerning dastlabki davomiyligi */
export const ITEM_SECONDS = 3;

/**
 * Faylni yoki stikerni ustki qatlamga t vaqtidan qo‘shadi. Rasm va stiker video
 * oxiridan oshmaydi (kamida yarim soniya joy bo‘lsa).
 */
export function addOverlayItem(
  project: Project, source: { assetId: string } | { sticker: string }, t: number,
): { kind: 'overlay'; id: string } | null {
  const asset = 'assetId' in source ? project.assets.find((a) => a.id === source.assetId) : undefined;
  if ('assetId' in source && asset?.kind !== 'video' && asset?.kind !== 'image') return null;
  const video = asset?.kind === 'video';
  const rest = duration(project) - t;
  const length = video ? asset.duration : rest >= 0.5 ? Math.min(ITEM_SECONDS, rest) : ITEM_SECONDS;
  const { id } = addOverlay(project, {
    assetId: asset?.id ?? null,
    ...('sticker' in source ? { sticker: source.sticker } : {}),
    start: t, duration: length, in: 0, volume: 1, opacity: 1,
    transform: defaultTransform(asset ? 0.5 : 0.3),
  });
  return { kind: 'overlay', id };
}

export function newClip(asset: Asset, duration?: number): Clip {
  return {
    id: uid(),
    assetId: asset.id,
    in: 0,
    duration: duration ?? (asset.kind === 'video' ? asset.duration : IMAGE_SECONDS),
    volume: 1,
    fit: 'auto',
    motion: asset.kind === 'image' ? 'zoomIn' : 'none',
    transition: { type: 'none', duration: 0.5 },
    color: defaultColor(),
  };
}

export function addAsset(project: Project, asset: Asset): { kind: 'clip' | 'audio'; id: string } | null {
  if (asset.kind === 'video' || asset.kind === 'image') {
    if (!project.clips.length && asset.width && asset.height) {
      // birinchi klip kadr nisbatini belgilaydi
      const r = asset.width / asset.height;
      project.aspect = r > 1.2 ? '16:9' : r < 0.85 ? '9:16' : '1:1';
    }
    const clip = newClip(asset);
    project.clips.push(clip);
    return { kind: 'clip', id: clip.id };
  }
  if (asset.kind === 'audio') {
    const id = uid();
    project.audio.push({
      id, assetId: asset.id, role: 'music', anchor: null, start: 0, in: 0,
      duration: asset.duration, volume: 0.6, fadeIn: 0.5, fadeOut: 1.5, loop: true,
    });
    return { kind: 'audio', id };
  }
  return null;
}
