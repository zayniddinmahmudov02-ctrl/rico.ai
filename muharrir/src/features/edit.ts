/** Vaqt chizig‘iga fayl qo‘shish qoidalari. */
import { defaultColor, uid, type Asset, type Clip, type Project } from '../core/types';

export const IMAGE_SECONDS = 4;

const ratio = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1 } as const;

export function newClip(project: Project, asset: Asset, duration?: number): Clip {
  // nisbat juda farq qilsa (yotiq video tik kadrda) kesib yubormaymiz
  const difference = Math.abs(Math.log((asset.width / asset.height) / ratio[project.aspect]));
  return {
    id: uid(),
    assetId: asset.id,
    in: 0,
    duration: duration ?? (asset.kind === 'video' ? asset.duration : IMAGE_SECONDS),
    volume: 1,
    fit: difference > 0.6 ? 'contain' : 'cover',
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
    const clip = newClip(project, asset);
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
