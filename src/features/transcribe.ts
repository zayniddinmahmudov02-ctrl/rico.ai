/** Loyihadagi nutqni topib, subtitrga aylantiradi. */
import { asr } from '../ai/client';
import { anchorTime, localAt, sourceLength } from '../core/speed';
import { place } from '../core/timeline';
import { uid, type Cue, type LetterTime, type Project, type Word } from '../core/types';
import { resample, SR } from '../media/decode';
import type { Media } from '../media/library';
import type { Report } from '../ui/context';
import { groupWords } from './captions';

/** Manbaning bitta uzluksiz oralig‘i va u qoplagan klip(lar). */
export interface Span {
  assetId: string;
  from: number;
  to: number;
  /** so‘z qaysi klipga yoziladi; `map` — manba vaqtini klipga bog‘langan vaqtga o‘giradi */
  targets: { anchor: string | null; from: number; to: number; map: (time: number) => number }[];
}

/** Ovozi bor kliplar va AI ovozlar. Bo‘lingan qo‘shni kliplar bitta oraliqqa birlashadi. */
export function speechSpans(project: Project): Span[] {
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  const spans: Span[] = [];
  let last: Span | null = null;
  for (const clip of project.clips) {
    const asset = assets.get(clip.assetId);
    if (!asset?.hasAudio || !clip.volume || clip.freeze) {
      last = null;
      continue;
    }
    const to = Math.min(asset.duration, clip.in + sourceLength(clip));
    const target = { anchor: clip.id, from: clip.in, to, map: (time: number) => time };
    if (last && last.assetId === clip.assetId && Math.abs(last.to - clip.in) < 0.01) {
      last.to = to;
      last.targets.push(target);
    } else {
      last = { assetId: clip.assetId, from: clip.in, to, targets: [target] };
      spans.push(last);
    }
  }
  const placed = place(project.clips);
  for (const item of project.audio) {
    if (item.role !== 'voice' || !item.volume) continue;
    const host = item.anchor === null ? undefined : placed.find((p) => p.clip.id === item.anchor);
    // ovoz o‘z tezligida: avval vaqt chizig‘idagi o‘rni, keyin klipga bog‘langan vaqt
    const start = host ? host.start + Math.max(0, localAt(host.clip, item.start)) : item.start;
    const map = (time: number) => {
      const t = start + time - item.in;
      return host ? anchorTime(host.clip, t - host.start) : t;
    };
    spans.push({
      assetId: item.assetId, from: item.in, to: item.in + item.duration,
      targets: [{ anchor: host?.clip.id ?? null, from: item.in, to: item.in + item.duration, map }],
    });
  }
  return spans.filter((s) => s.to - s.from > 0.2);
}

/** `words[i]` — i-oraliq so‘zlari (oraliq boshidan). */
export function cuesFromWords(spans: Span[], words: Word[][]): Cue[] {
  const cues: Cue[] = [];
  spans.forEach((span, i) => {
    for (const target of span.targets) {
      const own = words[i]
        .map((w) => ({ text: w.text, start: w.start + span.from, end: w.end + span.from }))
        .filter((w) => {
          const mid = (w.start + w.end) / 2;
          return mid >= target.from && mid < target.to;
        })
        .map((w) => {
          const [start, end] = [target.map(w.start), target.map(w.end)].sort((a, b) => a - b);
          return { ...w, start, end };
        })
        .sort((a, b) => a.start - b.start);
      for (const group of groupWords(own)) cues.push({ id: uid(), anchor: target.anchor, words: group });
    }
  });
  return cues;
}

/** 16 kHz mono. */
async function speechAudio(media: Media, span: Span): Promise<Float32Array> {
  const pcm = await media.pcm(span.assetId);
  if (!pcm) return new Float32Array(0);
  const from = Math.max(0, Math.round(span.from * SR));
  const to = Math.min(pcm.left.length, Math.round(span.to * SR));
  const mono = new Float32Array(Math.max(0, to - from));
  for (let i = 0; i < mono.length; i++) mono[i] = (pcm.left[from + i] + pcm.right[from + i]) / 2;
  if (!mono.length) return mono;
  const [out] = await resample([mono], SR, 16000);
  return out.slice();
}

/**
 * Matni ma’lum gaplarda har harfning vaqti (gap boshidan). Model ochilmasa
 * null: og‘iz harakati ovoz balandligidan taxminiy bo‘ladi.
 */
export async function alignSpeech(
  sentences: { samples: Float32Array; text: string }[], rate: number, report: Report, signal: AbortSignal,
): Promise<LetterTime[][] | null> {
  try {
    const parts: Float32Array[] = [];
    for (const s of sentences) parts.push((await resample([s.samples.slice()], rate, 16000))[0].slice());
    const { letters } = await asr.call({ parts, texts: sentences.map((s) => s.text) }, report, signal, parts.map((p) => p.buffer));
    return letters;
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn(e);
    return null;
  }
}

export async function transcribe(project: Project, media: Media, report: Report, signal: AbortSignal): Promise<Cue[]> {
  const spans = speechSpans(project);
  if (!spans.length) throw new Error('Vaqt chizig‘ida ovozi bor video yoki AI ovoz yo‘q.');
  report(null, 'Ovoz tayyorlanmoqda…');
  const parts: Float32Array[] = [];
  for (const span of spans) {
    parts.push(await speechAudio(media, span));
    signal.throwIfAborted();
  }
  const { words, letters } = await asr.call({ parts }, report, signal, parts.map((p) => p.buffer));
  // AI yoki yozilgan ovozning harf vaqtlari (bo‘lmasa): gapiruvchi rasm og‘zi shunga qimirlaydi
  spans.forEach((span, i) => {
    const asset = project.assets.find((a) => a.id === span.assetId);
    if (asset && !asset.align && letters[i].length && project.audio.some((a) => a.assetId === asset.id && a.role === 'voice')) {
      asset.align = letters[i].map(([c, start, end]) => [c, start + span.from, end + span.from]);
    }
  });
  return cuesFromWords(spans, words);
}
