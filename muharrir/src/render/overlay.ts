/** Subtitr va logo qatlami (Canvas2D). O‘lcham — chiqish kadri o‘lchami. */
import type { PlacedCue } from '../core/timeline';
import type { Logo, SubtitlePreset, SubtitleStyle } from '../core/types';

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

/** Overlay qayta chizilishi kerakmi — shu kalit o‘zgarsa. */
export function overlayKey(cues: PlacedCue[], t: number, style: SubtitleStyle, logo: Logo | null, width: number, height: number): string {
  const a = activeCue(cues, t);
  let sub = '';
  if (a) {
    const w = a.cue.words[a.word];
    // karaoke: joriy so‘z to‘lishi 24 bosqichda yangilanadi
    const fill = style.preset === 'karaoke' ? Math.round(24 * Math.min(1, Math.max(0, (t - w.start) / Math.max(0.05, w.end - w.start)))) : 0;
    sub = `${a.cue.cue.id}|${a.word}|${fill}|${a.cue.words.map((x) => x.text).join(' ')}|${style.preset}|${style.size}|${style.position}|${style.highlight}`;
  }
  return `${width}x${height}|${sub}|${logo ? `${logo.assetId}${logo.corner}${logo.size}${logo.opacity}` : ''}`;
}

export function drawOverlay(
  ctx: Ctx, width: number, height: number, t: number,
  cues: PlacedCue[], style: SubtitleStyle, logo: Logo | null, logoImage: ImageBitmap | null,
): boolean {
  ctx.clearRect(0, 0, width, height);
  let drawn = false;
  if (logo && logoImage) {
    const w = width * logo.size;
    const h = (w * logoImage.height) / logoImage.width;
    const margin = Math.min(width, height) * 0.04;
    const x = logo.corner.endsWith('l') ? margin : width - margin - w;
    const y = logo.corner.startsWith('t') ? margin : height - margin - h;
    ctx.globalAlpha = logo.opacity;
    ctx.drawImage(logoImage, x, y, w, h);
    ctx.globalAlpha = 1;
    drawn = true;
  }
  const active = activeCue(cues, t);
  if (active) {
    drawCue(ctx, width, height, t, active.cue, active.word, style);
    drawn = true;
  }
  return drawn;
}

interface Placed {
  text: string;
  index: number;
  x: number;
  width: number;
}

function drawCue(ctx: Ctx, width: number, height: number, t: number, cue: PlacedCue, active: number, style: SubtitleStyle) {
  const big = style.preset === 'katta';
  const size = Math.round(Math.min(width, height) * (big ? 0.105 : 0.062) * style.size);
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

  const space = ctx.measureText(' ').width * (style.preset === 'quti' ? 1.6 : 1.1);
  const maxWidth = width * 0.86;
  const lines: Placed[][] = [[]];
  let lineWidth = 0;
  words.forEach((text, index) => {
    const w = ctx.measureText(text).width;
    if (lineWidth && lineWidth + space + w > maxWidth) {
      lines.push([]);
      lineWidth = 0;
    }
    const x = lineWidth ? lineWidth + space : 0;
    lines.at(-1)!.push({ text, index, x, width: w });
    lineWidth = x + w;
  });

  const lineHeight = size * 1.3;
  const block = lines.length * lineHeight;
  const anchor = style.position === 'top' ? 0.16 : style.position === 'middle' ? 0.5 : height > width ? 0.77 : 0.85;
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
          ctx.shadowBlur = size * (on ? 0.6 : 0.3);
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

function outline(ctx: Ctx, text: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = size * 0.18;
  ctx.shadowOffsetY = size * 0.06;
  ctx.strokeStyle = '#101014';
  ctx.lineWidth = size * 0.17;
  ctx.strokeText(text, x, y);
  ctx.restore();
}
