/** Matndan video: AI ovoz yozib, har sahnaga rasm yoki video tayyorlaydi. */
import { tts } from '../ai/client';
import { character, voiceProfile } from '../characters/catalog';
import type { Asset, EmotionId, Mood, Project } from '../core/types';
import { emotion, takeMoodTag } from '../face/emotions';
import { encodeWav } from '../media/decode';
import type { Media } from '../media/library';
import { outputSize } from '../render/scene';
import type { Report } from '../ui/context';
import { characterAsset } from './characters';
import { assemble, GENERATED, splitSentences, VOICE_RATE, type BuiltScene } from './script';
import { normalizeForSpeech } from './uznum';

export interface SceneInput {
  text: string;
  /** null — avtomatik tanlanadi */
  assetId: string | null;
  /** sahna boshidagi ifoda; matndagi [belgi] uni almashtiradi */
  emotion?: EmotionId;
}

export interface Sentence {
  /** subtitrda ko‘rinadigan matn (belgilarsiz) */
  text: string;
  /** ovoz modeliga beriladigan matn */
  spoken: string;
  emotion: EmotionId;
  role: string;
  manner: string;
}

/** Sahna matni → gaplar: har biriga ifoda, ovoz ohangi va tovush («[kulgi]»). */
export function sceneSentences(scene: SceneInput, style: string): Sentence[] {
  let current: EmotionId = scene.emotion ?? 'neytral';
  let sounded: EmotionId | null = null;
  const out: Sentence[] = [];
  for (const raw of splitSentences(scene.text)) {
    const tagged = takeMoodTag(raw);
    current = tagged.emotion ?? current;
    const spoken = normalizeForSpeech(tagged.text);
    if (!/[\p{L}\p{N}]/u.test(spoken)) continue;
    const feeling = emotion(current);
    const [role, manner] = (feeling.manner ?? style).split('/');
    // kulgi yoki «oh» ifoda boshlanganda bir marta eshitiladi
    const sound = feeling.sound && sounded !== current ? `${feeling.sound} ` : '';
    sounded = current;
    out.push({ text: tagged.text, spoken: sound + spoken, emotion: current, role, manner });
  }
  return out;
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
  const { voice, manner, dress = 'norasmiy', photo } = project.script;
  const sentences = scenes.map((s) => sceneSentences(s, manner));
  const items = sentences.flat().map((s) => ({ text: s.spoken, role: s.role, manner: s.manner }));
  if (!items.length) throw new Error('Ssenariy bo‘sh.');
  // rasm tanlanmagan sahnada «O‘z rasmim» yoki personajning o‘zi gapiradi; ovoz ikkalasida ham personajniki
  const find = (id: string | null | undefined) => project.assets.find((a) => a.id === id);
  const who = photo === undefined && scenes.some((s) => !find(s.assetId)) ? character(voice) : null;
  const portrait = who ? await characterAsset(project, media, who, dress) : find(photo);
  const audio = await tts.call({ items, voice: voiceProfile(voice) }, report, signal);

  const pool = sceneMedia(project);
  const backgrounds: Asset[] = [];
  const built: BuiltScene[] = [];
  let next = 0;
  let auto = 0;
  for (const [i, scene] of scenes.entries()) {
    signal.throwIfAborted();
    report(null, 'Sahnalar yig‘ilmoqda…');
    const { samples, words, starts } = assemble(sentences[i].map((s) => ({ text: s.text, audio: audio[next++] })));
    if (!samples.length) continue;
    const voiceFile = new File([encodeWav(samples, VOICE_RATE)], `ai-ovoz-${i + 1}.wav`, { type: 'audio/wav' });
    let picture = find(scene.assetId) ?? portrait;
    if (!picture && pool.length) picture = pool[auto++ % pool.length];
    if (!picture) picture = backgrounds[i % 4] ??= await background(project, media, i);
    // ifoda faqat o‘zgargan joyda yoziladi
    const mood: Mood[] = [];
    sentences[i].forEach((s, k) => {
      if (s.emotion !== (mood.at(-1)?.emotion ?? 'neytral')) mood.push({ at: starts[k], emotion: s.emotion });
    });
    built.push({ media: picture, voice: await media.import(voiceFile), words, ...(mood.length ? { mood } : {}) });
  }
  return built;
}
