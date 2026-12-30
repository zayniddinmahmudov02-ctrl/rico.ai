/** Subtitr, yozuv, logo va motion grafika qatlami (Canvas2D). O‘lcham — chiqish kadri o‘lchami. */
import type { PlacedCue } from '../core/timeline';
import { glue } from '../features/captions';
import type { Logo, SubtitlePreset, SubtitleStyle, TextAnimation, Title } from '../core/types';
import { drawMotionCue } from '../motion/captions';
import { backOut } from '../motion/draw';
import { drawGraphics } from '../motion/graphics';
import type { MotionFrame } from '../motion/plan';
import { fontCss } from './fonts';
import { chunk, wrapWords } from './wrap';

export const SUBTITLE_PRESETS: { id: SubtitlePreset; label: string }[] = [
  { id: 'klassik', label: 'Klassik' },
  { id: 'soz', label: 'So‘zma-so‘z' },
  { id: 'quti', label: 'Quti' },
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'katta', label: 'Katta' },
  { id: 'neon', label: 'Neon' },
];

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
    if (t < Math.min(c.end + HOLD, Math.max(c.end, next), c.until ?? Infinity)) found = c;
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
  style.y ?? (style.position === 'top' ? 0.16 : style.position === 'middle' ? 0.5 : portrait ? 0.69 : 0.85);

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
    sub = `${a.cue.cue.id}|${a.word}|${fill}|${a.cue.words.map((x) => x.text).join(' ')}|${style.preset}|${style.size}|${style.position}|${style.y}|${style.highlight}|${style.font}`;
  }
  const shown = activeTitles(titles, t);
  if (shown.length) sub += `|${JSON.stringify(shown)}`;
  if (shown.some((x) => animates(x.animIn) || animates(x.animOut))) sub += `|${Math.round(t * 60)}`;
  // animatsiya har kadrda yangilanadi
  if (motion || (a && style.preset.startsWith('m-'))) sub += `|${Math.round(t * 30)}`;
  // kliplar o‘rni almashsa, uzunlik o‘zgarmasa ham bezaklar qayta chizilsin
  if (motion) sub += `|${motion.style.id}|${motion.total}|${motion.beats.map((b) => b.t).join()}`;
  return `${width}x${height}|${sub}|${logo ? `${logo.assetId}${logo.corner}${logo.size}${logo.opacity}` : ''}`;
}

/** kirish va chiqish animatsiyasi davomiyligi, soniya */
const ANIMATION = 0.45;

export const ANIMATIONS: readonly (readonly [TextAnimation, string])[] = [
  ['none', 'Yo‘q'], ['fade', 'Asta paydo bo‘lish'], ['pop', 'Sakrab chiqish'], ['slideUp', 'Pastdan ko‘tarilish'],
  ['slideLeft', 'Yondan kirish'], ['zoom', 'Kattalashib'], ['type', 'Harfma-harf'], ['bounce', 'Tepadan tushish'],
];

const animates = (kind: TextAnimation | undefined) => !!kind && kind !== 'none';

/** tepadan tushib, ikki marta sapchiydi */
function bounce(u: number): number {
  const k = 7.5625;
  if (u < 1 / 2.75) return k * u * u;
  if (u < 2 / 2.75) return k * (u - 1.5 / 2.75) ** 2 + 0.75;
  if (u < 2.5 / 2.75) return k * (u - 2.25 / 2.75) ** 2 + 0.9375;
  return k * (u - 2.625 / 2.75) ** 2 + 0.984375;
}

/**
 * `progress` — 0 (ko‘rinmaydi) … 1 (joyida). Kanvas yozuv markaziga surilgan
 * bo‘lishi kerak. Qaytadi: harfma-harf uchun ko‘rinadigan ulush.
 */
function animate(ctx: Ctx, kind: TextAnimation | undefined, progress: number, width: number, height: number): number {
  if (!animates(kind)) return 1;
  const u = Math.max(0, Math.min(1, progress));
  if (u >= 1) return 1;
  if (kind === 'type') return u;
  const out = 1 - (1 - u) ** 3;
  if (kind === 'fade') ctx.globalAlpha *= u;
  else if (kind === 'pop') {
    ctx.globalAlpha *= Math.min(1, u * 2.5);
    const k = Math.max(0.01, backOut(u));
    ctx.scale(k, k);
  } else if (kind === 'slideUp') {
    ctx.globalAlpha *= u;
    ctx.translate(0, (1 - out) * height * 0.12);
  } else if (kind === 'slideLeft') {
    ctx.globalAlpha *= u;
    ctx.translate((1 - out) * width * 0.35, 0);
  } else if (kind === 'zoom') {
    ctx.globalAlpha *= u;
    ctx.scale(0.3 + 0.7 * out, 0.3 + 0.7 * out);
  } else {
    ctx.globalAlpha *= Math.min(1, u * 4);
    ctx.translate(0, -(1 - bounce(u)) * height * 0.22);
  }
  return 1;
}

