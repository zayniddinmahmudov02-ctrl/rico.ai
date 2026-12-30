/** Subtitr: so‘zlarni ekranlarga guruhlash, tahrirlash, SRT. Toza funksiyalar. */
import { anchorAt, place, placeCues, type PlacedCue } from '../core/timeline';
import { uid, type Cue, type Project, type Word } from '../core/types';

export interface GroupOptions {
  maxChars: number;
  maxWords: number;
  /** shundan uzun pauza yangi ekran boshlaydi */
  maxGap: number;
}

export function groupWords(words: Word[], o: GroupOptions = { maxChars: 30, maxWords: 5, maxGap: 0.6 }): Word[][] {
  const groups: Word[][] = [];
  let current: Word[] = [];
  let chars = 0;
  for (const word of words) {
    const last = current.at(-1);
    if (last && (
      word.start - last.end > o.maxGap
      || current.length >= o.maxWords
      || chars + 1 + word.text.length > o.maxChars
      || /[.!?…]$/.test(last.text)
    )) {
      groups.push(current);
      current = [];
      chars = 0;
    }
    chars += (current.length ? 1 : 0) + word.text.length;
    current.push(word);
  }
  if (current.length) groups.push(current);
  return groups;
}

/** Matnni [start, end] oralig‘iga so‘z uzunligiga mutanosib taqsimlaydi. */
export function distribute(text: string, start: number, end: number, weight: (w: string) => number = (w) => w.length + 1): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((s, w) => s + weight(w), 0);
  let t = start;
  return words.map((w) => {
    const length = ((end - start) * weight(w)) / total;
    const word = { text: w, start: t, end: t + length };
    t += length;
    return word;
  });
}

/** Tahrirlangan matn: so‘zlar soni o‘zgarmasa vaqtlar saqlanadi. */
export function retimeCue(cue: Cue, text: string): void {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) {
    cue.words = [];
    return;
  }
  if (words.length === cue.words.length) cue.words = cue.words.map((w, i) => ({ ...w, text: words[i] }));
  else cue.words = distribute(words.join(' '), cue.words[0].start, cue.words.at(-1)!.end);
}

const stamp = (t: number) => {
  const ms = Math.round(Math.max(0, t) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

export function toSrt(cues: PlacedCue[]): string {
  return cues.map((c, i) => {
    // keyingi subtitr bilan ustma-ust tushmasin
    const end = Math.min(c.end, cues[i + 1]?.start ?? Infinity);
    return `${i + 1}\n${stamp(c.start)} --> ${stamp(Math.max(c.start + 0.05, end))}\n${c.words.map((w) => w.text).join(' ')}\n`;
  }).join('\n');
}

export interface SrtEntry {
  start: number;
  end: number;
  text: string;
}

export function parseSrt(source: string): SrtEntry[] {
  const time = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
  const seconds = (m: RegExpMatchArray) => Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
  const out: SrtEntry[] = [];
  for (const block of source.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->').map((s) => s.match(time));
    if (!a || !b) continue;
    const text = lines.slice(at + 1).join(' ').replace(/<[^>]+>|\{\\[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    const start = seconds(a);
    const end = seconds(b);
    if (text && end > start) out.push({ start, end, text });
  }
  return out.sort((x, y) => x.start - y.start);
}

/** SRT yozuvlarini ostidagi klipga bog‘langan subtitrlarga aylantiradi. */
export function cuesFromSrt(project: Project, entries: SrtEntry[]): Cue[] {
  const placed = place(project.clips);
  return entries.map((e) => {
    const host = anchorAt(placed, e.start);
    // tezligi o‘zgargan klipda so‘z vaqtlari ham shunga moslab o‘giriladi
    const words = distribute(e.text, e.start, e.end).map((w) => {
      const [start, end] = [host.at(w.start), host.at(w.end)].sort((a, b) => a - b);
      return { text: w.text, start, end };
    });
    return { id: uid(), anchor: host.anchor, words };
  });
}

export const projectSrt = (project: Project) => toSrt(placeCues(project));
