/** Matndan video: AI ovoz yozib, sahnalarni taqdimotchi bo‘laklari va grafik kadrlarga aylantiradi. */
import { AUDIO_RATE, type PresenterModel } from '../avatar/model';
import { frameKeys, planShots, promptFor, type Piece, type Shot } from '../avatar/shots';
import { drawSlide } from '../avatar/slides';
import { buildStill, type Still } from '../avatar/still';
import { innerGaps, sentencePause, shapePauses } from '../audio/pauses';
import { character } from '../characters/catalog';
import type { Asset, EmotionId, LetterTime, Mood, Project, Word } from '../core/types';
import { emotion, takeMoodTag } from '../face/emotions';
import { hasFace } from '../face/face';
import { encodeWav, resample, SR } from '../media/decode';
import type { Media } from '../media/library';
import { outputSize } from '../render/scene';
import { letterWords, screenWords } from '../talk/align';
import { chooseMoods } from '../talk/mood';
import type { Report } from '../ui/context';
import { speak } from '../voice/apply';
import { characterAsset } from './characters';
import { renderMusic, STYLES } from './music';
import {
  assemble, balance, estimateSeconds, GENERATED, maxClips, splitScenes, splitSentences, trimSilence, VOICE_RATE, type BuiltScene,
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

export interface CreateOptions {
  /** taqdimotchi modellari: avval asosiysi, keyin zaxirasi; bo‘sh — rasm qimirlamaydi */
  models: PresenterModel[];
  /** narx, daraja va sayt uchun grafik kadrlar */
  slides: boolean;
  /** vaqt chizig‘ida musiqa bo‘lmasa, sokin fon musiqasi */
  music: boolean;
}

export interface Created {
  scenes: BuiltScene[];
  music: Asset | null;
  /** foydalanuvchiga aytiladigan kamchiliklar */
  warnings: string[];
}

/** montaj kadridagi jimlik: videoning boshida, kadr boshida va videoning oxirida */
const OPENING = 0.3;
const LEAD = 0.1;
const ENDING = 0.6;
const MIN_SHOT = 2;
/** bir vaqtda nechta bo‘lak hisoblanadi (bulut serveri chegarasi ham shu) */
const PARALLEL = 3;

interface Spec {
  kind: 'presenter' | 'slide' | 'plain';
  picture: Asset;
  shot: Shot;
  samples: Float32Array;
  align: LetterTime[] | null;
  words: Word[];
  mood: Mood[];
  lead: number;
  duration: number;
}

async function parallel<T>(items: T[], size: number, run: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await run(items[i], i);
    }
  }));
}

