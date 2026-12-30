/** Matndan video: AI ovoz yozib, har sahnaga rasm yoki video tayyorlaydi. */
import { character } from '../characters/catalog';
import type { Asset, EmotionId, LetterTime, Mood, Project, Word } from '../core/types';
import { emotion, takeMoodTag } from '../face/emotions';
import { encodeWav } from '../media/decode';
import type { Media } from '../media/library';
import { outputSize } from '../render/scene';
import { letterWords, screenWords } from '../talk/align';
import { chooseMoods } from '../talk/mood';
import type { Report } from '../ui/context';
import { speak } from '../voice/apply';
import { characterAsset } from './characters';
import {
  assemble, balance, estimateSeconds, GENERATED, maxClips, splitScenes, splitSentences, VOICE_RATE, type BuiltScene,
} from './script';
import { alignSpeech } from './transcribe';
import { normalizeForSpeech } from './uznum';

/** Ekrandagi bitta gap va uning ovozga o‘qilishi («VIZU-Deutsch» ↔ «Vizu Doych»). */
export interface Pair {
  text: string;
  said: string;
}

export interface SceneInput {
  /** ekran matni: subtitrda shu ko‘rinadi */
  text: string;
  /** ekran va ovoz gaplari (`pairScript`); berilmasa `text` gaplari o‘zi o‘qiladi */
  pairs?: Pair[];
  /** null — avtomatik tanlanadi */
  assetId: string | null;
  /** sahnadagi hamma gap uchun qo‘lda tanlangan ifoda */
  emotion?: EmotionId;
}

export interface Sentence {
  /** subtitrda ko‘rinadigan matn (belgilarsiz) */
  text: string;
  /** ovoz modeliga beriladigan matn */
  spoken: string;
  emotion: EmotionId;
  /** 0…1 */
  strength: number;
  /** shu gap boshida bosh irg‘aladi (oxirgi chaqiriq) */
  nod?: boolean;
  /** ifodani kim tanlagan: ro‘yxatdan, matndagi [belgi] yoki avtomatik */
  source: 'royxat' | 'belgi' | 'avto';
  role: string;
  manner: string;
}

/** Gaplar soni har xil bo‘lsa, ovoz gaplari ekran gaplariga ketma-ket teng ulushda bo‘linadi. */
function share(screen: string[], said: string[]): Pair[] {
  const out: Pair[] = [];
  let waiting: string[] = [];
  screen.forEach((text, k) => {
    const [from, to] = [k, k + 1].map((n) => Math.round((n * said.length) / screen.length));
    waiting.push(text);
    if (to === from) return;
    out.push({ text: waiting.join(' '), said: said.slice(from, to).join(' ') });
    waiting = [];
  });
  const last = out.at(-1);
  if (waiting.length && last) last.text = [last.text, ...waiting].join(' ');
  else if (waiting.length) out.push(...waiting.map((text) => ({ text, said: text })));
  return out;
}

/** matndagi hamma [belgi]lar olib tashlanadi: subtitrda chiqmaydi */
const untagged = (text: string) => text.replace(/\[[^\]\n]*\]/g, ' ').replace(/\s+/g, ' ').trim();

type Scene = { text: string; pairs: Pair[] };

const readAloud = (pairs: Pair[]) => pairs.map((p) => normalizeForSpeech(untagged(p.said)));

/** Sahnalar chegaradan ko‘p bo‘lsa, qo‘shnilari birlashtiriladi: kliplar mayda bo‘lib ketmaydi. */
function limitScenes(scenes: Scene[], seconds: number): Scene[] {
  const max = maxClips(seconds);
  if (scenes.length <= max) return scenes;
  return balance(scenes.map((s) => estimateSeconds(readAloud(s.pairs))), max).map(([from, to]) => {
    const part = scenes.slice(from, to);
    return { text: part.map((s) => s.text).join(' '), pairs: part.flatMap((s) => s.pairs) };
  });
}

/**
 * Ekran matni va ovoz matni → sahnalar (har biri bitta klip; soni `maxClips` dan oshmaydi).
 * Ovoz matni bo‘sh bo‘lsa, ekran matni o‘qiladi. `matched` — gaplar birma-bir
 * juftlandi, `seconds` — videoning taxminiy uzunligi.
 */
export function pairScript(screen: string, voice = ''): { scenes: Scene[]; matched: boolean; seconds: number } {
  const split = (text: string) => splitScenes(text).map(splitSentences);
  const shown = split(screen);
  const read = voice.trim() ? split(voice) : shown;
  const all = read.flat();
  const count = shown.flat().length;
  const sameScenes = shown.length === read.length;
  let at = 0;
  const scenes = shown.map((sentences, i) => {
    const from = Math.round((at * all.length) / count);
    at += sentences.length;
    const own = sameScenes ? read[i] : all.slice(from, Math.round((at * all.length) / count));
    return { text: sentences.join(' '), pairs: share(sentences, own) };
  });
  const matched = (sameScenes && shown.every((s, i) => s.length === read[i].length)) || (!sameScenes && all.length === count);
  const seconds = estimateSeconds(scenes.flatMap((s) => readAloud(s.pairs)));
  return { scenes: limitScenes(scenes, seconds), matched, seconds };
}

/**
 * Sahnalar → gaplar: har biriga ifoda va kuch, ovoz ohangi va tovush («[kulgi]»).
 * Tanlov tartibi: ro‘yxatdagi tanlov (`chosen`), matndagi belgi, sahna ifodasi,
 * aks holda matn mazmunidan avtomatik. Ovoz ohangi faqat qo‘lda tanlanganda
 * o‘zgaradi — avtomatik tanlov yuzga ta’sir qiladi.
 */
