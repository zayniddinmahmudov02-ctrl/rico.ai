/**
 * Emotsiyalar: yuz ifodasi qiymatlari, ovoz ohangi va vaqt bo‘yicha o‘zgarishi.
 * Faqat toza funksiyalar — ko‘rish va eksport bir xil natija oladi.
 */
import type { EmotionId, Mood } from '../core/types';
import data from './emotions.json';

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
  /** matndagi [belgi] sifatida tushuniladigan boshqa nomlar */
  aliases: string[];
  /** ovoz ohangi: Gapiring roli/uslubi; berilmasa loyihaning «O‘qish uslubi» */
  manner?: string;
  /** matn boshiga qo‘shiladigan tovush */
  sound?: '[laugh]' | '[sigh]' | '[breath]' | '[pause]';
}

/** emotions.json dagi guruh va nomlar → ifoda maydonlari */
const FIELDS: Record<string, Record<string, keyof Expression>> = {
  qosh: { ichki: 'browInner', tashqi: 'browOuter', chimirish: 'knit', bir: 'skew' },
  qovoq: { katta: 'eyeWide', qisish: 'squint', tushgan: 'droop', koz_qisish: 'wink' },
  lab: {
    chet: 'smile', qiyshiq: 'smirk', ochiq: 'open', tish: 'teeth', keng: 'wide', dumaloq: 'round',
    qisish: 'press', burishtirish: 'pout', yuqori: 'sneer',
  },
  bosh: { egish: 'pitch', burish: 'yaw', ogish: 'roll' },
  nigoh: { x: 'gazeX', y: 'gazeY' },
};
const SINGLE: Record<string, keyof Expression> = { yonoq: 'cheek', burun: 'nose', kulgi: 'laugh' };

interface Entry {
  nom: string;
  taxallus?: string[];
  uslub?: string;
  tovush?: string;
  [group: string]: unknown;
}

export const EMOTIONS: readonly Emotion[] = Object.entries(data as unknown as Record<string, Entry>).map(([id, e]) => {
  const face: Partial<Expression> = {};
  for (const [group, names] of Object.entries(FIELDS)) {
    for (const [name, value] of Object.entries((e[group] ?? {}) as Record<string, number>)) face[names[name]] = value;
  }
  for (const [name, key] of Object.entries(SINGLE)) if (typeof e[name] === 'number') face[key] = e[name];
  return {
    id: id as EmotionId, label: e.nom, face, aliases: e.taxallus ?? [],
    ...(e.uslub ? { manner: e.uslub } : {}), ...(e.tovush ? { sound: e.tovush as Emotion['sound'] } : {}),
  };
});

const BY_ID = new Map<string, Emotion>(EMOTIONS.map((e) => [e.id, e]));
export const emotion = (id: string | undefined): Emotion => BY_ID.get(id ?? '') ?? EMOTIONS[0];

/** solishtirish uchun: kichik harf, apostroflarsiz */
const plain = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ'`\s-]/g, '');
const BY_NAME = new Map<string, EmotionId>(EMOTIONS.flatMap((e) => [e.id, e.label, ...e.aliases].map((name): [string, EmotionId] => [plain(name), e.id])));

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
/** ifoda gapdan shuncha oldin boshlanadi, soniya */
export const AHEAD = 0.2;
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const KEYS = Object.keys(neutral()) as (keyof Expression)[];

/** t paytidagi ifoda. `moods` vaqt bo‘yicha tartiblangan, `at` — t bilan bir xil o‘lchovda. */
export function expressionAt(moods: readonly Mood[] | undefined, t: number): Expression {
  const out = neutral();
  if (!moods?.length) return out;
  let i = -1;
  // har o‘tish oldingisi yetib kelgan joydan boshlanadi: gap qisqa bo‘lsa ham sakrash yo‘q
  while (i + 1 < moods.length && moods[i + 1].at - AHEAD <= t + 1e-6) {
    const { emotion: id, at, strength = 1 } = moods[++i];
    const face = emotion(id).face;
    const next = i + 1 < moods.length ? moods[i + 1].at - AHEAD : Infinity;
    const k = smooth((Math.min(t, next) - at + AHEAD) / BLEND);
    for (const key of KEYS) out[key] += ((face[key] ?? 0) * strength - out[key]) * k;
  }
  if (i < 0) return out;
  const now = moods[i];
  const since = t - now.at;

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
    const phase = Math.max(0, since) % 2.6;
    out.wink *= smooth((phase - 0.35) / 0.12) * (1 - smooth((phase - 0.75) / 0.15));
  }
  if (now.emotion === 'uyqu') out.droop = Math.min(0.95, out.droop + 0.27 * Math.max(0, Math.sin(t * 1.9)) ** 4);
  if (now.emotion === 'oylash') out.gazeX *= Math.cos(Math.max(0, since) * 1.1);
  return out;
}

/**
 * Qosh faqat hayrat, savol va urg‘uda ko‘tariladi (src/talk/acting.ts). Ifodadan
 * chimirilish va pastga tushish qoladi; g‘amgin yuzdagi ichki uch ham — biroz.
 */
export function calmBrows(face: Expression): Expression {
  return {
    ...face,
    browInner: face.smile < 0 ? Math.min(0.35, face.browInner) : Math.min(0, face.browInner),
    browOuter: Math.min(0, face.browOuter),
    skew: 0,
  };
}
