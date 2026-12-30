/** Matndan video: AI ovoz yozib, har sahnaga rasm yoki video tayyorlaydi. */
import { tts } from '../ai/client';
import type { Asset, Project } from '../core/types';
import { encodeWav } from '../media/decode';
import type { Media } from '../media/library';
import { outputSize } from '../render/scene';
import type { Report } from '../ui/context';
import { assemble, GENERATED, splitSentences, VOICE_RATE, type BuiltScene } from './script';
import { normalizeForSpeech } from './uznum';

export interface SceneInput {
  text: string;
  /** null — avtomatik tanlanadi */
  assetId: string | null;
}

/** Yuklangan rasm va videolar (logo va avval yaratilgan fonlarsiz). */
export function sceneMedia(project: Project): Asset[] {
  return project.assets.filter((a) =>
    (a.kind === 'image' || a.kind === 'video') && a.id !== project.logo?.assetId && !GENERATED.test(a.name));
}

/** Rasm yuklanmagan bo‘lsa: matn o‘qiladigan sokin gradient fon. */
async function background(project: Project, media: Media, index: number): Promise<Asset> {
  const { width, height } = outputSize(project.aspect, 1080);
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d')!;
  const hue = [165, 222, 268, 200][index % 4];
  const fill = g.createLinearGradient(0, 0, width, height);
  fill.addColorStop(0, `hsl(${hue} 55% 22%)`);
  fill.addColorStop(1, `hsl(${hue + 40} 60% 8%)`);
  g.fillStyle = fill;
  g.fillRect(0, 0, width, height);
  const glow = g.createRadialGradient(width * 0.72, height * 0.25, 0, width * 0.72, height * 0.25, Math.max(width, height) * 0.6);
  glow.addColorStop(0, `hsl(${hue} 70% 55% / 0.35)`);
  glow.addColorStop(1, `hsl(${hue} 70% 55% / 0)`);
  g.fillStyle = glow;
  g.fillRect(0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return media.import(new File([blob], `ai-fon-${(index % 4) + 1}.png`, { type: 'image/png' }), { faces: false });
}

export async function createScenes(
  project: Project, media: Media, scenes: SceneInput[], report: Report, signal: AbortSignal,
): Promise<BuiltScene[]> {
  const sentences = scenes.map((s) => splitSentences(s.text));
  const texts = sentences.flat().map(normalizeForSpeech);
  if (!texts.length) throw new Error('Ssenariy bo‘sh.');
  const { voice, manner } = project.script;
  const audio = await tts.call({ texts, voice, manner }, report, signal);

  const pool = sceneMedia(project);
  const backgrounds: Asset[] = [];
  const built: BuiltScene[] = [];
  let next = 0;
  let auto = 0;
  for (const [i, scene] of scenes.entries()) {
    signal.throwIfAborted();
    report(null, 'Sahnalar yig‘ilmoqda…');
    const { samples, words } = assemble(sentences[i].map((text) => ({ text, audio: audio[next++] })));
    if (!samples.length) continue;
    const voiceFile = new File([encodeWav(samples, VOICE_RATE)], `ai-ovoz-${i + 1}.wav`, { type: 'audio/wav' });
    let picture = project.assets.find((a) => a.id === scene.assetId);
    if (!picture && pool.length) picture = pool[auto++ % pool.length];
    if (!picture) picture = backgrounds[i % 4] ??= await background(project, media, i);
    built.push({ media: picture, voice: await media.import(voiceFile), words });
  }
  return built;
}
