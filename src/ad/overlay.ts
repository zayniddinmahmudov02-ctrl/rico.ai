/**
 * Reklama qatlami. Ko‘rish ham, eksport ham aynan shu funksiyani chaqiradi.
 * Barcha o‘lchamlar 1080×1920 da; chaqiruvchi canvas masshtabini o‘zi qo‘yadi,
 * shuning uchun qatorlarga bo‘linish ikkalasida bir xil chiqadi.
 */
import type { WordInfo } from '../speech/align';
import type { TimedPhone } from '../speech/visemes';
import { smooth } from '../anim/pose';
import { fontCss, type AdSettings, type Block } from './settings';

export const AD_W = 1080;
export const AD_H = 1920;

/**
 * Reels xavfsiz zonasi (kadr ulushi): yuqori 14%, pastki 35%, yonlar 6% —
 * reklama joylashtirish bo‘yicha keng tarqalgan tavsiya.
 */
export const SAFE = { top: 0.14, bottom: 0.35, side: 0.06 };

const MAX_TEXT = AD_W * (1 - 2 * SAFE.side) - 20;

export interface AdScene {
  ad: AdSettings;
  words: WordInfo[];
  phones: TimedPhone[];
  duration: number;
  /** tinch holatdagi iyak balandligi, kadr ulushida */
  chin: number;
}

// ---------- Subtitr ----------

interface CueWord {
  text: string;
  start: number;
  end: number;
  width: number;
}

export interface Cue {
  words: CueWord[];
  start: number;
  end: number;
}

/** So‘zlarni ekranda birga ko‘rinadigan qisqa qatorlarga bo‘ladi. */
export function captionCues(
  words: WordInfo[], phones: TimedPhone[], measure: (text: string) => number, space: number,
): Cue[] {
  const spans = words.map(() => ({ start: Infinity, end: -Infinity }));
  for (const p of phones) {
    const s = spans[p.word];
    if (!s) continue;
    s.start = Math.min(s.start, p.start);
    s.end = Math.max(s.end, p.end);
  }

  const list: (CueWord & { punct?: string })[] = [];
  words.forEach((w, i) => {
    const { start, end } = spans[i];
    if (end <= start) return;
    const text = w.show ?? w.text;
    const last = list[list.length - 1];
    // son bir nechta so‘z bo‘lib o‘qiladi, ekranda esa bitta yozuv
    if (!text && last) {
      last.end = Math.max(last.end, end);
      last.punct = w.punct;
    } else if (text) list.push({ text, start, end, width: measure(text), punct: w.punct });
  });

  const cues: Cue[] = [];
  let width = 0;
  let prev: (typeof list)[number] | undefined;
  for (const w of list) {
    let cue = cues[cues.length - 1];
    const fresh = !cue || !prev || w.start - prev.end > 0.35 || prev.punct === '.'
      || (prev.punct === ',' && width > MAX_TEXT * 0.5) || width + space + w.width > MAX_TEXT || cue.words.length >= 5;
    if (fresh) {
      cue = { words: [], start: w.start, end: w.end };
      cues.push(cue);
      width = w.width;
    } else width += space + w.width;
    cue.words.push(w);
    cue.end = w.end;
    prev = w;
  }
  return cues;
}

/** t vaqtda ko‘rinadigan qator va undagi joriy so‘z. */
export function cueAt(cues: Cue[], t: number): { cue: Cue; active: number } | null {
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const until = Math.min((cues[i + 1]?.start ?? Infinity) - 0.08, cue.end + 0.45);
    if (t < cue.start - 0.08) return null;
    if (t >= until) continue;
    let active = 0;
    cue.words.forEach((w, k) => w.start - 0.02 <= t && (active = k));
    return { cue, active };
  }
  return null;
}

/** Avtomatik joy: lablarni yopmasligi uchun iyak sathida, lekin pastki tugmalardan yuqorida. */
export const captionY = (ad: AdSettings, chin: number) =>
  ad.captions.y ?? Math.min(0.74, Math.max(0.6, chin + 0.015));

