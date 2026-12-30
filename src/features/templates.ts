/**
 * O‘zimizning shablonlar: kadr nisbati, yozuvlar, stikerlar, o‘tishlar, rang va
 * musiqa bitta bosishda. Foydalanuvchining kliplari almashtirilmaydi.
 */
import { addOverlay, pruneLayers } from '../core/layers';
import { duration } from '../core/timeline';
import { defaultTransform, uid, type Aspect, type FilterId, type Project, type Title, type TransitionType } from '../core/types';

type Text = Partial<Title> & { text: string; y: number; /** video boshidan (manfiy — oxiridan) */ at: number; length: number };

export interface Template {
  id: string;
  label: string;
  hint: string;
  aspect: Aspect;
  filter: FilterId;
  transition: TransitionType;
  /** features/music.ts dagi uslub */
  music: string;
  texts: Text[];
  stickers: { id: string; at: number; length: number; x: number; y: number; scale: number }[];
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'reklama', label: 'Reklama', hint: 'Mahsulot nomi, narx yorlig‘i va chaqiriq', aspect: '4:5',
    filter: 'yorqin', transition: 'zoom', music: 'bayram',
    texts: [
      { text: 'MAHSULOT NOMI', y: 0.14, at: 0, length: 3, font: 'russo', size: 1.1, animIn: 'pop' },
      { text: '99 000 so‘m', y: 0.8, at: 1.2, length: 4, style: 'badge', background: '#d81e3a', font: 'montserrat', animIn: 'slideUp' },
      { text: 'Hoziroq buyurtma bering!', y: 0.5, at: -3, length: 3, font: 'montserrat', background: '#055a41', animIn: 'zoom' },
    ],
    stickers: [{ id: 'chegirma', at: 0.5, length: 3, x: 0.28, y: -0.25, scale: 0.28 }],
  },
  {
    id: 'dars', label: 'Dars', hint: 'Mavzu, dars raqami va xulosa', aspect: '16:9',
    filter: 'none', transition: 'fade', music: 'sokin',
    texts: [
      { text: 'Bugungi mavzu', y: 0.4, at: 0, length: 3, font: 'playfair', size: 1.2, animIn: 'fade', animOut: 'fade' },
      { text: '1-dars', y: 0.56, at: 0.4, length: 2.6, style: 'badge', background: '#076b4d', font: 'montserrat', size: 0.7, animIn: 'slideUp', animOut: 'fade' },
      { text: 'Eslab qoling ✍', y: 0.14, at: -4, length: 4, font: 'caveat', size: 1.2, animIn: 'type' },
    ],
    stickers: [],
  },
  {
    id: 'reels', label: 'Reels', hint: 'Kuchli boshlanish va tez o‘tishlar', aspect: '9:16',
    filter: 'kino', transition: 'white', music: 'shiddat',
    texts: [
      { text: 'BUNI KO‘RING! 🔥', y: 0.2, at: 0, length: 2.5, font: 'oswald', size: 1.3, color: '#ffd400', animIn: 'bounce' },
      { text: 'Davomi uchun kuzatib boring', y: 0.72, at: -3, length: 3, font: 'montserrat', size: 0.8, animIn: 'slideLeft' },
    ],
    stickers: [{ id: 'olov', at: 0.3, length: 2.2, x: -0.3, y: -0.18, scale: 0.2 }],
  },
  {
    id: 'stories', label: 'Stories', hint: 'Qisqa sarlavha va stiker', aspect: '9:16',
    filter: 'issiq', transition: 'slideUp', music: 'tong',
    texts: [
      { text: 'Bugungi kunim', y: 0.16, at: 0, length: 4, font: 'caveat', size: 1.5, animIn: 'type' },
      { text: 'Yozing 👇', y: 0.82, at: -3, length: 3, style: 'badge', background: '#7048a8', font: 'sora', size: 0.8, animIn: 'pop' },
    ],
    stickers: [{ id: 'yurak', at: -3, length: 3, x: 0.28, y: 0.18, scale: 0.22 }],
  },
];

/** Qayta qo‘llanganda oldingi shablon yozuv va stikerlari ikkilanmaydi. */
export function applyTemplate(project: Project, id: string, marks: Set<string>): Template | null {
  const template = TEMPLATES.find((t) => t.id === id);
  if (!template) return null;
  project.titles = project.titles.filter((t) => !marks.has(t.id));
  project.overlays = project.overlays.filter((o) => !marks.has(o.id));
  pruneLayers(project);
  marks.clear();

  project.aspect = template.aspect;
  const total = duration(project) || 8;
  project.clips.forEach((clip, i) => {
    clip.color = { ...clip.color, filter: template.filter, filterStrength: 1 };
    if (i) clip.transition = { type: template.transition, duration: 0.4 };
  });
  const place = (at: number, length: number) => {
    const start = Math.max(0, Math.min(at < 0 ? total + at : at, total - 0.5));
    return { start, duration: Math.max(0.5, Math.min(length, total - start)) };
  };
  for (const { at, length, ...text } of template.texts) {
    const title: Title = {
      id: uid(), style: 'text', color: '#ffffff', background: '#101014', x: 0.5, size: 1,
      ...text, ...place(at, length),
    };
    project.titles.push(title);
    marks.add(title.id);
  }
  for (const sticker of template.stickers) {
    const overlay = addOverlay(project, {
      assetId: null, sticker: sticker.id, ...place(sticker.at, sticker.length), in: 0, volume: 1, opacity: 1,
      transform: { ...defaultTransform(sticker.scale), x: sticker.x, y: sticker.y },
    });
    marks.add(overlay.id);
  }
  return template;
}
