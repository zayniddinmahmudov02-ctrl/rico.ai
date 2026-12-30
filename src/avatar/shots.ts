/**
 * Montaj rejasi: taqdimotchi bo‘laklari (4–8 s), orasida narx, daraja yoki sayt
 * yozilgan grafik kadrlar. Toza funksiyalar.
 */
import type { EmotionId, Keyframe, Word } from '../core/types';

export type FactKind = 'narx' | 'chegirma' | 'daraja' | 'sayt' | 'telegram' | 'telefon';

export interface Fact {
  kind: FactKind;
  value: string;
}

export const FACT_LABEL: Record<FactKind, string> = {
  narx: 'Narxi', chegirma: 'Chegirma', daraja: 'Daraja', sayt: 'Saytimiz', telegram: 'Telegram', telefon: 'Telefon',
};

const SPACE = '[ \\u00a0\\u202f]';
/** 1 000 000 · 500.000 · 1,5 */
const NUMBER = `\\d{1,3}(?:(?:${SPACE}|[.,])\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?`;
const BIG = `(?:ming|mln\\.?|million|milliard|mlrd\\.?)`;
const CURRENCY = `(?:so['‘’ʻʼ\`´]m|sum(?![a-z])|сум|\\$|dollar|USD|evro|yevro|€)`;

const PATTERNS: [FactKind, RegExp][] = [
  ['narx', new RegExp(`(?:\\$${SPACE}?(?:${NUMBER}))|(?:(?:${NUMBER})${SPACE}*(?:${BIG}${SPACE}*)?${CURRENCY})`, 'giu')],
  ['chegirma', new RegExp(`(?:\\d{1,3}${SPACE}?%|\\d{1,3}${SPACE}foiz)`, 'giu')],
  ['daraja', /\b(?:[ABC][12](?![\w])|IELTS\s?\d(?:\.\d)?)/g],
  ['sayt', /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:uz|com|ru|org|net|io|app|me|edu)\b(?:\/[\w./-]*[\w/])?/giu],
  ['telegram', /(?<![\w.])@[a-z]\w{3,31}/giu],
  ['telefon', /\+998[\s()-]*\d{2}[\s()-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g],
];

/** Gapdagi ko‘rsatishga arziydigan ma’lumotlar, muhimligi bo‘yicha. */
export function findFacts(text: string): Fact[] {
  return PATTERNS.flatMap(([kind, pattern]) => [...text.matchAll(pattern)].map((m) => ({ kind, value: m[0].trim() })));
}

/** Modelning bitta bo‘lagidagi eng uzun ovoz (server chegarasi 8,2 s, boshi-oxiri jimligi bilan). */
export const MAX_VOICE = 7.2;
const MAX_SLIDE = 6;

/** Gap yoki uning bo‘lagi; vaqtlar sahna ovozi boshidan, soniya. */
export interface Piece {
  from: number;
  to: number;
  text: string;
  /** keyingi bo‘lakkacha jimlik */
  pause: number;
  words: Word[];
  emotion?: EmotionId;
}

export interface Shot {
  from: number;
  to: number;
  pause: number;
  /** null — taqdimotchi; aks holda grafik kadrdagi ma’lumotlar */
  slide: Fact[] | null;
  emotion: EmotionId;
  text: string;
}

/** Uzun gapni so‘z chegarasidan bo‘ladi: avval tinish belgisi, o‘rtaga yaqin joy. */
export function splitLong(piece: Piece, max = MAX_VOICE): Piece[] {
  const { words } = piece;
  if (piece.to - piece.from <= max || words.length < 2) return [piece];
  const middle = (piece.from + piece.to) / 2;
  const score = (i: number) => Math.abs(words[i].start - middle) - (/[,;:—–]$/.test(words[i - 1].text) ? 1.5 : 0);
  let at = 1;
  for (let i = 2; i < words.length; i++) if (score(i) < score(at)) at = i;
  const part = (list: Word[], from: number, to: number, pause: number): Piece => ({
    ...piece, from, to, pause, words: list, text: list.map((w) => w.text).join(' '),
  });
  const head = part(words.slice(0, at), piece.from, words[at - 1].end, Math.max(0, words[at].start - words[at - 1].end));
  const tail = part(words.slice(at), words[at].start, piece.to, piece.pause);
  return [...splitLong(head, max), ...splitLong(tail, max)];
}