/** Subtitr xavfsiz zonaning pastki chizig‘idan chiqib turadimi. */
export const captionUnsafe = (ad: AdSettings, chin: number) =>
  ad.captions.on && captionY(ad, chin) + (ad.captions.size * 0.6) / AD_H > 1 - SAFE.bottom;

function drawCaptions(ctx: CanvasRenderingContext2D, scene: AdScene, t: number) {
  const c = scene.ad.captions;
  if (!c.on || !scene.words.length) return;
  ctx.font = fontCss(c.font, c.size);
  const measure = (s: string) => ctx.measureText(s).width;
  const space = measure(' ');
  const hit = cueAt(captionCues(scene.words, scene.phones, measure, space), t);
  if (!hit) return;
  const total = hit.cue.words.reduce((s, w) => s + w.width, 0) + space * (hit.cue.words.length - 1);
  const fit = Math.min(1, MAX_TEXT / total); // bitta juda uzun so‘z
  ctx.save();
  ctx.translate(AD_W / 2, captionY(scene.ad, scene.chin) * AD_H);
  ctx.scale(fit, fit);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = c.size * 0.2;
  let x = -total / 2;
  hit.cue.words.forEach((w, i) => {
    ctx.strokeText(w.text, x, 0);
    ctx.fillStyle = i === hit.active ? c.highlight : c.color;
    ctx.fillText(w.text, x, 0);
    x += w.width + space;
  });
  ctx.restore();
}

// ---------- Matn bloklari ----------

/** Blok ko‘rinadigan oraliq. */
export function blockSpan(block: Block, duration: number, tail = 0): [number, number] {
  const from = block.from ?? (tail ? Math.max(0, duration - tail) : 0);
  return [from, block.to ?? duration + 1];
}

/** 0 — ko‘rinmaydi; kirish 0.25 s, chiqish 0.2 s */
function presence(block: Block, t: number, duration: number, tail = 0): { alpha: number; enter: number } | null {
  if (!block.text.trim()) return null;
  const [from, to] = blockSpan(block, duration, tail);
  if (t < from || t >= to) return null;
  const enter = from <= 0 ? 1 : smooth((t - from) / 0.25);
  const leave = to >= duration ? 1 : smooth((to - t) / 0.2);
  // video boshidagi birinchi kadrda ham matn to‘liq (muqova sifatida ko‘rinadi)
  return { alpha: Math.min(enter, leave), enter };
}

/** Matnni kenglikka sig‘dirib qatorlarga bo‘ladi; sig‘masa shrift kichrayadi. */
export function wrapText(
  text: string, maxWidth: number, size: number, maxLines: number, measure: (s: string, size: number) => number,
): { lines: string[]; size: number } {
  const words = text.trim().split(/\s+/);
  for (let s = size; ; s -= 4) {
    const lines: string[] = [];
    for (const w of words) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
      if (lines.length && measure(joined, s) <= maxWidth) lines[lines.length - 1] = joined;
      else lines.push(w);
    }
    if ((lines.length <= maxLines && lines.every((l) => measure(l, s) <= maxWidth)) || s <= 24) return { lines, size: s };
  }
}

const measurer = (ctx: CanvasRenderingContext2D) => (s: string, size: number) => {
  ctx.font = fontCss('sora', size);
  return ctx.measureText(s).width;
};