export function drawOverlay(
  ctx: Ctx, width: number, height: number, t: number,
  cues: PlacedCue[], style: SubtitleStyle, logo: Logo | null, logoImage: ImageBitmap | null, titles: Title[] = [],
  motion: MotionFrame | null = null, badge = '',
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
    const [x, y] = [title.x * width, title.y * height];
    ctx.translate(x, y);
    if (title.rotation) ctx.rotate((title.rotation * Math.PI) / 180);
    let shown = 1;
    if (title.animIn === undefined && motion) {
      // yozuv va narx yorlig‘i sakrab chiqadi
      const pop = Math.max(0.01, backOut((t - title.start) / 0.35));
      ctx.scale(pop, pop);
    } else {
      const typing = Math.max(0.3, Math.min(1.5, title.duration * 0.6));
      shown = animate(ctx, title.animIn, (t - title.start) / (title.animIn === 'type' ? typing : ANIMATION), width, height);
      shown *= animate(ctx, title.animOut, (title.start + title.duration - t) / ANIMATION, width, height);
    }
    ctx.translate(-x, -y);
    drawTitle(ctx, width, height, title, shown);
    ctx.restore();
    drawn = true;
  }
  if (badge) {
    drawBadge(ctx, width, height, badge);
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

/** AI yaratgan videoga qo‘yiladigan belgi (kadr tepasida, Reels sarlavhasidan pastda). */
export const AI_BADGE = 'AI taqdimotchi';

function drawBadge(ctx: Ctx, width: number, height: number, text: string) {
  const size = Math.round(Math.min(width, height) * 0.028);
  const x = Math.min(width, height) * 0.045;
  const y = height * 0.095;
  ctx.save();
  ctx.font = fontCss(undefined, size, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(8, 10, 16, 0.55)';
  ctx.beginPath();
  ctx.roundRect(x, y - size * 0.9, ctx.measureText(text).width + size * 1.2, size * 1.8, size * 0.9);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillText(text, x + size * 0.6, y);
  ctx.restore();
}

/** narx va raqamlar bo‘linmaydi: ular bitta so‘z kabi chiziladi */
function joined(cue: PlacedCue, active: number): { cue: PlacedCue; active: number } {
  const units = glue(cue.words);
  let at = 0;
  const current = units.findIndex((u) => (at += u.parts) > active);
  return { cue: { ...cue, words: units }, active: Math.max(0, current) };
}

function drawCue(ctx: Ctx, width: number, height: number, t: number, source: PlacedCue, word: number, style: SubtitleStyle) {
  const { cue, active } = joined(source, word);
  if (style.preset.startsWith('m-')) {
    drawMotionCue(ctx, width, height, t, cue, active, style, subtitleHeight(style, height > width));
    return;
  }
  const big = style.preset === 'katta';
  let size = Math.round(Math.min(width, height) * (big ? 0.105 : 0.062) * style.size);
  const weight = style.preset === 'klassik' ? 700 : 800;
  ctx.font = fontCss(style.font, size, weight);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // «Katta» uslubida bir vaqtda ko‘pi bilan 3 so‘z
  const [from, to] = big ? chunk(cue.words.length, 3).find(([, end]) => active < end)! : [0, cue.words.length];
  const words = cue.words.slice(from, to).map((w) => (big ? w.text.toUpperCase() : w.text));
  const current = active - from;

  // chetlar bo‘sh: Reels tugmalari yozuvni yopmaydi
  const maxWidth = width * 0.8;
  // juda uzun bitta so‘z kadrdan chiqmasin: shrift kichraytiriladi
  const widest = Math.max(...words.map((text) => ctx.measureText(text).width));
  if (widest > maxWidth) {
    size = Math.floor((size * maxWidth) / widest);
    ctx.font = fontCss(style.font, size, weight);
  }
  let space = ctx.measureText(' ').width * (style.preset === 'quti' ? 1.6 : 1.1);
  let lines = wrapWords(ctx, words, maxWidth, space);
  // ko‘pi bilan 2 qator: sig‘masa shrift kichrayadi
  while (lines.length > 2 && size > 12) {
    size = Math.floor(size * 0.92);
    ctx.font = fontCss(style.font, size, weight);
    space = ctx.measureText(' ').width * (style.preset === 'quti' ? 1.6 : 1.1);
    lines = wrapWords(ctx, words, maxWidth, space);
  }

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
          // ajratish faqat rang bilan: so‘zlar orasi o‘zgarmaydi
          const emphasis = on && style.preset !== 'klassik';
          outline(ctx, word.text, x, y, size);
          ctx.fillStyle = emphasis ? style.highlight : '#ffffff';
          ctx.fillText(word.text, x, y);
        }
      }
      ctx.restore();
    }
  });
}

