/** Subtitr: so‘zlarni ekranlarga guruhlash, tahrirlash, SRT. Toza funksiyalar. */
import { anchorAt, place, placeCues, type PlacedCue } from '../core/timeline';
import { uid, type Cue, type Project, type Word } from '../core/types';

export interface GroupOptions {
  maxChars: number;
  maxWords: number;
  /** shundan uzun pauza yangi ekran boshlaydi */
  maxGap: number;
}

const NUMBER_WORD = /^(bir|ikki|uch|to['‘’ʻʼ`´]rt|besh|olti|yetti|sakkiz|to['‘’ʻʼ`´]qqiz|o['‘’ʻʼ`´]n|yigirma|o['‘’ʻʼ`´]ttiz|qirq|ellik|oltmish|yetmish|sakson|to['‘’ʻʼ`´]qson|yuz|ming|million|milliard|yarim)$/i;
const AMOUNT = /^(ming|mln\.?|million|milliard|mlrd\.?|so['‘’ʻʼ`´]m|sum|сум|dollar|usd|evro|yevro|foiz|%|\$|€)/i;

/** Ikki so‘z bir ekranda va bir qatorda qolishi shartmi: «1 000 000 so‘m», «+998 90 123», «IELTS 7». */
export function sticks(a: string, b: string): boolean {
  if (/[.!?…;:]$/.test(a)) return false;
  const numeric = /\d$/.test(a) || NUMBER_WORD.test(a);
  if (/\d$/.test(a) && /^\d{2,3}(?!\d)/.test(b)) return true;
  if (numeric && (AMOUNT.test(b) || /^\d{2,3}[-–]/.test(b))) return true;
  if (numeric && NUMBER_WORD.test(b) && /^(ming|million|milliard|yuz)/i.test(b)) return true;
  if (/^(ming|mln\.?|million|milliard|mlrd\.?)$/i.test(a) && (AMOUNT.test(b) || NUMBER_WORD.test(b))) return true;
  return a === '$' || /^IELTS$/i.test(a) || (/^\+\d+$/.test(a) && /^\d/.test(b));
}

export interface Unit extends Word {
  /** nechta so‘zdan */
  parts: number;
}

/** Ajralmaydigan so‘zlarni bitta bo‘lakka birlashtiradi. */
export function glue(words: readonly Word[]): Unit[] {
  const units: Unit[] = [];
  words.forEach((word, i) => {
    const last = units.at(-1);
    if (last && sticks(words[i - 1].text, word.text)) {
      last.text = `${last.text} ${word.text}`;
      last.end = word.end;
      last.parts++;
    } else units.push({ ...word, parts: 1 });
  });
  return units;
}

/** bog‘lovchi bilan tugagan ekran o‘qishga noqulay */
const DANGLING = /^(va|yoki|hamda|lekin|ammo|chunki|agar|bu|shu)$/i;

/** Bitta uzluksiz bo‘lakni ekranlarga bo‘lish: yakka so‘z qolmasin, verguldan bo‘linsin. */
function split(units: Unit[], o: GroupOptions): Unit[][] {
  const n = units.length;
  const cost = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(0);
  cost[0] = 0;
  const single = n === 1 && units[0].parts === 1;
  for (let end = 1; end <= n; end++) {
    let chars = -1;
    let count = 0;
    for (let start = end - 1; start >= 0; start--) {
      chars += units[start].text.length + 1;
      count += units[start].parts;
      const one = end - start === 1;
      if (!one && (chars > o.maxChars * 1.15 || count > o.maxWords)) break;
      let value = 1 + 2 * ((o.maxChars * 0.7 - chars) / o.maxChars) ** 2;
      if (chars > o.maxChars && !one) value += 4;
      if (one && units[start].parts === 1 && !single) value += 9;
      const last = units[end - 1].text;
      if (/[,;:—–]$/.test(last)) value -= 0.7;
      if (end < n && DANGLING.test(last)) value += 1;
      if (cost[start] + value < cost[end]) [cost[end], from[end]] = [cost[start] + value, start];
    }
  }
  const out: Unit[][] = [];
  for (let end = n; end > 0; end = from[end]) out.unshift(units.slice(from[end], end));
  return out;
}

export function groupWords(words: Word[], o: GroupOptions = { maxChars: 30, maxWords: 5, maxGap: 0.6 }): Word[][] {
  const runs: Unit[][] = [];
  const units = glue(words);
  for (const unit of units) {
    const last = runs.at(-1)?.at(-1);
    if (!last || unit.start - last.end > o.maxGap || /[.!?…]["»”]?$/.test(last.text)) runs.push([unit]);
    else runs.at(-1)!.push(unit);
  }
  let at = 0;
  return runs.flatMap((run) => split(run, o)).map((group) => {
    const count = group.reduce((n, u) => n + u.parts, 0);
    return words.slice(at, (at += count));
  });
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
