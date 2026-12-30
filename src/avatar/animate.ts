/** Vaqt chizig‘idagi bitta rasm klipini shu paytdagi nutqqa gapirtirish. */
import { renderMix } from '../audio/mix';
import { buildMix, prepareAudio } from '../audio/plan';
import { place } from '../core/timeline';
import { uid, type Asset, type Project } from '../core/types';
import { resample, SR } from '../media/decode';
import type { Media } from '../media/library';
import type { Report } from '../ui/context';
import { AUDIO_RATE, type PresenterModel } from './model';
import { frameKeys, promptFor, MAX_VOICE } from './shots';
import { buildStill } from './still';

/** klipning eng uzun davomiyligi: model bo‘lagi boshi-oxiri jimligi bilan */
export const MAX_CLIP = MAX_VOICE + 0.9;

export interface Animated {
  video: Asset;
  focus: { x: number; y: number };
}

export async function animateClip(
  project: Project, media: Media, clipId: string, models: PresenterModel[], report: Report, signal: AbortSignal,
): Promise<Animated> {
  const placed = place(project.clips).find((p) => p.clip.id === clipId);
  const asset = placed && project.assets.find((a) => a.id === placed.clip.assetId);
  if (!placed || asset?.kind !== 'image') throw new Error('Rasm klipi tanlang.');
  if (placed.clip.duration > MAX_CLIP) {
    throw new Error(`Klip ${MAX_CLIP.toFixed(0)} soniyadan uzun: avval bo‘laklarga bo‘ling (S).`);
  }
  if (!models.length) throw new Error('AI taqdimotchi ulanmagan: «Qahramonlar» bo‘limida ulanish kodini kiriting.');

  report(null, 'Nutq tayyorlanmoqda…');
  await prepareAudio(project, media);
  const mix = buildMix(project, media);
  const speech = { ...mix, duck: null, master: undefined, items: mix.items.filter((i) => !i.music && !i.sfx) };
  const [left, right] = renderMix(speech, Math.round(placed.start * SR), Math.round(placed.clip.duration * SR));
  const mono = left.map((v, i) => (v + right[i]) / 2);
  if (!mono.some((v) => Math.abs(v) > 0.01)) throw new Error('Bu klipda nutq yo‘q — avval ovoz qo‘shing.');
  const [audio] = await resample([mono], SR, AUDIO_RATE);

  report(null, 'Taqdimotchi videosi tayyorlanmoqda (bir necha daqiqa)…');
  const still = await buildStill(project, asset, media, models[0], signal);
  const request = { image: still.blob, audio, prompt: promptFor('neytral', true), seed: 43 };
  let failure: unknown;
  for (const model of models) {
    try {
      const video = await model.generate(request, signal);
      const name = `ai-taqdimotchi-${uid()}.mp4`;
      return { video: await media.import(new File([video], name, { type: 'video/mp4' })), focus: still.focus };
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn(e);
      failure = e;
    }
  }
  throw failure;
}

/** natijani loyihaga yozadi: klip o‘sha joyda, rasm o‘rniga video */
export function applyAnimated(project: Project, clipId: string, { video, focus }: Animated): void {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return;
  project.assets.push(video);
  Object.assign(clip, { assetId: video.id, in: 0, volume: 0, fit: 'cover', motion: 'none', keys: frameKeys('wide', clip.duration, focus) });
  delete clip.talk;
}
