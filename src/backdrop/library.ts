/**
 * Tayyor fonlar (public/assets/backgrounds) va tanlangan fonni tayyorlash.
 * Rasm topilmasa yoki o‘qilmasa, o‘rniga gradient chiziladi (paint.ts).
 */
import type { Backdrop, Project } from '../core/types';
import type { Media } from '../media/library';
import type { Point } from './layout';
import type { Plate } from './paint';

export interface Background {
  id: string;
  name: string;
  file: string;
  /** kesishda kadr markazida turadigan nuqta, rasm ulushida */
  focus: Point;
}

const BASE = `${import.meta.env.BASE_URL}assets/backgrounds/`;
/** yuklangan fon id si shunday boshlanadi */
export const UPLOADED = 'asset:';
const CENTRE: Point = { x: 0.5, y: 0.5 };

export const thumbUrl = (b: Background) => `${BASE}thumbs/${b.file}`;

let list: Background[] = [];
let listing: Promise<Background[]> | null = null;

export function backgrounds(): Promise<Background[]> {
  if (!listing) {
    listing = fetch(`${BASE}backgrounds.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((items: Background[]) => (list = items))
      .catch((e: unknown) => {
        console.warn('Fonlar ro‘yxati ochilmadi', e);
        listing = null; // keyingi safar qayta urinib ko‘riladi
        return [];
      });
  }
  return listing;
}

/** null — o‘qib bo‘lmadi */
const images = new Map<string, ImageBitmap | null>();
const loading = new Map<string, Promise<void>>();

function loadBuiltin(id: string): Promise<void> {
  if (images.has(id)) return Promise.resolve();
  let job = loading.get(id);
  if (!job) {
    job = backgrounds()
      .then(async (items) => {
        const found = items.find((b) => b.id === id);
        if (!found) throw new Error('ro‘yxatda yo‘q');
        const response = await fetch(BASE + found.file);
        if (!response.ok) throw new Error(String(response.status));
        images.set(id, await createImageBitmap(await response.blob()));
      })
      .catch((e: unknown) => {
        console.warn(`Fon rasmi ochilmadi: ${id}`, e);
        images.set(id, null);
      })
      .finally(() => loading.delete(id));
    loading.set(id, job);
  }
  return job;
}

/** Tanlangan fonning hozir tayyor rasmi va fokusi. */
export function plateOf(backdrop: Backdrop, media: Media): Plate {
  const { id } = backdrop;
  if (id.startsWith(UPLOADED)) return { image: media.get(id.slice(UPLOADED.length))?.bitmap ?? null, focus: CENTRE };
  return { image: images.get(id) ?? null, focus: list.find((b) => b.id === id)?.focus ?? CENTRE };
}

/**
 * Fon rasmini yuklaydi va vaqt chizig‘idagi personajlarni fondan ajratadi.
 * Ajratib bo‘lmasa xato beradi; qayta chaqirish arzon (hammasi keshda).
 */
export async function prepareBackdrop(project: Project, media: Media): Promise<void> {
  const { backdrop } = project;
  if (!backdrop) return;
  const used = new Set(project.clips.map((c) => c.assetId));
  await Promise.all([
    backdrop.id.startsWith(UPLOADED) ? null : loadBuiltin(backdrop.id),
    ...project.assets.filter((a) => used.has(a.id)).map((a) => media.cutout(a)),
  ]);
}
