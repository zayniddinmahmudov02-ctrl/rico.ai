/**
 * Emotsiyalar: yuz ifodasi qiymatlari, ovoz ohangi va vaqt bo‘yicha o‘zgarishi.
 * Faqat toza funksiyalar — ko‘rish va eksport bir xil natija oladi.
 */
import type { EmotionId, Mood } from '../core/types';

export interface Expression {
  /** tabassum (+) yoki labning pastga tushishi (−), −1…1 */
  smile: number;
  /** bir tomonlama tabassum: + rasmdagi o‘ng burchak, − chap */
  smirk: number;
  /** jag‘ning qo‘shimcha ochilishi, og‘iz kengligi ulushida */
  open: number;
  /** tish ko‘rinishi uchun lablar orasi */
  teeth: number;
  wide: number;
  round: number;
  /** lab qisilishi 0…1 */
  press: number;
  /** iyak tortilib pastki lab ko‘tarilishi 0…1 */
  pout: number;
  /** qoshning ichki va tashqi uchi, −1…1 */
  browInner: number;
  browOuter: number;
  /** chimirilish 0…1 */
  knit: number;
  /** bir qosh baland: + rasmdagi chap qosh */
  skew: number;
  /** ko‘z kattalashishi, pastki qovoq ko‘tarilishi, yuqori qovoq tushishi, 0…1 */
  eyeWide: number;
  squint: number;
  droop: number;
  /** bitta ko‘z qisish 0…1 */
  wink: number;
  /** yonoq ko‘tarilishi, burun jiyrilishi, yuqori lab ko‘tarilishi, 0…1 */
  cheek: number;
  nose: number;
  sneer: number;
  /** bosh, gradus */
  pitch: number;
  yaw: number;
  roll: number;
  /** nigoh, −1…1 */
  gazeX: number;
  gazeY: number;
  /** kulgi silkinishi 0…1 */
  laugh: number;
}

export const neutral = (): Expression => ({
  smile: 0, smirk: 0, open: 0, teeth: 0, wide: 0, round: 0, press: 0, pout: 0,
  browInner: 0, browOuter: 0, knit: 0, skew: 0, eyeWide: 0, squint: 0, droop: 0, wink: 0,
  cheek: 0, nose: 0, sneer: 0, pitch: 0, yaw: 0, roll: 0, gazeX: 0, gazeY: 0, laugh: 0,
});

export interface Emotion {
  id: EmotionId;
  label: string;
  face: Partial<Expression>;
  /** ovoz ohangi: Gapiring roli/uslubi; berilmasa loyihaning «O‘qish uslubi» */
  manner?: string;
  /** matn boshiga qo‘shiladigan tovush */
  sound?: '[laugh]' | '[sigh]' | '[breath]' | '[pause]';
}

