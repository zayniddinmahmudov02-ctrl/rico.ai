/** Loyihadagi AI ovoz va subtitr → butun video uchun og‘iz va yuz harakati. */
import type { MimikaSegment } from '../../portret/src/mouth/mimika.js';
import { faceAt, type Stress } from '../../portret/src/mouth/face';
import { neutralPose, smooth, type Pose } from '../../portret/src/anim/pose';
import { restShape, type MouthShape } from '../../portret/src/speech/visemes';
import { duration, place, placeAudio, placeCues, type Placed, type PlacedCue } from '../core/timeline';
import type { Project } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import { analyzeVoice, loudAt, spread, voicedRanges, withPauses, type Voice } from './track';

export interface Speech {
  /** vaqt chizig‘i vaqtida */
  track: MimikaSegment[];
  stresses: Stress[];
  duration: number;
  /** vaqt chizig‘ining t soniyasidagi ovoz balandligi, 0…1 */
  loud: (t: number) => number;
  /** hali dekodlanmagan ovoz bor — natija vaqtincha */
  pending: boolean;
}

const voices = new WeakMap<Pcm, Voice>();

export function buildSpeech(
  project: Project,
  pcmOf: (assetId: string) => Pcm | null | undefined,
  placed: Placed[] = place(project.clips),
  cues: PlacedCue[] = placeCues(project, placed),
): Speech {
  const items = placeAudio(project, placed).filter((a) => a.item.role === 'voice' && a.item.volume);
  const words = cues.flatMap((c) => c.words);
  const track: MimikaSegment[] = [];
  const stresses: Stress[] = [];
  const spans: { start: number; end: number; offset: number; voice: Voice }[] = [];
  const used = new Set<number>();
  let pending = false;

  for (const a of items) {
    const pcm = pcmOf(a.item.assetId);
    if (!pcm) {
      pending = true;
      continue;
    }
    let voice = voices.get(pcm);
    if (!voice) voices.set(pcm, (voice = analyzeVoice(pcm.left, SR)));
    // vaqt chizig‘i vaqti = klip boshi + (fayl vaqti − kirish nuqtasi)
    const offset = a.start - a.item.in;
    spans.push({ start: a.start, end: a.end, offset, voice });

    const own = words.filter((w, i) => {
      const mid = (w.start + w.end) / 2;
      if (used.has(i) || mid < a.start - 0.25 || mid > a.end + 0.25) return false;
      used.add(i);
      return true;
    });
    const ranges = voicedRanges(voice, a.item.in, a.item.in + (a.end - a.start))
      .map(([x, y]): [number, number] => [x + offset, y + offset]);
    const { segments, wordStarts } = spread(own.map((w) => w.text), ranges);
    track.push(...segments);
    // urg‘u: gap boshi va «!» li so‘zlar
    wordStarts.forEach((t, i) => {
      if (i === 0 || /[.!?…]["»”]?$/.test(own[i - 1].text) || own[i].text.includes('!')) stresses.push({ t, strength: 1 });
    });
  }

  const total = duration(project);
  track.sort((x, y) => x.start - y.start);
  return {
    track: withPauses(track, 0, total),
    stresses,
    duration: total,
    pending,
    loud: (t) => {
      const s = spans.find((x) => t >= x.start && t < x.end);
      return s ? loudAt(s.voice, t - s.offset) : 0;
    },
  };
}

/** lab ovozdan biroz oldin harakatlanadi (mimika.js dagi bilan bir xil) */
const LEAD = 0.035;
/** deform() da open = 1.15 → lablar orasi og‘iz kengligining ~34% (chegara 35%) */
const OPEN = 1.15;

/** Pauzada va M, B, P da lab to‘liq yopiq: 0…1. */
function closure(track: MimikaSegment[], t: number): number {
  let closed = 0;
  for (const s of track) {
    if (s.start - 0.05 > t) break;
    if ((s.v !== 'sil' && s.v !== 'bmp') || s.end + 0.05 < t) continue;
    // M, B, P chetidan biroz oshiriladi: 30 kadr/s da kamida bitta kadrga tushsin
    const depth = Math.min(t - s.start, s.end - t) + (s.v === 'bmp' ? 0.012 : 0);
    closed = Math.max(closed, smooth(1 + depth / 0.03));
  }
  return closed;
}

export interface TalkFrame {
  mouth: MouthShape;
  pose: Pose;
  blink: number;
  breath: number;
  /** joriy tovush va balandlik (sinov rejimi uchun) */
  sound: string;
  loud: number;
}

export function talkFrame(speech: Speech, t: number): TalkFrame {
  const loud = speech.loud(t);
  const m = Mimika.mouthAt(t, speech.track, loud);
  const closed = closure(speech.track, t + LEAD);
  const free = 1 - closed;
  const mouth: MouthShape = {
    ...restShape(),
    open: m.open * OPEN * free,
    wide: m.wide * free,
    round: Math.min(1, Math.max(0, -m.wide * 1.15)) * free,
    upper: Math.max(0, m.wide) * 0.3 * free,
    close: closed,
    tongue: m.tongue,
  };
  const face = faceAt(t, speech.stresses, speech.duration);
  // qorachiq siljitilmaydi (face.eyeX): kichik ko‘zda alohida qorachiq qatlami sun’iy ko‘rinadi
  const pose: Pose = {
    ...neutralPose(),
    browL: face.brow * 0.7,
    browR: face.brow * 0.7,
    smile: face.smile,
    // gradusdan deform() birligiga
    headTurn: face.headX / 8,
    headNod: face.headY / 7,
  };
  const sound = speech.track.find((s) => t + LEAD >= s.start && t + LEAD < s.end)?.v ?? 'sil';
  return { mouth, pose, blink: face.blink, breath: face.breath, sound, loud };
}
