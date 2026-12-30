/**
 * Avtomatik emotsiya: matn gaplarga bo‘linadi, har gapga tinish belgisi,
 * kalit so‘zlar (src/face/emotions.json) va gapning o‘rniga qarab bitta emotsiya
 * va kuch beriladi. Faqat toza funksiyalar.
 */
import type { Placed, PlacedCue } from '../core/timeline';
import type { EmotionId, Mood, Word } from '../core/types';
import data from '../face/emotions.json';

export interface Spoken {
  text: string;
  start: number;
  end: number;
  words: Word[];
}

/** So‘zlar → gaplar (. ! ? … bo‘yicha). */
export function sentencesOf(words: readonly Word[]): Spoken[] {
  const out: Spoken[] = [];
  let part: Word[] = [];
  words.forEach((w, i) => {
    part.push(w);
    if (!/[.!?…]["»”)]*$/.test(w.text) && i < words.length - 1) return;
    out.push({ text: part.map((x) => x.text).join(' '), start: part[0].start, end: w.end, words: part });
    part = [];
  });
  return out;
}

/** bir gapda bir nechtasi topilsa, shu tartibda birinchisi olinadi */
const PRIORITY: EmotionId[] = [
  'ogohlantirish', 'quvonch', 'minnatdor', 'tantana', 'hayrat', 'hayajon', 'kulgi', 'xafa', 'hamdardlik',
  'xavotir', 'shubha', 'faxr', 'qatiyat', 'ishonch', 'oylash', 'jiddiy', 'samimiyat', 'taklif', 'qiziqish',
];
/** gapning o‘rnidan (birinchi, oxirgi) ustun turadigan kuchli belgilar */
const STRONG = new Set<EmotionId>([
  'ogohlantirish', 'quvonch', 'minnatdor', 'tantana', 'hayrat', 'hayajon', 'kulgi', 'xafa', 'hamdardlik', 'xavotir', 'shubha',
]);
/** ma’lumot so‘raydigan savol so‘zlari; qolgan savollar — qiziqish */
const ASKING = /^(nega|nima|nimaga|qachon|qayer|qani$|qancha|kim$|qaysi|qanday|necha|qalay)/;
/** «200 000 so‘m», «50%» — narx */
const PRICE = /\d[\d\s.,]*(so'm|sum\b|dollar|\$|€|%)|[$€]\s?\d/;

const plain = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ`´]/g, "'");
const tokens = (s: string) => plain(s).match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]*)*/gu) ?? [];

const LEXICON = PRIORITY.map((id) => [id, (data as unknown as Record<string, { sozlar?: string[] }>)[id]?.sozlar ?? []] as const);

/** `kalit*` — so‘z boshi, probelli — ibora, qolgani — aynan so‘z. */
function found(words: string[], line: string, key: string): boolean {
  const stem = key.endsWith('*');
  const k = stem ? key.slice(0, -1) : key;
  if (k.includes(' ')) return line.includes(stem ? ` ${k}` : ` ${k} `);
  return words.some((w) => (stem ? w.startsWith(k) : w === k));
}

/** Matndagi kalit so‘zlar bildiradigan emotsiyalar, ustunlik tartibida. */
export function keywordEmotions(text: string): EmotionId[] {
  const words = tokens(text);
  const line = ` ${words.join(' ')} `;
  return LEXICON
    .filter(([id, keys]) => keys.some((k) => found(words, line, k)) || (id === 'hayrat' && PRICE.test(plain(text))))
    .map(([id]) => id);
}

export interface Choice {
  emotion: EmotionId;
  /** 0…1 */
  strength: number;
  /** bosh irg‘ash bilan */
  nod?: boolean;
}

/** Butun videoning gaplari → har biriga emotsiya. */
export function chooseMoods(texts: readonly string[]): Choice[] {
  return texts.map((text, i) => {
    const hits = keywordEmotions(text);
    const strong = hits.some((h) => STRONG.has(h));
    const last = texts.length > 1 && i === texts.length - 1;
    let choice: Choice;
    if (hits[0] === 'ogohlantirish') choice = { emotion: 'ogohlantirish', strength: 0.6 };
    else if (/\?[\s"»”)’']*$/.test(text)) {
      const asking = tokens(text).some((w) => ASKING.test(w));
      choice = { emotion: hits.includes('shubha') ? 'shubha' : asking ? 'savol' : 'qiziqish', strength: 0.55 };
    } else if (last && (hits.includes('taklif') || !strong)) choice = { emotion: 'tabassum', strength: 0.6, nod: true };
    else if (i === 0 && !strong) choice = { emotion: 'tabassum', strength: 0.5 };
    else if (hits.length) choice = { emotion: hits[0], strength: hits.length > 1 ? 0.65 : 0.55 };
    else if (text.includes('!')) choice = { emotion: 'hayajon', strength: 0.45 };
    else choice = { emotion: 'neytral', strength: 0.4 };
    if (text.includes('!')) choice.strength = Math.round(Math.min(0.75, choice.strength + 0.05) * 100) / 100;
    return choice;
  });
}

export interface TimedMood extends Mood {
  /** vaqt chizig‘i vaqti */
  t: number;
  clip: string;
}

/**
 * Butun vaqt chizig‘ining emotsiyalari. Klipda `mood` berilgan bo‘lsa — o‘sha,
 * bo‘lmasa subtitr gaplaridan avtomatik.
 */
export function timelineMoods(placed: readonly Placed[], cues: readonly PlacedCue[]): TimedMood[] {
  const sentences = sentencesOf(cues.flatMap((c) => c.words));
  const auto = chooseMoods(sentences.map((s) => s.text));
  const hostOf = (t: number) => placed.findLast((p) => t >= p.start - 1e-3) ?? placed[0];
  return placed.flatMap((p) => {
    const { clip } = p;
    let list: TimedMood[];
    if (clip.mood) {
      const inside = clip.mood.filter((m) => m.at < clip.in + clip.duration);
      // klip boshidan oldin boshlangan ifodalardan faqat oxirgisi amal qiladi
      const before = inside.findLast((m) => m.at <= clip.in);
      list = [...(before ? [before] : []), ...inside.filter((m) => m.at > clip.in)]
        .map((m) => ({ ...m, t: p.start + Math.max(0, m.at - clip.in), clip: clip.id }));
    } else {
      list = sentences.flatMap((s, i) => (hostOf(s.start) === p
        ? [{ ...auto[i], text: s.text, at: clip.in + s.start - p.start, t: s.start, clip: clip.id }] : []));
    }
    // nutqsiz klipga oldingi klipning ifodasi o‘tib qolmasin
    return list.length ? list : [{ t: p.start, at: clip.in, emotion: 'neytral' as const, strength: 0, clip: clip.id }];
  }).sort((a, b) => a.t - b.t);
}
