/** Subtitr, yozuv, logo va motion grafika qatlami (Canvas2D). O‘lcham — chiqish kadri o‘lchami. */
import type { PlacedCue } from '../core/timeline';
import type { Logo, SubtitlePreset, SubtitleStyle, Title } from '../core/types';
import { drawMotionCue } from '../motion/captions';
import { backOut } from '../motion/draw';
import { drawGraphics } from '../motion/graphics';
import type { MotionFrame } from '../motion/plan';
import { wrapWords } from './wrap';

export const SUBTITLE_PRESETS: { id: SubtitlePreset; label: string }[] = [
  { id: 'klassik', label: 'Klassik' },
  { id: 'soz', label: 'So‘zma-so‘z' },
  { id: 'quti', label: 'Quti' },
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'katta', label: 'Katta' },
  { id: 'neon', label: 'Neon' },
];

const FONT = '"Segoe UI", system-ui, sans-serif';
/** so‘nggi so‘zdan keyin subtitr ekranda qoladigan vaqt */
const HOLD = 0.35;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Qatlam doim qisqa tomoni shu o‘lchamdagi kadrda joylanadi va chiqish o‘lchamiga
 * masshtablanadi: ko‘rish (540p) va eksportda (720p, 1080p) qatorlar bir xil bo‘linadi.
 */
const LAYOUT = 1080;

/** soya o‘lchami kanvas masshtabiga bo‘ysunmaydi — qo‘lda moslanadi */
const scaled = (ctx: Ctx, value: number) => value * ctx.getTransform().a;

export function activeCue(cues: PlacedCue[], t: number): { cue: PlacedCue; word: number } | null {
  let found: PlacedCue | null = null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.start > t) break;
    const next = cues[i + 1]?.start ?? Infinity;
    if (t < Math.min(c.end + HOLD, Math.max(c.end, next))) found = c;
  }
  if (!found) return null;
  let word = 0;
  found.words.forEach((w, i) => {
    if (w.start <= t) word = i;
  });
  return { cue: found, word };
}

/** Subtitr bloki markazining balandligi, kadr ulushida. */
export const subtitleHeight = (style: SubtitleStyle, portrait: boolean): number =>
  style.y ?? (style.position === 'top' ? 0.16 : style.position === 'middle' ? 0.5 : portrait ? 0.77 : 0.85);

export const activeTitles = (titles: Title[], t: number): Title[] =>
  titles.filter((x) => x.text.trim() && t >= x.start - 1e-6 && t < x.start + x.duration - 1e-6);

/** Overlay qayta chizilishi kerakmi — shu kalit o‘zgarsa. */
export function overlayKey(
  cues: PlacedCue[], t: number, style: SubtitleStyle, logo: Logo | null, width: number, height: number, titles: Title[] = [],
  motion: MotionFrame | null = null,
): string {
  const a = activeCue(cues, t);
  let sub = '';
  if (a) {
    const w = a.cue.words[a.word];
    // karaoke: joriy so‘z to‘lishi 24 bosqichda yangilanadi
    const fill = style.preset === 'karaoke' ? Math.round(24 * Math.min(1, Math.max(0, (t - w.start) / Math.max(0.05, w.end - w.start)))) : 0;
    sub = `${a.cue.cue.id}|${a.word}|${fill}|${a.cue.words.map((x) => x.text).join(' ')}|${style.preset}|${style.size}|${style.position}|${style.y}|${style.highlight}`;
  }
  const shown = activeTitles(titles, t);
  if (shown.length) sub += `|${JSON.stringify(shown)}`;
  // animatsiya har kadrda yangilanadi
  if (motion || (a && style.preset.startsWith('m-'))) sub += `|${Math.round(t * 30)}`;
  // kliplar o‘rni almashsa, uzunlik o‘zgarmasa ham bezaklar qayta chizilsin
  if (motion) sub += `|${motion.style.id}|${motion.total}|${motion.beats.map((b) => b.t).join()}`;
  return `${width}x${height}|${sub}|${logo ? `${logo.assetId}${logo.corner}${logo.size}${logo.opacity}` : ''}`;
}

