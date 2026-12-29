/**
 * "Avto mimika": ★ belgili so‘zlarda qosh ko‘tarilib bosh qimirlaydi, boshida va
 * oxirida yengil tabassum. Natija oddiy kalit kadrlar — qo‘lda tahrirlanadi.
 * AI ishlatilmaydi: faqat so‘z vaqtlari va urg‘u belgisi.
 */
import type { WordInfo } from '../speech/align';
import type { TimedPhone } from '../speech/visemes';
import { PARAMS, poseAt, type Keyframe, type Pose } from './pose';

const SMILE: Partial<Pose> = { smile: 0.38, cheekRaise: 0.22, lowerLid: 0.1 };

interface Span {
  from: number;
  to: number;
  delta: Partial<Pose>;
  preset: string;
  /** holatga kirish / chiqish o‘tishi, s */
  rise: number;
  fall: number;
}

/** ★ so‘zlarning vaqt oraliqlari; juda yaqinlari bitta harakatga birlashadi. */
export function emphasisSpans(phones: TimedPhone[], words: WordInfo[]): [number, number][] {
  const spans: [number, number][] = [];
  words.forEach((w, i) => {
    if (w.emphasis <= 0) return;
    const own = phones.filter((p) => p.word === i);
    if (!own.length) return;
    const from = Math.min(...own.map((p) => p.start));
    const to = Math.max(...own.map((p) => p.end));
    const last = spans[spans.length - 1];
    if (last && from - last[1] < 0.4) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  });
  return spans;
}

/**
 * Eski avtomatik kadrlar almashtiriladi, qo‘lda qo‘shilgan yoki tahrirlanganlari
 * saqlanadi. Yangi to‘liq ro‘yxatni qaytaradi.
 */
export function autoKeyframes(
  base: Pose, keys: Keyframe[], phones: TimedPhone[], words: WordInfo[], duration: number,
): Keyframe[] {
  const manual = keys.filter((k) => !k.auto);
  if (!phones.length) return manual;
  const start = phones[0].start;
  const end = Math.max(...phones.map((p) => p.end));
  const outro = Math.max(0, Math.min(end - 0.25, duration - 0.6));

  const spans: Span[] = [
    { from: 0, to: Math.min(outro, Math.max(0.9, start + 0.6)), delta: SMILE, preset: 'tabassum', rise: 0.35, fall: 0.6 },
    { from: outro, to: Infinity, delta: SMILE, preset: 'tabassum', rise: 0.4, fall: 0 },
    ...emphasisSpans(phones, words).map(([from, to], n): Span => ({
      from: Math.max(0, from - 0.14),
      to: to + 0.04,
      delta: { browL: 0.55, browR: 0.55, browInner: 0.15, headNod: 0.34, headTilt: n % 2 ? -0.22 : 0.22 },
      preset: 'Urg‘u', rise: 0.18, fall: 0.32,
    })),
  ];

  // har bir chegarada bitta kadr: shu paytda faol barcha oraliqlar qo‘shiladi
  const cuts: { t: number; transition: number }[] = [];
  for (const s of spans) {
    cuts.push({ t: s.from, transition: s.rise });
    if (s.to < duration - 0.1) cuts.push({ t: s.to, transition: s.fall });
  }
  cuts.sort((a, b) => a.t - b.t || a.transition - b.transition);
  const merged: typeof cuts = [];
  for (const c of cuts) {
    const last = merged[merged.length - 1];
    if (last && c.t - last.t < 0.1) {
      last.t = c.t;
      last.transition = Math.min(last.transition, c.transition);
    } else merged.push({ ...c });
  }

  let id = manual.reduce((m, k) => Math.max(m, k.id), 0);
  const auto = merged.map(({ t, transition }): Keyframe => {
    const active = spans.filter((s) => t >= s.from - 1e-6 && t < s.to - 1e-6);
    const values = poseAt(t, base, manual);
    for (const s of active) {
      for (const p of PARAMS) {
        values[p.id] = Math.min(p.max, Math.max(p.min, values[p.id] + (s.delta[p.id] ?? 0)));
      }
    }
    const urged = active.find((s) => s.preset === 'Urg‘u');
    return {
      id: ++id, t: Math.round(t * 100) / 100, transition, values, auto: true,
      preset: urged ? urged.preset : active.length ? active[0].preset : 'oddiy',
    };
  });
  return [...manual, ...auto].sort((a, b) => a.t - b.t);
}