export const EMOTIONS: readonly Emotion[] = [
  { id: 'neytral', label: 'Xotirjam', face: {} },
  { id: 'tabassum', label: 'Tabassum', manner: 'assistant/warm', face: { smile: 1, wide: 0.3, squint: 0.35, cheek: 0.75 } },
  { id: 'quvonch', label: 'Quvonch', manner: 'assistant/cheerful', face: { smile: 1.3, wide: 0.4, teeth: 0.12, squint: 0.5, cheek: 1, browOuter: 0.3, browInner: 0.2 } },
  { id: 'kulgi', label: 'Kulgi', manner: 'assistant/cheerful', sound: '[laugh]', face: { smile: 1.3, wide: 0.45, teeth: 0.1, open: 0.04, squint: 0.85, cheek: 1.1, laugh: 1, pitch: -2.5, roll: 2 } },
  { id: 'hayrat', label: 'Hayrat', manner: 'emotional/curious', face: { open: 0.11, round: 0.3, browInner: 0.85, browOuter: 0.95, eyeWide: 0.85, pitch: -2 } },
  { id: 'lol', label: 'Lol qolish', manner: 'emotional/curious', sound: '[breath]', face: { open: 0.2, round: 0.55, browInner: 1, browOuter: 1, eyeWide: 1, pitch: -3 } },
  { id: 'qiziqish', label: 'Qiziqish', manner: 'emotional/curious', face: { smile: 0.2, browOuter: 0.35, skew: 0.55, eyeWide: 0.35, roll: 5, pitch: 1.5 } },
  { id: 'hayajon', label: 'Hayajon', manner: 'emotional/hurried', face: { smile: 1.1, wide: 0.3, teeth: 0.1, open: 0.03, browInner: 0.6, browOuter: 0.7, eyeWide: 0.7, cheek: 0.6 } },
  { id: 'mehr', label: 'Mehr', manner: 'assistant/soothing', face: { smile: 0.55, droop: 0.22, squint: 0.3, cheek: 0.4, browInner: 0.25, roll: 5, pitch: 1.5 } },
  { id: 'faxr', label: 'Faxr', manner: 'assistant_formal/warm', face: { smile: 0.45, pitch: -5, droop: 0.15, browOuter: 0.2, press: 0.15 } },
  { id: 'uyalish', label: 'Uyalish', manner: 'assistant/calm', face: { smile: 0.4, press: 0.25, droop: 0.4, gazeX: -0.7, gazeY: 0.8, pitch: 6, yaw: -5, roll: 4, browInner: 0.3 } },
  { id: 'ishonch', label: 'Ishonch', manner: 'operator/persuasive', face: { smile: 0.3, smirk: 0.3, browOuter: 0.15, squint: 0.2, pitch: -2 } },
  { id: 'jiddiy', label: 'Jiddiy', manner: 'assistant_formal/serious', face: { smile: -0.15, knit: 0.35, press: 0.2, droop: 0.05 } },
  { id: 'oylash', label: 'O‘ylanish', manner: 'assistant/calm', sound: '[pause]', face: { smirk: -0.35, press: 0.35, skew: 0.5, knit: 0.2, gazeX: 0.8, gazeY: -0.8, roll: -5, yaw: 4 } },
  { id: 'shubha', label: 'Shubha', manner: 'emotional/sceptical', face: { smirk: 0.55, smile: -0.2, skew: 0.9, squint: 0.4, press: 0.2, yaw: -5, roll: -3, gazeX: 0.4 } },
  { id: 'tushunmaslik', label: 'Tushunmaslik', manner: 'emotional/confused', face: { smile: -0.25, skew: -0.7, knit: 0.45, browInner: 0.3, squint: 0.2, roll: 7, round: 0.2 } },
  { id: 'xavotir', label: 'Xavotir', manner: 'emotional/worried', face: { smile: -0.5, browInner: 1.15, browOuter: -0.25, knit: 0.45, eyeWide: 0.35, press: 0.3, pitch: 2 } },
  { id: 'qorquv', label: 'Qo‘rquv', manner: 'emotional/worried', sound: '[breath]', face: { smile: -0.6, wide: 0.9, open: 0.085, browInner: 1.2, browOuter: 0.45, knit: 0.3, eyeWide: 1, pitch: -1 } },
  { id: 'gamgin', label: 'G‘amgin', manner: 'emotional/upset', sound: '[sigh]', face: { smile: -0.75, pout: 0.35, browInner: 0.85, browOuter: -0.45, droop: 0.3, pitch: 5, gazeY: 0.6 } },
  { id: 'xafa', label: 'Xafa', manner: 'emotional/upset', face: { smile: -0.55, pout: 0.9, browInner: 0.55, browOuter: -0.25, knit: 0.25, droop: 0.15, yaw: -6, pitch: 3, gazeX: -0.6 } },
  { id: 'jahl', label: 'Jahl', manner: 'emotional/angry', face: { smile: -0.45, teeth: 0.03, sneer: 0.45, knit: 1, browInner: -0.9, browOuter: 0.3, eyeWide: 0.25, squint: 0.35, nose: 0.55, pitch: 3 } },
  { id: 'asabiylik', label: 'Asabiylik', manner: 'emotional/irritated', face: { smile: -0.3, press: 0.7, knit: 0.65, browInner: -0.5, squint: 0.45, nose: 0.2, yaw: 3 } },
  { id: 'jirkanish', label: 'Jirkanish', manner: 'emotional/irritated', face: { smile: -0.4, sneer: 0.9, nose: 1, teeth: 0.02, knit: 0.55, browInner: -0.4, squint: 0.6, yaw: -6, pitch: -2 } },
  { id: 'charchoq', label: 'Charchoq', manner: 'emotional/tired', sound: '[sigh]', face: { smile: -0.25, droop: 0.45, browInner: 0.3, browOuter: -0.35, pitch: 4, roll: 3 } },
  { id: 'uyqu', label: 'Uyquchan', manner: 'emotional/tired', face: { droop: 0.68, browInner: 0.35, open: 0.015, pitch: 6, roll: 6 } },
  { id: 'kozqisish', label: 'Ko‘z qisish', manner: 'emotional/joking', face: { smile: 1, wide: 0.25, smirk: 0.55, teeth: 0.11, wink: 1, cheek: 0.7, roll: -4 } },
  { id: 'kinoya', label: 'Kinoya', manner: 'emotional/joking', face: { smirk: 1.25, smile: 0.15, droop: 0.28, skew: 0.65, pitch: -2, yaw: 4 } },
  { id: 'minnatdor', label: 'Minnatdorlik', manner: 'emotional/grateful', face: { smile: 1, wide: 0.2, browInner: 0.55, squint: 0.35, cheek: 0.8, pitch: 3 } },
  { id: 'osoyishta', label: 'Osoyishta', manner: 'emotional/calm', face: { smile: 0.2, droop: 0.12 } },
];

