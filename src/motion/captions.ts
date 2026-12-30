/**
 * Motion turlarining animatsiyali subtitrlari. Holat saqlanmaydi: hammasi t dan
 * hisoblanadi, shuning uchun ko‘rish va eksport bir xil.
 */
import type { PlacedCue } from '../core/timeline';
import type { MotionStyleId, SubtitleStyle, Word } from '../core/types';
import { chunk, wrapWords, type WrappedWord } from '../render/wrap';
import { backOut, clamp, easeOut, glow, rand, type Ctx } from './draw';
import { motionStyle } from './styles';

interface Look {
  font: string;
  weight: number;
  italic?: boolean;
  upper?: boolean;
  /** kadrning qisqa tomoniga nisbatan harf o‘lchami */
  size: number;
  /** bir vaqtda ko‘rinadigan so‘zlar; 0 — hammasi */
  group: number;
  /** so‘z aytilgandagina paydo bo‘ladi */
  spoken?: boolean;
}

const SANS = '"Segoe UI", system-ui, sans-serif';
const MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';

const LOOKS: Record<MotionStyleId, Look> = {
  futuristik: { font: MONO, weight: 700, upper: true, size: 0.056, group: 0 },
  animatik: { font: '"Comic Sans MS", "Segoe UI", sans-serif', weight: 800, size: 0.07, group: 0, spoken: true },
  glitch: { font: SANS, weight: 900, upper: true, size: 0.064, group: 0 },
  neon: { font: SANS, weight: 700, size: 0.066, group: 0 },
  kino: { font: 'Georgia, "Times New Roman", serif', weight: 600, italic: true, size: 0.05, group: 0 },
  dinamik: { font: 'Impact, "Arial Black", sans-serif', weight: 400, upper: true, size: 0.12, group: 2, spoken: true },
  minimal: { font: SANS, weight: 600, size: 0.056, group: 0 },
  retro: { font: MONO, weight: 700, upper: true, size: 0.07, group: 0, spoken: true },
  komiks: { font: '"Arial Black", Impact, sans-serif', weight: 900, italic: true, upper: true, size: 0.058, group: 3 },
  bayram: { font: SANS, weight: 900, size: 0.072, group: 0, spoken: true },
};

const PARTY = ['#ff4d8d', '#4cc9f0', '#ffd166', '#80ed99', '#c77dff'];
const GLYPHS = 'ABCDEFGHKMNPRSTXYZ0123456789#%&<>';

interface Item {
  word: Word;
  text: string;
  /** subtitr ichidagi umumiy tartib raqami */
  index: number;
  x: number;
  y: number;
  width: number;
  size: number;
  on: boolean;
  /** so‘z aytila boshlaganidan beri o‘tgan vaqt (hali aytilmagan bo‘lsa manfiy) */
  age: number;
}

