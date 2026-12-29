/** Reklama qatlami sozlamalari: subtitr, sarlavha, chegirma, chaqiriq, fon musiqasi. */

export const FONTS = {
  sora: { label: 'Sora', weight: 800, family: "Sora, system-ui, sans-serif" },
  system: { label: 'Tizim shrifti', weight: 800, family: "'Segoe UI', system-ui, sans-serif" },
  impact: { label: 'Impact (tor)', weight: 400, family: "Impact, 'Arial Narrow', sans-serif" },
  trebuchet: { label: 'Trebuchet', weight: 700, family: "'Trebuchet MS', Verdana, sans-serif" },
  georgia: { label: 'Georgia', weight: 700, family: "Georgia, 'Times New Roman', serif" },
} as const;

export type FontId = keyof typeof FONTS;

export const fontCss = (id: FontId, size: number) => `${FONTS[id].weight} ${size}px ${FONTS[id].family}`;

/** Vaqti va o‘rni sozlanadigan matn bloki. y — kadr balandligidagi ulush. */
export interface Block {
  text: string;
  /** null — standart (chaqiriqda: oxirgi 3 soniya) */
  from: number | null;
  /** null — video oxirigacha */
  to: number | null;
  y: number;
  color: string;
}

export interface AdSettings {
  captions: {
    on: boolean;
    font: FontId;
    size: number;
    color: string;
    highlight: string;
    /** null — avtomatik: iyak ostida */
    y: number | null;
  };
  title: Block;
  badge: Block & { side: 'left' | 'right' };
  cta: Block;
  /** duck — nutq paytida musiqa balandligining qolgan ulushi */
  music: { volume: number; duck: number };
}

export const defaultAd = (): AdSettings => ({
  captions: { on: true, font: 'sora', size: 62, color: '#ffffff', highlight: '#ffc531', y: null },
  title: { text: '', from: 0, to: 3, y: 0.2, color: '#ffffff' },
  badge: { text: '', from: 1, to: null, y: 0.31, color: '#ff5a4e', side: 'right' },
  cta: { text: '', from: null, to: null, y: 0.2, color: '#0b8f6a' },
  music: { volume: 0.3, duck: 0.3 },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

/** Loyiha faylidan o‘qish: har bir qiymat tekshiriladi, yo‘g‘i standartdan olinadi. */
export function parseAd(raw: Raw | undefined): AdSettings {
  const ad = defaultAd();
  // eski loyihada reklama qatlami bo‘lmagan — video avvalgidek chiqsin
  if (!raw || typeof raw !== 'object') {
    ad.captions.on = false;
    return ad;
  }
  const num = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  const time = (v: unknown, fallback: number | null) =>
    v === null ? null : typeof v === 'number' && Number.isFinite(v) ? Math.min(3600, Math.max(0, v)) : fallback;
  const color = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
  const block = (into: Block, v: Raw | undefined) => {
    into.text = typeof v?.text === 'string' ? v.text.slice(0, 200) : '';
    into.from = time(v?.from, into.from);
    into.to = time(v?.to, into.to);
    into.y = num(v?.y, into.y, 0.05, 0.95);
    into.color = color(v?.color, into.color);
  };

  const c = raw.captions;
  ad.captions.on = c?.on === true;
  if (typeof c?.font === 'string' && Object.hasOwn(FONTS, c.font)) ad.captions.font = c.font as FontId;
  ad.captions.size = num(c?.size, ad.captions.size, 36, 110);
  ad.captions.color = color(c?.color, ad.captions.color);
  ad.captions.highlight = color(c?.highlight, ad.captions.highlight);
  ad.captions.y = typeof c?.y === 'number' ? num(c.y, 0.7, 0.05, 0.95) : null;
  block(ad.title, raw.title);
  block(ad.badge, raw.badge);
  ad.badge.side = raw.badge?.side === 'left' ? 'left' : 'right';
  block(ad.cta, raw.cta);
  ad.music.volume = num(raw.music?.volume, ad.music.volume, 0, 1);
  ad.music.duck = num(raw.music?.duck, ad.music.duck, 0, 1);
  return ad;
}