/** Taqdimotchi videosi: avval asosiy model, bo‘lmasa zaxirasi. */
async function present(
  models: PresenterModel[], spec: Spec, still: Still, index: number, signal: AbortSignal,
): Promise<Blob> {
  const audio = new Float32Array(Math.round(spec.duration * VOICE_RATE));
  audio.set(spec.samples.subarray(0, audio.length - Math.round(spec.lead * VOICE_RATE)), Math.round(spec.lead * VOICE_RATE));
  const [resampled] = await resample([audio], VOICE_RATE, AUDIO_RATE);
  const request = {
    image: still.blob,
    audio: resampled,
    prompt: promptFor(spec.shot.emotion, index === 0),
    seed: 43 + index,
    align: spec.align?.map(([c, a, b]): LetterTime => [c, a + spec.lead, b + spec.lead]),
  };
  let failure: unknown;
  for (const model of models) {
    try {
      return await model.generate(request, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn(e);
      failure = e;
    }
  }
  throw failure;
}

export async function createScenes(
  project: Project, media: Media, scenes: SceneInput[], report: Report, signal: AbortSignal,
  options: CreateOptions = { models: [], slides: true, music: false },
): Promise<Created> {
  const { voice, manner, dress = 'norasmiy', photo, moods } = project.script;
  const sentences = scriptSentences(scenes, manner, moods);
  const flat = sentences.flat();
  const items = flat.map((s) => ({ text: s.spoken, role: s.role, manner: s.manner }));
  if (!items.length) throw new Error('Ssenariy bo‘sh.');
  // rasm tanlanmagan sahnada «O‘z rasmim» yoki personajning o‘zi gapiradi; ovoz ikkalasida ham personajniki
  const find = (id: string | null | undefined) => project.assets.find((a) => a.id === id);
  const who = photo === undefined && scenes.some((s) => !find(s.assetId)) ? character(voice) : null;
  const portrait = who ? await characterAsset(project, media, who, dress) : find(photo);
  const audio = await speak(items, voice, report, signal);
  const raw = audio.map((a) => trimSilence(a, VOICE_RATE));
  // har harfning ovozdagi vaqti (forced alignment): pauzalar va subtitr shunga tayanadi
  const letters = await alignSpeech(raw.map((samples, i) => ({ samples, text: flat[i].spoken })), VOICE_RATE, report, signal);
  // gap ichidagi pauzalar (vergul, narx oldi) kerakli uzunlikka keltiriladi
  const spoken = raw.map((samples, i) => {
    const align = letters?.[i];
    if (!align?.length) return { samples, align: null };
    const shaped = shapePauses(samples, VOICE_RATE, innerGaps(flat[i].spoken, align));
    return { samples: shaped.samples, align: align.map(([c, a, b]): LetterTime => [c, shaped.move(a), shaped.move(b)]) };
  });
  const pauses = flat.map((s, i) => sentencePause(s.text, flat[i + 1]?.text));

  const pool = sceneMedia(project);
  const backgrounds: Asset[] = [];
  const specs: Spec[] = [];
  let auto = 0;
  let first = 0;
  for (const [i, scene] of scenes.entries()) {
    signal.throwIfAborted();
    report(null, 'Sahnalar yig‘ilmoqda…');
    const list = sentences[i];
    const own = list.map((_, k) => spoken[first + k]);
    const pause = list.map((_, k) => pauses[first + k]);
    first += list.length;
    if (!list.length) continue;
    const narration = assemble(list.map((s, k) => ({ text: s.text, audio: own[k].samples, pause: pause[k] })), VOICE_RATE, true);
    const { samples, starts, parts } = narration;
    if (!samples.length) continue;

    let align: LetterTime[] | null = [];
    const pieces = list.map((s, k): Piece => {
      const [from, to] = [starts[k], starts[k] + parts[k].length / VOICE_RATE];
      const found = own[k].align;
      let words: Word[];
      if (!found?.length) {
        align = null;
        words = narration.words.filter((w) => w.start >= from - 1e-6 && w.start < to - 1e-6);
      } else {
        const shifted = found.map(([c, a, b]): LetterTime => [c, a + from, b + from]);
        if (align?.length) align.push([' ', align[align.length - 1][2], shifted[0][1]]);
        align?.push(...shifted);
        // subtitr ekran matnidan, so‘z vaqtlari ovozdan
        words = screenWords(s.text, letterWords(shifted), from, to);
      }
      return { from, to, text: s.text, pause: pause[k], words, emotion: s.emotion };
    });
    const words = pieces.flatMap((p) => p.words);

    let picture = find(scene.assetId) ?? portrait;
    if (!picture && pool.length) picture = pool[auto++ % pool.length];
    if (!picture) picture = backgrounds[i % 4] ??= await background(project, media, i);
    // yuzi bor rasm — taqdimotchi; boshqalari o‘z holicha ko‘rsatiladi
    const presenter = picture.kind === 'image' && !GENERATED.test(picture.name) && (hasFace(picture.face) || picture.id === photo);
    const shots: Shot[] = presenter
      ? planShots(pieces, { first: specs.length === 0, slides: options.slides })
      : [{ from: 0, to: samples.length / VOICE_RATE, pause: pause[list.length - 1], slide: null, emotion: list[0].emotion, text: scene.text }];

    for (const shot of shots) {
      const inside = <T extends number>(at: T) => at >= shot.from - 0.005 && at < shot.to - 0.005;
      const lead = specs.length ? LEAD : OPENING;
      const slice = samples.slice(Math.round(shot.from * VOICE_RATE), Math.round(shot.to * VOICE_RATE));
      const moved = (t: number) => Math.max(0, t - shot.from);
      specs.push({
        kind: shot.slide ? 'slide' : presenter ? 'presenter' : 'plain',
        picture,
        shot,
        samples: slice,
        align: align?.filter(([, a]) => inside(a)).map(([c, a, b]): LetterTime => [c, moved(a), moved(b)]) ?? null,
        words: words.filter((w) => inside(w.start)).map((w) => ({ text: w.text, start: moved(w.start), end: moved(w.end) })),
        // har gapning o‘z ifodasi: «Klip» bo‘limida ko‘rinadi
        mood: list.flatMap((s, k): Mood[] => (inside(starts[k])
          ? [{ at: moved(starts[k]), emotion: s.emotion, strength: s.strength, text: s.text, ...(s.nod ? { nod: true } : {}) }] : [])),
        lead,
        duration: Math.max(MIN_SHOT, lead + slice.length / VOICE_RATE + Math.max(0.2, shot.pause - LEAD)),
      });
    }
  }
  const last = specs.at(-1);
  if (last) last.duration = Math.max(last.duration, last.lead + last.samples.length / VOICE_RATE + ENDING);

  const warnings: string[] = [];
  const model = options.models[0] ?? null;
  const stills = new Map<string, Promise<Still>>();
  const stillOf = (picture: Asset) => {
    let made = stills.get(picture.id);
    if (!made) stills.set(picture.id, (made = buildStill(project, picture, media, model, signal)));
    return made;
  };

  // taqdimotchi videolari (eng uzoq qadam) parallel hisoblanadi
  const videos = new Map<Spec, Asset>();
  const speaking = specs.filter((s) => s.kind === 'presenter');
  if (speaking.length && !model) {
    warnings.push('AI taqdimotchi ulanmagan: rasm qimirlamaydi. «Qahramonlar» bo‘limida ulanish kodini kiriting.');
  } else if (speaking.length) {
    let done = 0;
    let failed = 0;
    const progress = () => report(done / speaking.length,
      `Taqdimotchi videosi: ${done}/${speaking.length} tayyor (har biri bir necha daqiqa)…`);
    progress();
    await parallel(speaking, PARALLEL, async (spec, index) => {
      signal.throwIfAborted();
      try {
        const video = await present(options.models, spec, await stillOf(spec.picture), index, signal);
        videos.set(spec, await media.import(new File([video], `ai-taqdimotchi-${index + 1}.mp4`, { type: 'video/mp4' })));
      } catch (e) {
        if (signal.aborted) throw e;
        console.warn(e);
        if (!failed++) warnings.push(e instanceof Error ? e.message : String(e));
      }
      done++;
      progress();
    });
    if (failed) warnings.push(`${failed} ta bo‘lakda taqdimotchi videosi chiqmadi — u yerda rasm qimirlamaydi.`);
  }

  report(null, 'Kadrlar yig‘ilmoqda…');
  const built: BuiltScene[] = [];
  let close = 0;
  for (const [n, spec] of specs.entries()) {
    signal.throwIfAborted();
    const voiceFile = new File([encodeWav(spec.samples, VOICE_RATE)], `ai-ovoz-${n + 1}.wav`, { type: 'audio/wav' });
    const narration = await media.import(voiceFile);
    if (spec.align?.length) narration.align = spec.align;
    let picture = videos.get(spec) ?? spec.picture;
    let keys = undefined;
    if (spec.kind === 'slide') {
      const still = await stillOf(spec.picture);
      const file = new File([await drawSlide(spec.shot.slide!, still.bitmap, n)], `ai-slayd-${n + 1}.png`, { type: 'image/png' });
      picture = await media.import(file, { faces: false });
      keys = frameKeys('slide', spec.duration);
    } else if (spec.kind === 'presenter') {
      // shot almashadi: o‘rta va yaqin reja navbatlashadi
      const size = close++ % 2 ? 'close' : 'wide';
      const still = await stillOf(spec.picture);
      keys = frameKeys(size, spec.duration, still.focus);
    }
    built.push({ media: picture, voice: narration, words: spec.words, mood: spec.mood, lead: spec.lead, duration: spec.duration, keys });
  }

  let music: Asset | null = null;
  if (options.music && !project.audio.some((a) => a.role === 'music')) {
    const style = STYLES.find((s) => s.id === 'sokin') ?? STYLES[0];
    music = await media.import(new File([encodeWav(renderMusic(style), SR)], `ai-musiqa-${style.id}.wav`, { type: 'audio/wav' }));
  }
  return { scenes: built, music, warnings };
}