export function drawMotionCue(
  ctx: Ctx, width: number, height: number, t: number, cue: PlacedCue, active: number, style: SubtitleStyle, anchor: number,
) {
  const id = style.preset.slice(2) as MotionStyleId;
  const look = LOOKS[id];
  const motion = motionStyle(id);
  if (!look || !motion) return;
  const accent = style.highlight;
  const second = motion.second;

  const [from, to] = look.group ? chunk(cue.words.length, look.group).find(([, end]) => active < end)! : [0, cue.words.length];
  const shown = cue.words.slice(from, to);
  const texts = shown.map((w) => (look.upper ? w.text.toUpperCase() : w.text));
  const unit = Math.min(width, height);
  let size = Math.round(unit * look.size * style.size);
  const font = () => `${look.italic ? 'italic ' : ''}${look.weight} ${size}px ${look.font}`;
  ctx.font = font();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const maxWidth = width * 0.8;
  const widest = Math.max(...texts.map((text) => ctx.measureText(text).width));
  if (widest > maxWidth) {
    size = Math.floor((size * maxWidth) / widest);
    ctx.font = font();
  }
  const gap = () => ctx.measureText(' ').width * (id === 'bayram' || id === 'animatik' ? 1.4 : 1.15);
  let lines: WrappedWord[][] = wrapWords(ctx, texts, maxWidth, gap());
  // ko‘pi bilan 2 qator: sig‘masa shrift kichrayadi
  while (lines.length > 2 && size > 12) {
    size = Math.floor(size * 0.92);
    ctx.font = font();
    lines = wrapWords(ctx, texts, maxWidth, gap());
  }
  const lineHeight = size * 1.34;
  const block = lines.length * lineHeight;
  const top = Math.max(size * 0.4, Math.min(height - block - size * 0.4, height * anchor - block / 2));
  /** shu guruh ekranga chiqqanidan beri */
  const age = Math.max(0, t - (from ? cue.words[from].start : cue.start));

  const items: Item[] = lines.flatMap((line, row) => {
    const total = line.at(-1)!.x + line.at(-1)!.width;
    return line.map((w) => {
      const word = shown[w.index];
      return {
        word, text: w.text, index: from + w.index, width: w.width, size,
        x: (width - total) / 2 + w.x, y: top + row * lineHeight + lineHeight / 2,
        on: from + w.index === active, age: t - word.start,
      };
    });
  });

  ctx.save();
  if (id === 'kino' || id === 'minimal') {
    // butun gap birga, pastdan ko‘tarilib paydo bo‘ladi
    const p = easeOut(age / (id === 'kino' ? 0.6 : 0.3));
    ctx.globalAlpha = p;
    ctx.translate(0, (1 - p) * size * (id === 'kino' ? 0.35 : 0.8));
  }
  if (id === 'komiks') comicBox(ctx, items, width, top, block, size, accent, age, from);

  let typed = Math.floor(age * 45);
  for (const item of items) {
    // hali aytilmagan so‘zning joyi saqlanadi, o‘zi ko‘rinmaydi
    if (look.spoken && item.age < -0.05 && item.index > active) continue;
    ctx.save();
    switch (id) {
      case 'futuristik': {
        const visible = item.text.slice(0, Math.max(0, typed));
        typed -= item.text.length;
        // yozilayotgan oxirgi harf o‘rnida tasodifiy belgi
        const text = visible.length && visible.length < item.text.length
          ? visible.slice(0, -1) + GLYPHS[Math.floor(rand(t * 30 + item.index) * GLYPHS.length)] : visible;
        outline(ctx, text, item, '#04121c', 0.12);
        glow(ctx, accent, size * (item.on ? 0.55 : 0.2));
        ctx.fillStyle = item.on ? accent : '#eafcff';
        ctx.fillText(text, item.x, item.y);
        if (item.on) brackets(ctx, item, accent);
        break;
      }
      case 'animatik': {
        const p = backOut((item.age + 0.05) / 0.25);
        around(ctx, item, p, (item.index % 2 ? 1 : -1) * 0.05);
        ctx.fillStyle = second;
        ctx.fillText(item.text, item.x + size * 0.07, item.y + size * 0.09);
        outline(ctx, item.text, item, '#1c1230', 0.22);
        ctx.fillStyle = item.on ? accent : '#ffffff';
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'glitch': {
        const jump = item.on && item.age < 0.16;
        const dx = size * (jump ? 0.14 : 0.045) * (rand(Math.floor(t * 18) + item.index) > 0.5 ? 1 : -1);
        if (jump) ctx.translate((rand(Math.floor(t * 30)) - 0.5) * size * 0.25, 0);
        outline(ctx, item.text, item, '#08070d', 0.14);
        ctx.fillStyle = second;
        ctx.fillText(item.text, item.x - dx, item.y);
        ctx.fillStyle = accent;
        ctx.fillText(item.text, item.x + dx, item.y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'neon': {
        // lampa yonayotgandek miltillab chiqadi
        if (age < 0.3 && rand(Math.floor(age * 30) + 3) < 0.4) ctx.globalAlpha = 0.2;
        const color = item.on ? accent : second;
        glow(ctx, color, size * (item.on ? 0.75 : 0.45));
        ctx.strokeStyle = color;
        ctx.lineWidth = size * 0.11;
        ctx.strokeText(item.text, item.x, item.y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'kino': {
        glow(ctx, 'rgba(0,0,0,0.9)', size * 0.3);
        ctx.fillStyle = item.on ? accent : '#f7f1e6';
        ctx.fillText(item.text, item.x, item.y);
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'dinamik': {
        const p = easeOut(item.age / 0.16);
        around(ctx, item, 1 + 0.55 * (1 - clamp(p)), (Math.floor(from / 2) % 2 ? 1 : -1) * 0.045);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillText(item.text, item.x + size * 0.05, item.y + size * 0.08);
        ctx.restore();
        outline(ctx, item.text, item, '#0c0c10', 0.17);
        ctx.fillStyle = item.on ? accent : '#ffffff';
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'minimal': {
        glow(ctx, 'rgba(0,0,0,0.65)', size * 0.35);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.text, item.x, item.y);
        ctx.shadowColor = 'transparent';
        if (item.on) {
          ctx.fillStyle = accent;
          ctx.fillRect(item.x, item.y + size * 0.6, item.width * easeOut(item.age / 0.22), size * 0.1);
        }
        break;
      }
      case 'retro': {
        const letters = item.text.slice(0, Math.max(1, Math.ceil((item.age + 0.05) * 30)));
        ctx.fillStyle = '#14060a';
        ctx.fillText(letters, item.x + size * 0.12, item.y + size * 0.12);
        ctx.fillStyle = second;
        ctx.fillText(letters, item.x + size * 0.06, item.y + size * 0.06);
        ctx.fillStyle = item.on ? accent : '#fff6e0';
        ctx.fillText(letters, item.x, item.y);
        if (item.on && letters.length < item.text.length) {
          ctx.fillRect(item.x + ctx.measureText(letters).width, item.y - size * 0.45, size * 0.45, size * 0.9);
        }
        break;
      }
      case 'komiks': {
        around(ctx, item, item.on ? 1 + 0.14 * (1 - easeOut(item.age / 0.2)) : 1, -0.035);
        ctx.fillStyle = item.on ? second : '#15121c';
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
      case 'bayram': {
        const p = backOut((item.age + 0.05) / 0.3);
        ctx.translate(0, (1 - p) * size * 0.9);
        around(ctx, item, item.on ? 1.12 : 1, item.on ? Math.sin(t * 9) * 0.04 : 0);
        outline(ctx, item.text, item, '#2a1240', 0.2);
        ctx.fillStyle = PARTY[item.index % PARTY.length];
        ctx.fillText(item.text, item.x, item.y);
        break;
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

/** so‘z markazi atrofida kattalashtirish va burish */
function around(ctx: Ctx, item: Item, scale: number, angle: number) {
  const cx = item.x + item.width / 2;
  ctx.translate(cx, item.y);
  ctx.rotate(angle);
  ctx.scale(Math.max(0.01, scale), Math.max(0.01, scale));
  ctx.translate(-cx, -item.y);
}

function outline(ctx: Ctx, text: string, item: Item, color: string, weight: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = item.size * weight;
  ctx.strokeText(text, item.x, item.y);
  ctx.restore();
}

function brackets(ctx: Ctx, item: Item, color: string) {
  const pad = item.size * 0.16;
  const arm = item.size * 0.28;
  const [x0, x1] = [item.x - pad, item.x + item.width + pad];
  const [y0, y1] = [item.y - item.size * 0.66, item.y + item.size * 0.66];
  ctx.strokeStyle = color;
  ctx.lineWidth = item.size * 0.06;
  ctx.beginPath();
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    ctx.moveTo(x + arm * dx, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + arm * dy);
  }
  ctx.stroke();
}

/** Komiks: so‘zlar ortidagi qiya sariq quti. */
function comicBox(ctx: Ctx, items: Item[], width: number, top: number, block: number, size: number, color: string, age: number, group: number) {
  const left = Math.min(...items.map((i) => i.x)) - size * 0.45;
  const right = Math.max(...items.map((i) => i.x + i.width)) + size * 0.45;
  const p = backOut(age / 0.22);
  const cy = top + block / 2;
  ctx.translate(width / 2, cy);
  ctx.rotate((group % 2 ? 1 : -1) * 0.018);
  ctx.scale(Math.max(0.01, p), Math.max(0.01, p));
  ctx.translate(-width / 2, -cy);
  const box = (dx: number, dy: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.rect(left + dx, top - size * 0.14 + dy, right - left, block + size * 0.28);
    ctx.fill();
  };
  box(size * 0.16, size * 0.16, '#15121c');
  box(0, 0, color);
  ctx.strokeStyle = '#15121c';
  ctx.lineWidth = size * 0.09;
  ctx.stroke();
}
