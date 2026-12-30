/** Yozuv va subtitr shriftlari (hammasi SIL Open Font License, ilova ichida). */
import '@fontsource/sora/latin-800.css';
import '@fontsource/montserrat/latin-800.css';
import '@fontsource/oswald/latin-700.css';
import '@fontsource/playfair-display/latin-800.css';
import '@fontsource/caveat/latin-700.css';
import '@fontsource/russo-one/latin-400.css';
import type { FontId, Project } from '../core/types';

export const FONTS: Record<FontId, { label: string; family: string; weight: number }> = {
  tizim: { label: 'Oddiy', family: '"Segoe UI", system-ui, sans-serif', weight: 800 },
  sora: { label: 'Sora', family: '"Sora", sans-serif', weight: 800 },
  montserrat: { label: 'Montserrat', family: '"Montserrat", sans-serif', weight: 800 },
  oswald: { label: 'Oswald (tor)', family: '"Oswald", sans-serif', weight: 700 },
  playfair: { label: 'Playfair (nafis)', family: '"Playfair Display", serif', weight: 800 },
  caveat: { label: 'Caveat (qo‘lyozma)', family: '"Caveat", cursive', weight: 700 },
  russo: { label: 'Russo (kuchli)', family: '"Russo One", sans-serif', weight: 400 },
};

/** `ctx.font` qiymati */
export const fontCss = (id: FontId | undefined, size: number, weight?: number): string => {
  const font = FONTS[id ?? 'tizim'] ?? FONTS.tizim;
  return `${id && id !== 'tizim' ? font.weight : (weight ?? font.weight)} ${size}px ${font.family}`;
};

/** kanvas shriftni o‘zi yuklamaydi: chizishdan oldin so‘rab olinadi */
export async function loadFonts(project: Project): Promise<void> {
  const used = new Set<FontId>([...project.titles.map((t) => t.font ?? 'tizim'), project.subtitle.font ?? 'tizim']);
  used.delete('tizim');
  await Promise.all([...used].map((id) => document.fonts.load(fontCss(id, 40)).catch(() => [])));
}
