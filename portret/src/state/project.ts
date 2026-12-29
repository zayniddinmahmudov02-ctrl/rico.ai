/** Loyihani JSON ko‘rinishida saqlash va tekshirib ochish. */
import { parseAd } from '../ad/settings';
import { makePose, PARAMS, type Keyframe, type Pose } from '../anim/pose';
import { defaultMotion, MOTION_ITEMS } from '../anim/motion';
import { TEMPLATE } from '../face/template';
import { parseTeeth } from '../mouth/settings';
import type { WordInfo } from '../speech/align';
import { VISEMES, type TimedPhone, type Viseme } from '../speech/visemes';
import { emptyState, type Asset, type ProjectState } from './store';

export function serialize(state: ProjectState): string {
  const points = Object.fromEntries(TEMPLATE.map((t, i) => {
    const p = state.points[i];
    return [t.id, p ? [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100] : null];
  }));
  return JSON.stringify({ app: 'rico-ai', version: 1, ...state, points });
}

const num = (v: unknown, fallback: number, min = -1e7, max = 1e7) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const pose = (v: Raw | undefined): Pose =>
  makePose(Object.fromEntries(PARAMS.map((p) => [p.id, num(v?.[p.id], 0, p.min, p.max)])) as Pose);

/** Faqat ichki (data:) manbalar qabul qilinadi — tashqi manzildan hech narsa yuklanmaydi. */
function asset(v: Raw | null | undefined, kind: 'image' | 'audio'): Asset | null {
  if (!v) return null;
  const ok = kind === 'image' ? /^data:image\/(png|jpeg|webp);base64,/ : /^data:(audio|video)\/[\w.+-]*;base64,/;
  if (typeof v.dataUrl !== 'string' || !ok.test(v.dataUrl)) throw new Error('Loyiha faylidagi rasm yoki ovoz yaroqsiz.');
  return { name: String(v.name ?? '').slice(0, 200), dataUrl: v.dataUrl };
}

export function parseProject(json: string): ProjectState {
  let raw: Raw;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Bu fayl JSON emas.');
  }
  if (raw?.app !== 'rico-ai' || raw.version !== 1) throw new Error('Bu rico-ai loyiha fayli emas.');

  const state = emptyState();
  state.image = asset(raw.image, 'image');
  state.audio = asset(raw.audio, 'audio');
  state.music = asset(raw.music, 'audio');
  state.ad = parseAd(raw.ad);
  if (state.image) {
    state.points = TEMPLATE.map((t) => {
      const p = raw.points?.[t.id];
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
        throw new Error(`Loyihada "${t.id}" nuqtasi yo‘q.`);
      }
      return { x: p[0], y: p[1] };
    });
  }
  state.text = typeof raw.text === 'string' ? raw.text.slice(0, 20000) : '';
  state.words = (Array.isArray(raw.words) ? raw.words : []).map((w: Raw): WordInfo => ({
    text: String(w?.text ?? ''), emphasis: num(w?.emphasis, 0, 0, 1),
    ...(w?.punct === ',' || w?.punct === '.' ? { punct: w.punct } : {}),
    ...(typeof w?.show === 'string' ? { show: w.show.slice(0, 40) } : {}),
  }));
  state.phones = (Array.isArray(raw.phones) ? raw.phones : [])
    .filter((p: Raw) => p && Object.hasOwn(VISEMES, p.viseme))
    .map((p: Raw, i: number): TimedPhone => {
      const start = num(p.start, 0, 0);
      return {
        id: i + 1, ch: String(p.ch ?? '').slice(0, 4), viseme: p.viseme as Viseme, start,
        end: num(p.end, start + 0.05, start + 0.001), word: Math.round(num(p.word, -1, -1)),
      };
    })
    .sort((a: TimedPhone, b: TimedPhone) => a.start - b.start);
  state.base = pose(raw.base);
  state.keyframes = (Array.isArray(raw.keyframes) ? raw.keyframes : []).map((k: Raw, i: number): Keyframe => ({
    id: i + 1, t: num(k?.t, 0, 0), preset: String(k?.preset ?? 'oddiy').slice(0, 30),
    values: pose(k?.values), transition: num(k?.transition, 0.3, 0, 5),
    ...(k?.auto === true ? { auto: true } : {}),
  }));
  const motion = defaultMotion();
  for (const m of MOTION_ITEMS) motion[m.id] = num(raw.motion?.[m.id], motion[m.id], 0, 2);
  state.motion = motion;
  state.framing = ['auto', 'cover', 'contain'].includes(raw.framing) ? raw.framing : 'auto';
  state.ring = num(raw.ring, 1.22, 1.08, 1.6);
  state.teeth = parseTeeth(raw.teeth);
  return state;
}
