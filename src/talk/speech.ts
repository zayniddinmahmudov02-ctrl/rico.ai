/** Loyihadagi AI ovoz va subtitr → butun video uchun og‘iz, yuz va bosh harakati. */
import { neutralPose, smooth, type Pose } from '../../portret/src/anim/pose';
import { restShape, type MouthShape } from '../../portret/src/speech/visemes';
import { duration, place, placeAudio, placeCues, type Placed, type PlacedCue } from '../core/timeline';
import type { Project } from '../core/types';
import { SR, type Pcm } from '../media/decode';
import { actAt, planActing, type ActPlan } from './acting';
import { letterSegments } from './letters';
import { timelineMoods, type TimedMood } from './mood';
import { analyzeVoice, loudAt, spread, voicedRanges, type Voice } from './track';
import { LEAD, lipsAt, type Segment } from './visemes';

export interface Speech {
  /** og‘iz bo‘laklari, vaqt chizig‘i vaqtida */
  track: Segment[];
  /** butun video emotsiyalari; `at` — vaqt chizig‘i vaqti */
  moods: TimedMood[];
  /** ko‘z, nigoh, bosh va qosh rejasi */
  plan: ActPlan;
  duration: number;
  /** vaqt chizig‘ining t soniyasidagi ovoz balandligi, 0…1 */
  loud: (t: number) => number;
  /** hali dekodlanmagan ovoz bor — natija vaqtincha */
  pending: boolean;
}

const voices = new WeakMap<Pcm, Voice>();

/** bir loyiha — bir xil «tasodif»: ko‘rish va eksport mos keladi */
const seedOf = (text: string) => [...text].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);

export function buildSpeech(
  project: Project,
  pcmOf: (assetId: string) => Pcm | null | undefined,
  placed: Placed[] = place(project.clips),
  cues: PlacedCue[] = placeCues(project, placed),
): Speech {
  const items = placeAudio(project, placed).filter((a) => a.item.role === 'voice' && a.item.volume);
  const words = cues.flatMap((c) => c.words);
  const align = new Map(project.assets.map((a) => [a.id, a.align]));
  const track: Segment[] = [];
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
    const [from, to] = [a.item.in, a.item.in + (a.end - a.start)];

    const own = words.filter((w, i) => {
      const mid = (w.start + w.end) / 2;
      if (used.has(i) || mid < a.start - 0.25 || mid > a.end + 0.25) return false;
      used.add(i);
      return true;
    });
    // harf vaqtlari bo‘lsa (forced alignment) — o‘sha, bo‘lmasa so‘zlar ovozli joyga taqsimlanadi
    const letters = align.get(a.item.assetId)?.filter(([, start, end]) => (start + end) / 2 >= from - 0.05 && (start + end) / 2 < to);
    const segments = letters?.some(([c]) => c !== ' ')
      ? letterSegments(letters)
      : spread(own.map((w) => w.text), voicedRanges(voice, from, to)).segments;

    for (const s of segments) {
      let sum = 0;
      let count = 0;
      for (let t = s.start; t < s.end; t += 0.01, count++) sum += loudAt(voice, t);
      track.push({ start: s.start + offset, end: s.end + offset, v: s.v, loud: count ? sum / count : 0 });
    }
  }

  const total = duration(project);
  track.sort((x, y) => x.start - y.start);
  const loud = (t: number) => {
    const s = spans.find((x) => t >= x.start && t < x.end);
    return s ? loudAt(s.voice, t - s.offset) : 0;
  };
  const moods = timelineMoods(placed, cues).map((m) => ({ ...m, at: m.t }));
  const plan = planActing({ duration: total, seed: seedOf(project.clips[0]?.id ?? ''), moods, words, loud });
  return { track, moods, plan, duration: total, pending, loud };
}

/** deform() da open = 1.15 → lablar orasi og‘iz kengligining ~34% (chegara 35%) */
const OPEN = 1.15;

export interface TalkFrame {
  mouth: MouthShape;
  pose: Pose;
  blink: number;
  breath: number;
  /** m, b, p: lablar to‘liq yopiq 0…1 (`mouth.close` pauzani ham o‘z ichiga oladi) */
  shut?: number;
  /** sh, ch, j: lablar cho‘chchaygan 0…1 */
  pucker?: number;
  /** joriy tovush va balandlik (sinov rejimi uchun) */
  sound: string;
  loud: number;
}

export function talkFrame(speech: Speech, t: number): TalkFrame {
  const lips = lipsAt(speech.track, t);
  const act = actAt(speech.plan, t);
  const mouth: MouthShape = {
    ...restShape(),
    open: lips.open * OPEN,
    wide: lips.wide,
    round: Math.max(lips.round, lips.pucker * 0.4),
    upper: lips.wide * 0.3,
    tuck: lips.tuck,
    close: Math.max(lips.close, smooth(1 - lips.voice)),
    tongue: lips.tongue,
  };
  const pose: Pose = {
    ...neutralPose(),
    browL: act.browL,
    browR: act.browR,
    // gradusdan deform() birligiga
    headTurn: act.yaw / 8,
    headNod: act.pitch / 7,
    headTilt: act.roll / 5,
    gazeX: act.gazeX,
    gazeY: act.gazeY,
  };
  const sound = speech.track.find((s) => t + LEAD >= s.start && t + LEAD < s.end)?.v ?? 'sil';
  return { mouth, pose, blink: act.blink, breath: act.breath, shut: lips.close, pucker: lips.pucker, sound, loud: speech.loud(t) };
}