export interface PlanOptions {
  /** videoning birinchi kadri: doim taqdimotchi */
  first: boolean;
  /** grafik kadrlar yoqilgan */
  slides: boolean;
}

/** Sahna gaplari → kadrlar. */
export function planShots(pieces: Piece[], { first, slides }: PlanOptions): Shot[] {
  const shots: Shot[] = [];
  for (const piece of pieces.flatMap((p) => splitLong(p))) {
    const facts = slides ? findFacts(piece.text) : [];
    const slide = facts.length && (shots.length > 0 || !first) ? facts : null;
    const last = shots.at(-1);
    if (last && !!last.slide === !!slide && piece.to - last.from <= (slide ? MAX_SLIDE : MAX_VOICE)
      && (!slide || last.slide!.length + slide.length <= 3)) {
      last.to = piece.to;
      last.pause = piece.pause;
      last.text = `${last.text} ${piece.text}`;
      if (slide) last.slide = [...last.slide!, ...slide];
      continue;
    }
    shots.push({ from: piece.from, to: piece.to, pause: piece.pause, slide, emotion: piece.emotion ?? 'neytral', text: piece.text });
  }
  return shots;
}

/** Yuz ifodasi → modelga beriladigan tavsif (inglizcha; «blink» so‘zi ko‘zni yumdirib qo‘yadi). */
const FEELING: Partial<Record<EmotionId, string>> = {
  tabassum: 'with a warm friendly smile', quvonch: 'with a happy, cheerful smile', kulgi: 'laughing lightly and smiling',
  hayajon: 'enthusiastic and energetic, eyebrows raised', hayrat: 'looking pleasantly surprised, eyebrows raised',
  lol: 'looking amazed, eyebrows raised', qiziqish: 'curious and engaged, head slightly tilted', savol: 'asking a question, eyebrows slightly raised',
  ishonch: 'confident and calm, small nods', jiddiy: 'serious and sincere', ogohlantirish: 'serious and emphatic, small nods',
  taklif: 'inviting, with a warm smile and a small nod', samimiyat: 'sincere and warm', minnatdor: 'grateful, with a gentle smile and a nod',
  faxr: 'proud, chin slightly raised, smiling', oylash: 'thoughtful', hamdardlik: 'caring and gentle', gamgin: 'slightly sad and quiet',
  osoyishta: 'calm and relaxed', qatiyat: 'determined and firm, small nods', tantana: 'joyful and triumphant, smiling broadly',
};

export function promptFor(emotion: EmotionId, opening: boolean): string {
  return 'A person is speaking directly to the camera, eyes open and looking at the viewer, with natural head and shoulder movements, '
    + `${FEELING[emotion] ?? 'with a calm friendly expression'}${opening ? ', starting with a slight smile' : ''}. Static camera.`;
}

/** shot o‘lchami: navbatma-navbat o‘rta va yaqin reja, har birida sekin 3–4% zoom */
const FRAMES = {
  wide: { from: 1, to: 1.035 },
  close: { from: 1.12, to: 1.165 },
  slide: { from: 1, to: 1.045 },
};

/** `focus` — yaqinlashishda joyida qoladigan nuqta (yuz), kadr ulushida */
export function frameKeys(kind: keyof typeof FRAMES, duration: number, focus = { x: 0.5, y: 0.5 }): Keyframe[] {
  const { from, to } = FRAMES[kind];
  const key = (at: number, scale: number): Keyframe => ({
    at, x: (0.5 - focus.x) * (scale - 1), y: (0.5 - focus.y) * (scale - 1), scale, rotation: 0, opacity: 1, strength: 1, ease: 'linear',
  });
  return [key(0, from), key(duration, to)];
}
