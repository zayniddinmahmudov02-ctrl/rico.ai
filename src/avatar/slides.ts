/** Grafik kadr: narx, daraja yoki sayt katta yozuvda, ortida xira taqdimotchi kadri. */
import { fontCss } from '../render/fonts';
import { FACT_LABEL, type Fact } from './shots';

const WIDTH = 1080;
const HEIGHT = 1920;
const ACCENT = '#ffd400';

const shown = (fact: Fact) => (fact.kind === 'sayt' ? fact.value.replace(/^https?:\/\//i, '') : fact.value);

/**
 * Kartalar ekranning yuqori 60% ida turadi: subtitr (65–72%) va Reels tugmalari
 * ularni yopmaydi.
 */
export async function drawSlide(facts: Fact[], behind: ImageBitmap | null, index: number): Promise<Blob> {
  await document.fonts.load(fontCss('montserrat', 100)).catch(() => []);
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d')!;
  const hue = [222, 168, 268, 200][index % 4];
  ctx.fillStyle = `hsl(${hue} 50% 12%)`;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (behind) {
    const scale = Math.max(WIDTH / behind.width, HEIGHT / behind.height) * 1.08;
    ctx.filter = 'blur(36px) brightness(0.55)';
    ctx.drawImage(behind, (WIDTH - behind.width * scale) / 2, (HEIGHT - behind.height * scale) / 2, behind.width * scale, behind.height * scale);
    ctx.filter = 'none';
  }
  const shade = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  shade.addColorStop(0, `hsl(${hue} 60% 16% / 0.82)`);
  shade.addColorStop(1, `hsl(${hue + 30} 65% 7% / 0.9)`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const list = facts.slice(0, 3);
  const card = list.length === 1 ? 420 : list.length === 2 ? 340 : 270;
  const space = 48;
  let top = HEIGHT * 0.37 - (list.length * card + (list.length - 1) * space) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const fact of list) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(70, top, WIDTH - 140, card, 44);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ACCENT;
    ctx.font = fontCss('montserrat', 54);
    ctx.fillText(FACT_LABEL[fact.kind].toUpperCase(), WIDTH / 2, top + card * 0.24);

    const value = shown(fact);
    let size = list.length === 1 ? 170 : list.length === 2 ? 135 : 105;
    ctx.font = fontCss('montserrat', size);
    const width = ctx.measureText(value).width;
    const room = WIDTH - 220;
    if (width > room) {
      size = Math.floor((size * room) / width);
      ctx.font = fontCss('montserrat', size);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(value, WIDTH / 2, top + card * 0.64);
    top += card + space;
  }
  return canvas.convertToBlob({ type: 'image/png' });
}
