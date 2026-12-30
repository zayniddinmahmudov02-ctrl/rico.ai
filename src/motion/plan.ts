/**
 * Motion rejasi: vaqt chizig‘idan «urg‘u» nuqtalarini topadi. Animatsiya, grafika
 * va ovoz effektlari shu bitta ro‘yxatga tayanadi. Toza funksiyalar.
 */
import { duration, place, placeCues, type Placed, type PlacedCue } from '../core/timeline';
import type { Project, Title } from '../core/types';
import { motionStyle, type MotionStyle, type SfxName } from './styles';

export interface Beat {
  t: number;
  /** boshlanish, klip almashishi, klip ichidagi urg‘u, yozuv chiqishi */
  kind: 'intro' | 'cut' | 'beat' | 'title';
  /** tartib raqami: bezak turi va joyi shunga qarab almashadi */
  n: number;
}

export interface MotionFrame {
  style: MotionStyle;
  beats: Beat[];
  total: number;
}

/** urg‘ular orasidagi eng qisqa va eng uzun vaqt, subtitrsiz qadam */
const MIN_GAP = 2.2;
const MAX_GAP = 4.5;
const STEP = 3.2;

export function motionBeats(placed: Placed[], cues: PlacedCue[], titles: Title[], total: number): Beat[] {
  if (total <= 0) return [];
  const cuts = placed.slice(1).map((p) => p.start + p.overlap / 2).filter((t) => t > 0.2 && t < total - 0.2);
  let out: Omit<Beat, 'n'>[] = [{ t: 0, kind: 'intro' }, ...cuts.map((t) => ({ t, kind: 'cut' as const }))];

  // uzun klip bir joyda qotib qolmasin: ichida subtitr boshlanishiga mos urg‘ular
  const edges = [0, ...cuts, total];
  for (let i = 0; i + 1 < edges.length; i++) {
    let last = edges[i];
    for (;;) {
      const cue = cues.find((c) => c.start >= last + MIN_GAP);
      const t = cue && cue.start <= last + MAX_GAP ? cue.start : last + STEP;
      if (t > edges[i + 1] - 1) break;
      out.push({ t, kind: 'beat' });
      last = t;
    }
  }

  for (const title of titles) {
    if (!title.text.trim() || title.start <= 0.3 || title.start >= total - 0.2) continue;
    out = out.filter((b) => b.kind !== 'beat' || Math.abs(b.t - title.start) > 0.8);
    out.push({ t: title.start, kind: 'title' });
  }
  return out.sort((a, b) => a.t - b.t).map((b, n) => ({ ...b, n }));
}

/** Loyihada motion yoqilgan bo‘lsa — kadr va ovoz uchun tayyor reja. */
export function motionFrame(project: Project, placed = place(project.clips), cues = placeCues(project, placed)): MotionFrame | null {
  const style = motionStyle(project.motionEdit?.style);
  if (!style) return null;
  const total = duration(project);
  return { style, total, beats: motionBeats(placed, cues, project.titles, total) };
}

export interface SfxHit {
  t: number;
  name: SfxName;
}

export function soundHits({ style, beats, total }: MotionFrame, cues: PlacedCue[]): SfxHit[] {
  const hits: SfxHit[] = beats.flatMap((b) => style.sounds[b.kind].map((name) => ({ t: b.t, name })));
  const word = style.sounds.word;
  if (word) {
    for (const c of cues) {
      // urg‘u effekti bilan ustma-ust tushmasin
      if (c.start < total && !beats.some((b) => Math.abs(b.t - c.start) < 0.35)) hits.push({ t: c.start, name: word });
    }
  }
  return hits.sort((a, b) => a.t - b.t);
}