/** Och fonda qora, to‘q fonda oq yozuv. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#0f1b2d' : '#ffffff';
}

function drawTitle(ctx: CanvasRenderingContext2D, scene: AdScene, t: number) {
  const block = scene.ad.title;
  const p = presence(block, t, scene.duration);
  if (!p) return;
  const { lines, size } = wrapText(block.text, MAX_TEXT, 82, 3, measurer(ctx));
  const height = size * 1.18;
  ctx.save();
  ctx.globalAlpha = p.alpha;
  ctx.translate(AD_W / 2, block.y * AD_H + (1 - p.enter) * 40);
  ctx.font = fontCss('sora', size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = textOn(block.color) === '#ffffff' ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.85)';
  ctx.lineWidth = size * 0.18;
  lines.forEach((line, i) => {
    const y = (i - (lines.length - 1) / 2) * height;
    ctx.strokeText(line, 0, y);
    ctx.fillStyle = block.color;
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
}

function drawBadge(ctx: CanvasRenderingContext2D, scene: AdScene, t: number) {
  const block = scene.ad.badge;
  const p = presence(block, t, scene.duration);
  if (!p) return;
  const R = 130;
  const { lines, size } = wrapText(block.text, R * 1.55, 76, 2, measurer(ctx));
  // "sakrab chiqish": biroz kattalashib, joyiga qaytadi
  const x = p.enter - 1;
  const pop = 1 + 2.7 * x * x * x + 1.7 * x * x;
  ctx.save();
  ctx.globalAlpha = p.alpha;
  ctx.translate(block.side === 'left' ? AD_W * SAFE.side + R + 10 : AD_W * (1 - SAFE.side) - R - 10, block.y * AD_H);
  ctx.scale(Math.max(0.01, pop), Math.max(0.01, pop));
  ctx.rotate(-0.14);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = block.color;
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = i % 2 ? R * 0.9 : R;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = textOn(block.color);
  ctx.font = fontCss('sora', size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.1));
  ctx.restore();
}

function drawCta(ctx: CanvasRenderingContext2D, scene: AdScene, t: number) {
  const block = scene.ad.cta;
  const p = presence(block, t, scene.duration, 3);
  if (!p) return;
  const { lines, size } = wrapText(block.text, MAX_TEXT - 110, 60, 2, measurer(ctx));
  ctx.font = fontCss('sora', size);
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 110;
  const height = lines.length * size * 1.2 + 60;
  const pulse = 1 + 0.025 * Math.sin(t * Math.PI * 2 * 1.1);
  ctx.save();
  ctx.globalAlpha = p.alpha;
  ctx.translate(AD_W / 2, block.y * AD_H + (1 - p.enter) * 50);
  ctx.scale(pulse, pulse);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = block.color;
  ctx.beginPath();
  ctx.roundRect(-width / 2, -height / 2, width, height, Math.min(height / 2, 60));
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = textOn(block.color);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.2));
  ctx.restore();
}

export function drawAd(ctx: CanvasRenderingContext2D, scene: AdScene, t: number) {
  drawCaptions(ctx, scene, t);
  drawTitle(ctx, scene, t);
  drawBadge(ctx, scene, t);
  drawCta(ctx, scene, t);
}

/** Faqat ko‘rish oynasida chiziladi — videoga tushmaydi. */
export function drawSafeZones(ctx: CanvasRenderingContext2D) {
  const top = AD_H * SAFE.top;
  const bottom = AD_H * (1 - SAFE.bottom);
  const side = AD_W * SAFE.side;
  ctx.save();
  ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
  ctx.fillRect(0, 0, AD_W, top);
  ctx.fillRect(0, bottom, AD_W, AD_H - bottom);
  ctx.fillRect(0, top, side, bottom - top);
  ctx.fillRect(AD_W - side, top, side, bottom - top);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 14]);
  ctx.strokeRect(side, top, AD_W - 2 * side, bottom - top);
  ctx.fillStyle = '#fff';
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Reels xavfsiz zonasi', side + 8, top - 10);
  ctx.restore();
}

/** Qatlamda ishlatiladigan shriftlar yuklanib bo‘lishini kutadi (eksportdan oldin). */
export async function loadAdFonts(ad: AdSettings): Promise<void> {
  const fonts = [fontCss('sora', 60), fontCss(ad.captions.font, ad.captions.size)];
  await Promise.all(fonts.map((f) => document.fonts.load(f, 'Aa‘').catch(() => [])));
}