/** matnni yoy bo‘ylab harfma-harf chizadi (markazi x, y); `bend` −1…1 */
function arced(ctx: Ctx, text: string, x: number, y: number, bend: number, draw: (char: string) => void) {
  const width = ctx.measureText(text).width;
  const radius = width / (Math.abs(bend) * Math.PI) || 1;
  const chars = [...text];
  let before = '';
  for (const char of chars) {
    const center = ctx.measureText(before).width + ctx.measureText(char).width / 2 - width / 2;
    before += char;
    const angle = center / radius;
    ctx.save();
    ctx.translate(x + radius * Math.sin(angle), y + Math.sign(bend) * radius * (1 - Math.cos(angle)));
    ctx.rotate(Math.sign(bend) * angle);
    draw(char);
    ctx.restore();
  }
}

/** Yozuv bloki: so‘zlar qatorlarga bo‘linadi, sig‘masa shrift kichrayadi, kadrdan chiqmaydi. */
function drawTitle(ctx: Ctx, width: number, height: number, title: Title, shown = 1) {
  const arc = title.arc ?? 0;
  const badge = title.style === 'badge' && !arc;
  const paragraphs = title.text.split('\n').map((p) => p.split(/\s+/).filter(Boolean)).filter((p) => p.length);
  let size = Math.round(Math.min(width, height) * 0.09 * title.size);
  let lines: string[] = [];
  let widest = 0;
  for (;;) {
    ctx.font = fontCss(title.font, size);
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
  const stroke = title.outline ?? 1;
  const shadow = title.shadow ?? 1;
  const shade = () => {
    if (!shadow) return;
    ctx.shadowColor = `rgba(0,0,0,${Math.min(0.9, 0.5 * shadow)})`;
    ctx.shadowBlur = scaled(ctx, size * 0.2 * shadow);
    ctx.shadowOffsetY = scaled(ctx, size * 0.06 * shadow);
  };
  /** harfma-harf: hali yozilmagan qism ko‘rinmaydi (joylashuv o‘zgarmaydi) */
  let left = Math.ceil(lines.join('').length * shown);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (badge) {
    shade();
    ctx.fillStyle = title.background;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, size * 0.28);
    ctx.fill();
    ctx.shadowColor = 'transparent';
  }
  lines.forEach((line, i) => {
    const y = cy - (lines.length * lineHeight) / 2 + lineHeight * (i + 0.5);
    const visible = line.slice(0, Math.max(0, left));
    left -= line.length;
    if (!visible) return;
    const paint = (text: string, x: number, at: number) => {
      if (!badge && stroke) {
        ctx.save();
        shade();
        ctx.strokeStyle = title.background;
        ctx.lineWidth = size * 0.18 * stroke;
        ctx.strokeText(text, x, at);
        ctx.restore();
      }
      ctx.save();
      // hoshiyasiz yozuvda soya harfning o‘ziga tushadi
      if (!badge && !stroke) shade();
      ctx.fillStyle = title.color;
      ctx.fillText(text, x, at);
      ctx.restore();
    };
    if (arc) arced(ctx, visible, cx, y, arc, (char) => paint(char, 0, 0));
    else if (visible.length < line.length) {
      // yozilayotgan qator chapdan o‘sadi
      ctx.textAlign = 'left';
      paint(visible, cx - ctx.measureText(line).width / 2, y);
      ctx.textAlign = 'center';
    } else paint(line, cx, y);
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