export function drawOverlay(
  ctx: Ctx, width: number, height: number, t: number,
  cues: PlacedCue[], style: SubtitleStyle, logo: Logo | null, logoImage: ImageBitmap | null, titles: Title[] = [],
  motion: MotionFrame | null = null,
): boolean {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const scale = Math.min(width, height) / LAYOUT;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  width /= scale;
  height /= scale;
  let drawn = false;
  // bezaklar eng ostida: logo, yozuv va subtitr doim o‘qiladi
  if (motion) {
    drawGraphics(ctx, width, height, t, motion);
    drawn = true;
  }
  if (logo && logoImage) {
    let w = width * logo.size;
    let h = (w * logoImage.height) / logoImage.width;
    // baland logotip yotiq kadrda chiqib ketmasin
    const tallest = height * 0.35;
    if (h > tallest) {
      w *= tallest / h;
      h = tallest;
    }
    const margin = Math.min(width, height) * 0.04;
    const x = logo.corner.endsWith('l') ? margin : width - margin - w;
    const y = logo.corner.startsWith('t') ? margin : height - margin - h;
    ctx.globalAlpha = logo.opacity;
    ctx.drawImage(logoImage, x, y, w, h);
    ctx.globalAlpha = 1;
    drawn = true;
  }
  for (const title of activeTitles(titles, t)) {
    ctx.save();
    if (motion) {
      // yozuv va narx yorlig‘i sakrab chiqadi
      const pop = Math.max(0.01, backOut((t - title.start) / 0.35));
      ctx.translate(title.x * width, title.y * height);
      ctx.scale(pop, pop);
      ctx.translate(-title.x * width, -title.y * height);
    }
    drawTitle(ctx, width, height, title);
    ctx.restore();
    drawn = true;
  }
  const active = activeCue(cues, t);
  if (active) {
    drawCue(ctx, width, height, t, active.cue, active.word, style);
    drawn = true;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return drawn;
}

function drawCue(ctx: Ctx, width: number, height: number, t: number, cue: PlacedCue, active: number, style: SubtitleStyle) {
  if (style.preset.startsWith('m-')) {
    drawMotionCue(ctx, width, height, t, cue, active, style, subtitleHeight(style, height > width));
    return;
  }
  const big = style.preset === 'katta';
  let size = Math.round(Math.min(width, height) * (big ? 0.105 : 0.062) * style.size);
  const weight = style.preset === 'klassik' ? 700 : 800;
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // «Katta» uslubida bir vaqtda ko‘pi bilan 3 so‘z
  const from = big ? Math.floor(active / 3) * 3 : 0;
  const words = cue.words.slice(from, big ? from + 3 : undefined).map((w) => (big ? w.text.toUpperCase() : w.text));
  const current = active - from;

  const maxWidth = width * 0.86;
  // juda uzun bitta so‘z kadrdan chiqmasin: shrift kichraytiriladi
  const widest = Math.max(...words.map((text) => ctx.measureText(text).width));
  if (widest > maxWidth) {
    size = Math.floor((size * maxWidth) / widest);
    ctx.font = `${weight} ${size}px ${FONT}`;
  }
  const space = ctx.measureText(' ').width * (style.preset === 'quti' ? 1.6 : 1.1);
  const lines = wrapWords(ctx, words, maxWidth, space);

  const lineHeight = size * 1.3;
  const block = lines.length * lineHeight;
  const anchor = subtitleHeight(style, height > width);
  const top = Math.max(size * 0.3, Math.min(height - block - size * 0.3, height * anchor - block / 2));

  lines.forEach((line, row) => {
    const total = line.at(-1)!.x + line.at(-1)!.width;
    const left = (width - total) / 2;
    const y = top + row * lineHeight + lineHeight / 2;

    if (style.preset === 'quti') {
      ctx.fillStyle = 'rgba(10, 10, 14, 0.78)';
      ctx.beginPath();
      ctx.roundRect(left - size * 0.35, y - lineHeight / 2, total + size * 0.7, lineHeight * 1.01, size * 0.22);
      ctx.fill();
    }

    for (const word of line) {
      const x = left + word.x;
      const on = word.index === current;
      ctx.save();
      switch (style.preset) {
        case 'quti':
          if (on) {
            ctx.fillStyle = style.highlight;
            ctx.beginPath();
            ctx.roundRect(x - size * 0.14, y - size * 0.6, word.width + size * 0.28, size * 1.2, size * 0.18);
            ctx.fill();
          }
          ctx.fillStyle = on ? '#14141a' : '#ffffff';
          ctx.fillText(word.text, x, y);
          break;
        case 'karaoke': {
          outline(ctx, word.text, x, y, size);
          const w = cue.words[from + word.index];
          const done = word.index < current ? 1 : on ? Math.min(1, Math.max(0, (t - w.start) / Math.max(0.05, w.end - w.start))) : 0;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(word.text, x, y);
          if (done) {
            ctx.beginPath();
            ctx.rect(x, y - size, word.width * done, size * 2);
            ctx.clip();
            ctx.fillStyle = style.highlight;
            ctx.fillText(word.text, x, y);
          }
          break;
        }
        case 'neon':
          ctx.shadowColor = style.highlight;
          ctx.shadowBlur = scaled(ctx, size * (on ? 0.6 : 0.3));
          ctx.strokeStyle = style.highlight;
          ctx.lineWidth = size * 0.07;
          ctx.strokeText(word.text, x, y);
          ctx.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.9)';
          ctx.fillText(word.text, x, y);
          break;
        default: {
          const emphasis = on && style.preset !== 'klassik';
          if (emphasis) {
            ctx.translate(x + word.width / 2, y);
            ctx.scale(1.08, 1.08);
            ctx.translate(-(x + word.width / 2), -y);
          }
          outline(ctx, word.text, x, y, size);
          ctx.fillStyle = emphasis ? style.highlight : '#ffffff';
          ctx.fillText(word.text, x, y);
        }
      }
      ctx.restore();
    }
  });
}

