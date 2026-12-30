/** Jimliklarni kesish: video kliplardan nutqsiz joylarni olib tashlaydi. */
import { speechRanges, type SilenceOptions } from '../audio/analyze';
import { localAt, sourceLength } from '../core/speed';
import { cutClip, MIN_CLIP } from '../core/timeline';
import type { Clip, Project } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import type { Media } from '../media/library';
import type { Report } from '../ui/context';

export interface CutPlan {
  clipId: string;
  /** saqlanadigan oraliqlar, klip boshidan soniyada */
  keep: [number, number][];
}

/** Ovozli video kliplar (ovozi o‘chirilganlar tegilmaydi). */
export function cuttable(project: Project): Clip[] {
  const videos = new Set(project.assets.filter((a) => a.kind === 'video' && a.hasAudio).map((a) => a.id));
  return project.clips.filter((c) => videos.has(c.assetId) && c.volume > 0 && !c.freeze);
}

/**
 * Klip uchun kesish rejasi; o‘zgartirish kerak bo‘lmasa null.
 * Nutq umuman topilmasa klip butun qoladi — sukutdagi kadr bilinmay yo‘qolmasin.
 */
export function planClip(clip: Clip, samples: Float32Array, sampleRate: number, options: SilenceOptions): CutPlan | null {
  // jimlik manbada qidiriladi, kesish esa klip vaqtida (tezlik o‘zgargan bo‘lishi mumkin)
  const keep = speechRanges(samples, sampleRate, clip.in, clip.in + sourceLength(clip), options)
    .map(([a, b]) => [localAt(clip, clip.in + a), localAt(clip, clip.in + b)].sort((x, y) => x - y) as [number, number])
    .sort((x, y) => x[0] - y[0])
    .filter(([a, b]) => b - a >= MIN_CLIP);
  const kept = keep.reduce((s, [a, b]) => s + b - a, 0);
  if (!keep.length || clip.duration - kept < 0.1) return null;
  return { clipId: clip.id, keep };
}

const mono = (pcm: Pcm) => pcm.left.map((v, i) => (v + pcm.right[i]) / 2);

export async function planCuts(
  project: Project, media: Media, options: SilenceOptions, report: Report, signal: AbortSignal,
): Promise<CutPlan[]> {
  const clips = cuttable(project);
  if (!clips.length) throw new Error('Vaqt chizig‘ida ovozli video yo‘q.');
  const samples = new Map<string, Float32Array>();
  const plans: CutPlan[] = [];
  for (const [i, clip] of clips.entries()) {
    report(i / clips.length, 'Ovoz tahlil qilinmoqda…');
    let data = samples.get(clip.assetId);
    if (!data) {
      const pcm = await media.pcm(clip.assetId);
      signal.throwIfAborted();
      if (!pcm) continue;
      samples.set(clip.assetId, (data = mono(pcm)));
    }
    const plan = planClip(clip, data, SR, options);
    if (plan) plans.push(plan);
  }
  return plans;
}

/** Rejani qo‘llaydi; qisqargan vaqtni (soniya) qaytaradi. Subtitr va AI ovoz klip bilan birga suriladi. */
export function applyCuts(project: Project, plans: CutPlan[]): number {
  let removed = 0;
  for (const { clipId, keep } of plans) {
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip) continue;
    removed += clip.duration - keep.reduce((s, [a, b]) => s + b - a, 0);
    cutClip(project, clipId, keep);
  }
  return removed;
}