const BY_ID = new Map<string, Emotion>(EMOTIONS.map((e) => [e.id, e]));
export const emotion = (id: string | undefined): Emotion => BY_ID.get(id ?? '') ?? EMOTIONS[0];

/** solishtirish uchun: kichik harf, apostroflarsiz */
const plain = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ'`\s-]/g, '');
const BY_NAME = new Map<string, EmotionId>(EMOTIONS.flatMap((e) => [[plain(e.id), e.id], [plain(e.label), e.id]] as [string, EmotionId][]));

/**
 * «[hayrat] Voy!» → { emotion: 'hayrat', text: 'Voy!' }. Noma’lum qavslar
 * (masalan [laugh]) matnda qoladi — ularni ovoz modeli o‘zi tushunadi.
 */
export function takeMoodTag(text: string): { emotion: EmotionId | null; text: string } {
  let found: EmotionId | null = null;
  const rest = text.replace(/\[([^\]\n]{2,24})\]/g, (all, name: string) => {
    const id = BY_NAME.get(plain(name));
    if (!id) return all;
    found ??= id;
    return ' ';
  });
  return { emotion: found, text: rest.replace(/\s+/g, ' ').trim() };
}

/** bir ifodadan ikkinchisiga o‘tish vaqti, soniya */
const BLEND = 0.35;
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const KEYS = Object.keys(neutral()) as (keyof Expression)[];

/** Klip ichidagi t (manba vaqti) paytidagi ifoda. `moods` vaqt bo‘yicha tartiblangan. */
export function expressionAt(moods: readonly Mood[] | undefined, t: number): Expression {
  const out = neutral();
  if (!moods?.length) return out;
  let i = -1;
  while (i + 1 < moods.length && moods[i + 1].at <= t + 1e-6) i++;
  if (i < 0) return out;
  const now = emotion(moods[i].emotion);
  const before = i > 0 ? emotion(moods[i - 1].emotion).face : {};
  const since = t - moods[i].at;
  // hayrat va qo‘rquv tez paydo bo‘ladi
  const quick = now.id === 'hayrat' || now.id === 'lol' || now.id === 'qorquv';
  const k = smooth(since / (quick ? 0.18 : BLEND));
  for (const key of KEYS) out[key] = (before[key] ?? 0) + ((now.face[key] ?? 0) - (before[key] ?? 0)) * k;

  // jonlilik: ifoda bir xil kuchda qotib turmaydi
  const sway = 1 + 0.07 * Math.sin(t * 2.3) + 0.04 * Math.sin(t * 5.1 + 1);
  for (const key of ['smile', 'browInner', 'browOuter', 'squint', 'cheek'] as const) out[key] *= sway;

  if (out.laugh) {
    const beat = Math.sin(2 * Math.PI * 4.2 * t);
    out.open += out.laugh * 0.06 * Math.max(0, beat);
    out.pitch += out.laugh * 1.2 * beat;
  }
  if (out.wink) {
    // har 2,6 soniyada bir marta
    const phase = since % 2.6;
    out.wink *= smooth((phase - 0.35) / 0.12) * (1 - smooth((phase - 0.75) / 0.15));
  }
  if (now.id === 'uyqu') out.droop = Math.min(0.95, out.droop + 0.27 * Math.max(0, Math.sin(t * 1.9)) ** 4);
  if (now.id === 'oylash') out.gazeX *= Math.cos(since * 1.1);
  return out;
}