/** Yozuv bloki: so‘zlar qatorlarga bo‘linadi, sig‘masa shrift kichrayadi, kadrdan chiqmaydi. */
function drawTitle(ctx: Ctx, width: number, height: number, title: Title) {
  const badge = title.style === 'badge';
  const paragraphs = title.text.split('\n').map((p) => p.split(/\s+/).filter(Boolean)).filter((p) => p.length);
  let size = Math.round(Math.min(width, height) * 0.09 * title.size);
  let lines: string[] = [];
  let widest = 0;
  for (;;) {
    ctx.font = `800 ${size}px ${FONT}`;
    const maxWidth = width * 0.9 - (badge ? size * 0.9 : 0);
    lines = paragraphs.flatMap((words) => words.reduce<string[]>((out, word) => {
      const joined = out.length ? `${out.at(-1)} ${word}` : word;
      if (out.length && ctx.measureText(joined).width <= maxWidth) out[out.length - 1] = joined;
      else out.push(word);
      return out;
    }, []));
    widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if ((widest <= maxWidth && lines.length * size * 1.18 <= height * 0.8) || size <= 8) break;
    size = Math.floor(size * 0.92);
  }
  const lineHeight = size * 1.18;
  const padX = badge ? size * 0.45 : size * 0.1;
  const padY = badge ? size * 0.22 : size * 0.05;
  const w = widest + padX * 2;
  const h = lines.length * lineHeight + padY * 2;
  const margin = Math.min(width, height) * 0.02;
  const within = (center: number, size: number, total: number) => Math.max(margin + size / 2, Math.min(total - margin - size / 2, center));
  const cx = within(title.x * width, w, width);
  const cy = within(title.y * height, h, height);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (badge) {
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = scaled(ctx, size * 0.3);
    ctx.shadowOffsetY = scaled(ctx, size * 0.08);
    ctx.fillStyle = title.background;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, size * 0.28);
    ctx.fill();
    ctx.shadowColor = 'transparent';
  }
  lines.forEach((line, i) => {
    const y = cy - (lines.length * lineHeight) / 2 + lineHeight * (i + 0.5);
    if (!badge) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = scaled(ctx, size * 0.2);
      ctx.shadowOffsetY = scaled(ctx, size * 0.06);
      ctx.strokeStyle = title.background;
      ctx.lineWidth = size * 0.18;
      ctx.strokeText(line, cx, y);
      ctx.restore();
    }
    ctx.fillStyle = title.color;
    ctx.fillText(line, cx, y);
  });
  ctx.restore();
}

function outline(ctx: Ctx, text: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = scaled(ctx, size * 0.18);
  ctx.shadowOffsetY = scaled(ctx, size * 0.06);
  ctx.strokeStyle = '#101014';
  ctx.lineWidth = size * 0.17;
  ctx.strokeText(text, x, y);
  ctx.restore();
}