export function scriptSentences(scenes: SceneInput[], style: string, chosen: Record<string, EmotionId> = {}): Sentence[][] {
  /** faqat belgidan iborat bo‘lak keyingi gapga o‘tadi */
  let carried: EmotionId | null = null;
  const drafts = scenes.map((scene) => {
    const pairs = scene.pairs ?? splitSentences(scene.text).map((text) => ({ text, said: text }));
    return pairs.flatMap(({ text, said }) => {
      const read = takeMoodTag(said);
      const tag: EmotionId | null = takeMoodTag(text).emotion ?? read.emotion ?? carried;
      const spoken = normalizeForSpeech(read.text);
      if (!/[\p{L}\p{N}]/u.test(untagged(spoken))) {
        carried = tag;
        return [];
      }
      carried = null;
      return [{ text: untagged(text), spoken, tag, fallback: scene.emotion }];
    });
  });

  const auto = chooseMoods(drafts.flat().map((d) => d.text));
  let n = 0;
  let sounded: EmotionId | null = null;
  return drafts.map((list) => list.map(({ text, spoken, tag, fallback }): Sentence => {
    const found = auto[n++];
    const picked = chosen[text] ?? tag ?? fallback;
    const id = picked ?? found.emotion;
    const feeling = emotion(id);
    const [role, manner] = ((picked && feeling.manner) || style).split('/');
    // kulgi yoki «oh» ifoda boshlanganda bir marta eshitiladi
    const sound = picked && feeling.sound && sounded !== id ? `${feeling.sound} ` : '';
    sounded = picked ? id : null;
    return {
      text, spoken: sound + spoken, emotion: id, strength: picked ? 0.6 : found.strength, role, manner,
      source: chosen[text] ? 'royxat' : picked ? 'belgi' : 'avto', ...(found.nod ? { nod: true } : {}),
    };
  }));
}

/** Yuklangan rasm va videolar (logo, «Fon» rasmlari va avval yaratilgan fonlarsiz). */
export function sceneMedia(project: Project): Asset[] {
  return project.assets.filter((a) =>
    (a.kind === 'image' || a.kind === 'video') && a.id !== project.logo?.assetId && !a.backdrop && !GENERATED.test(a.name));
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
  const { voice, manner, dress = 'norasmiy', photo, moods } = project.script;
  const sentences = scriptSentences(scenes, manner, moods);
  const items = sentences.flat().map((s) => ({ text: s.spoken, role: s.role, manner: s.manner }));
  if (!items.length) throw new Error('Ssenariy bo‘sh.');
  // rasm tanlanmagan sahnada «O‘z rasmim» yoki personajning o‘zi gapiradi; ovoz ikkalasida ham personajniki
  const find = (id: string | null | undefined) => project.assets.find((a) => a.id === id);
  const who = photo === undefined && scenes.some((s) => !find(s.assetId)) ? character(voice) : null;
  const portrait = who ? await characterAsset(project, media, who, dress) : find(photo);
  const audio = await speak(items, voice, report, signal);
  let next = 0;
  const narrations = sentences.map((list) => assemble(list.map((s) => ({ text: s.text, audio: audio[next++] }))));
  // og‘iz harakati uchun har harfning ovozdagi vaqti (forced alignment)
  const said = sentences.flat().map((s) => s.spoken);
  const letters = await alignSpeech(narrations.flatMap((n) => n.parts).map((samples, i) => ({ samples, text: said[i] })), VOICE_RATE, report, signal);

  const pool = sceneMedia(project);
  const backgrounds: Asset[] = [];
  const built: BuiltScene[] = [];
  let auto = 0;
  let sentence = 0;
  for (const [i, scene] of scenes.entries()) {
    signal.throwIfAborted();
    report(null, 'Sahnalar yig‘ilmoqda…');
    const { samples, words: rough, starts, parts } = narrations[i];
    if (!samples.length) continue;
    const words: Word[] = [];
    let align: LetterTime[] | null = [];
    for (const [k, s] of sentences[i].entries()) {
      const [from, to] = [starts[k], starts[k] + parts[k].length / VOICE_RATE];
      const found = letters?.[sentence++];
      if (!found?.length) {
        align = null;
        words.push(...rough.filter((w) => w.start >= from - 1e-6 && w.start < to - 1e-6));
        continue;
      }
      const shifted = found.map(([c, a, b]): LetterTime => [c, a + from, b + from]);
      if (align?.length) align.push([' ', align[align.length - 1][2], shifted[0][1]]);
      align?.push(...shifted);
      // subtitr ekran matnidan, so‘z vaqtlari ovozdan
      words.push(...screenWords(s.text, letterWords(shifted), from, to));
    }
    const voiceFile = new File([encodeWav(samples, VOICE_RATE)], `ai-ovoz-${i + 1}.wav`, { type: 'audio/wav' });
    let picture = find(scene.assetId) ?? portrait;
    if (!picture && pool.length) picture = pool[auto++ % pool.length];
    if (!picture) picture = backgrounds[i % 4] ??= await background(project, media, i);
    // har gapning o‘z ifodasi: «Klip» bo‘limida ko‘rinadi va o‘zgartirsa bo‘ladi
    const mood: Mood[] = sentences[i].map((s, k) => ({
      at: starts[k], emotion: s.emotion, strength: s.strength, text: s.text, ...(s.nod ? { nod: true } : {}),
    }));
    const narration = await media.import(voiceFile);
    if (align?.length) narration.align = align;
    built.push({ media: picture, voice: narration, words, mood });
  }
  return built;
}
