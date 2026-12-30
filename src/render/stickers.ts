/**
 * Tayyor stikerlar. Hammasi shu yerda kod bilan chizilgan — tashqi fayl va
 * litsenziya yo‘q, istalgan o‘lchamda tiniq.
 */
type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Sticker {
  id: string;
  label: string;
  /** 512 kenglikdagi chizma balandligi */
  height: number;
  draw: (g: G) => void;
}

export const STICKER_WIDTH = 512;

const FONT = '"Segoe UI", system-ui, sans-serif';
const INK = '#14141a';

const shadow = (g: G, on = true) => {
  g.shadowColor = on ? 'rgba(0,0,0,0.3)' : 'transparent';
  g.shadowBlur = on ? 18 : 0;
  g.shadowOffsetY = on ? 8 : 0;
};

/** to‘ldirib, oq hoshiya bilan */
function solid(g: G, path: Path2D, color: string, edge = '#ffffff', width = 22) {
  shadow(g);
  g.strokeStyle = edge;
  g.lineWidth = width;
  g.stroke(path);
  shadow(g, false);
  g.fillStyle = color;
  g.fill(path);
}

function line(g: G, path: Path2D, color: string, width: number) {
  shadow(g);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke(path);
  shadow(g, false);
}

function disc(g: G, color: string) {
  const path = new Path2D();
  path.arc(256, 256, 220, 0, Math.PI * 2);
  solid(g, path, color);
}

function text(g: G, value: string, x: number, y: number, size: number, color: string, max = 420) {
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${size}px ${FONT}`;
  g.fillText(value, x, y, max);
}

function star(cx: number, cy: number, outer: number, inner: number, points: number): Path2D {
  const path = new Path2D();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i * Math.PI) / points - Math.PI / 2;
    path[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  path.closePath();
  return path;
}

const svg = (d: string) => new Path2D(d);

const pill = (g: G, label: string, color: string, ink = '#ffffff') => {
  const path = new Path2D();
  path.roundRect(24, 24, 464, 168, 84);
  solid(g, path, color);
  text(g, label, 256, 114, 82, ink, 390);
};

export const STICKERS: Sticker[] = [
  { id: 'yulduz', label: 'Yulduz', height: 512, draw: (g) => solid(g, star(256, 270, 232, 104, 5), '#ffd400') },
  {
    id: 'yurak', label: 'Yurak', height: 512,
    draw: (g) => solid(g, svg('M256 452C40 320 24 190 82 116c50-62 138-56 174 14 36-70 124-76 174-14 58 74 42 204-174 336z'), '#f03e5e'),
  },
  {
    id: 'tasdiq', label: 'Tasdiq', height: 512,
    draw: (g) => {
      disc(g, '#12b886');
      line(g, svg('M142 266l78 78 152-164'), '#ffffff', 56);
    },
  },
  {
    id: 'xato', label: 'Xato', height: 512,
    draw: (g) => {
      disc(g, '#e03131');
      line(g, svg('M166 166l180 180M346 166L166 346'), '#ffffff', 56);
    },
  },
  {
    id: 'strelka', label: 'Strelka', height: 320,
    draw: (g) => solid(g, svg('M40 108h250V36l186 124-186 124v-72H40z'), '#ff6b00'),
  },
  {
    id: 'egri', label: 'Egri strelka', height: 512,
    draw: (g) => {
      line(g, svg('M70 90C250 40 420 150 388 390'), '#ffffff', 68);
      line(g, svg('M300 330l88 90 70-104'), '#ffffff', 68);
      g.lineCap = 'round';
      g.strokeStyle = '#1c7ed6';
      g.lineWidth = 38;
      g.stroke(svg('M70 90C250 40 420 150 388 390'));
      g.stroke(svg('M300 330l88 90 70-104'));
    },
  },
  {
    id: 'halqa', label: 'Halqa', height: 400,
    draw: (g) => line(g, svg('M300 36C130 20 30 106 34 204c6 110 120 168 252 160 120-6 196-70 192-166C474 96 372 44 214 52'), '#ff2d55', 26),
  },
  {
    id: 'chiziq', label: 'Tagchiziq', height: 128,
    draw: (g) => line(g, svg('M28 76C130 44 250 40 484 52M84 100c100-22 210-28 340-22'), '#ffd400', 30),
  },
  {
    id: 'olov', label: 'Olov', height: 512,
    draw: (g) => {
      solid(g, svg('M268 30c14 96 154 138 154 286 0 96-74 166-166 166S90 412 90 320c0-70 40-118 74-148 4 40 24 66 48 74C194 156 214 82 268 30z'), '#ff6b00');
      g.fillStyle = '#ffd43b';
      g.fill(svg('M262 250c8 56 76 82 76 150 0 46-36 76-80 76s-78-30-78-74c0-34 18-56 36-72 2 22 12 36 24 40-6-48 2-88 22-120z'));
    },
  },
  {
    id: 'chaqmoq', label: 'Chaqmoq', height: 512,
    draw: (g) => solid(g, svg('M292 32L104 292h122l-40 188 222-286H276z'), '#ffd400'),
  },
  {
    id: 'uchqun', label: 'Uchqun', height: 512,
    draw: (g) => {
      for (const [x, y, r] of [[226, 270, 190], [404, 118, 82], [396, 402, 60]]) solid(g, star(x, y, r, r * 0.26, 4), '#ffe066', '#ffffff', 14);
    },
  },
  {
    id: 'savol', label: 'Savol', height: 512,
    draw: (g) => {
      disc(g, '#7048e8');
      text(g, '?', 256, 274, 310, '#ffffff');
    },
  },
  {
    id: 'undov', label: 'Diqqat', height: 480,
    draw: (g) => {
      solid(g, svg('M256 40l224 392H32z'), '#ffd400', INK, 24);
      text(g, '!', 256, 300, 240, INK);
    },
  },
  {
    id: 'pufak', label: 'Gap pufagi', height: 420,
    draw: (g) => solid(g, svg('M96 36h320c38 0 68 30 68 68v150c0 38-30 68-68 68H236l-104 66 22-66H96c-38 0-68-30-68-68V104c0-38 30-68 68-68z'), '#ffffff', INK, 20),
  },
  { id: 'yangi', label: 'Yangi', height: 216, draw: (g) => pill(g, 'YANGI', '#087f5b') },
  { id: 'obuna', label: 'Obuna', height: 216, draw: (g) => pill(g, 'OBUNA BO‘LING', '#e03131') },
  {
    id: 'chegirma', label: 'Chegirma', height: 512,
    draw: (g) => {
      solid(g, star(256, 256, 236, 196, 16), '#e03131');
      text(g, '%', 256, 210, 210, '#ffffff');
      text(g, 'CHEGIRMA', 256, 344, 58, '#ffffff', 300);
    },
  },
];

export const sticker = (id: string | undefined) => STICKERS.find((s) => s.id === id);

export function drawSticker(g: G, item: Sticker) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  item.draw(g);
  g.restore();
}

const cache = new Map<string, OffscreenCanvas>();

/** Stikerning tayyor rasmi (bir marta chiziladi). */
export function stickerImage(id: string): OffscreenCanvas | null {
  const item = sticker(id);
  if (!item) return null;
  let canvas = cache.get(id);
  if (!canvas) {
    canvas = new OffscreenCanvas(STICKER_WIDTH, item.height);
    drawSticker(canvas.getContext('2d')!, item);
    cache.set(id, canvas);
  }
  return canvas;
}
