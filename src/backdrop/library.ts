/**
 * Tayyor fonlar (public/backgrounds) va tanlangan fonni tayyorlash. Toifa, nom va fayl
 * nomlari faqat backgrounds.json dan o‘qiladi. Har fonning ikki fayli bor: yotiq va tik.
 * Ro‘yxat ochilganda kichik rasmlar yuklanadi, kattasi — fon tanlanganda.
 * Rasm topilmasa yoki o‘qilmasa, o‘rniga gradient chiziladi (paint.ts).
 */
import type { Aspect, Backdrop, Project } from '../core/types';
import type { Media } from '../media/library';
import type { Point } from './layout';
import type { Plate } from './paint';

export interface Background {
  id: string;
  name: string;
  category: string;
  /** fayllar ro‘yxat turgan papkaga nisbatan */
  landscape: string;
  portrait: string;
  thumbLandscape: string;
  thumbPortrait: string;
  /** kesishda kadr markazida turadigan nuqta, rasm ulushida; yozilmasa — markaz */
  focus?: Point;
}

export interface Catalog {
  categories: string[];
  backgrounds: Background[];
}

const BASE = `${import.meta.env.BASE_URL}backgrounds/`;
/** eski fonlar: galereyada yo‘q, lekin oldin saqlangan loyihalar shular bilan ochiladi */
const OLD = `${import.meta.env.BASE_URL}assets/backgrounds/`;
/** yuklangan fon id si shunday boshlanadi */
export const UPLOADED = 'asset:';
const CENTRE: Point = { x: 0.5, y: 0.5 };

/** tik kadrlar tik faylni oladi; kvadrat va yotiq — yotiq faylni */
export const isTall = (aspect: Aspect) => aspect === '9:16' || aspect === '4:5';
export const fileFor = (b: Background, aspect: Aspect) => (isTall(aspect) ? b.portrait : b.landscape);
export const thumbFor = (b: Background, aspect: Aspect) => (isTall(aspect) ? b.thumbPortrait : b.thumbLandscape);

const absolute = (base: string) => (b: Background): Background => ({
  ...b,
  landscape: base + b.landscape,
  portrait: base + b.portrait,
  thumbLandscape: base + b.thumbLandscape,
  thumbPortrait: base + b.thumbPortrait,
});

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** bir marta o‘qiydi; ochilmasa keyingi safar qayta urinib ko‘riladi */
function once<T>(load: () => Promise<T>, empty: T): () => Promise<T> {
  let job: Promise<T> | null = null;
  return () => (job ??= load().catch((e: unknown) => {
    console.warn('Fonlar ro‘yxati ochilmadi', e);
    job = null;
    return empty;
  }));
}

/** ro‘yxatlardan o‘qilgan hamma fon, id bo‘yicha */
const known = new Map<string, Background>();
const remember = (items: Background[]) => {
  for (const b of items) known.set(b.id, b);
  return items;
};

/** Galereyadagi fonlar; fayllar to‘liq manzil bilan. */
export const catalog = once<Catalog>(async () => {
  const data = await json<Catalog>(`${BASE}backgrounds.json`);
  return { categories: data.categories, backgrounds: remember(data.backgrounds.map(absolute(BASE))) };
}, { categories: [], backgrounds: [] });

const old = once<Background[]>(async () => {
  const items = await json<{ id: string; name: string; file: string; focus: Point }[]>(`${OLD}backgrounds.json`);
  return remember(items.map(({ id, name, file, focus }) => absolute(OLD)({
    id, name, focus, category: '',
    landscape: file, portrait: file, thumbLandscape: `thumbs/${file}`, thumbPortrait: `thumbs/${file}`,
  })));
}, []);

/** Id bo‘yicha fon: avval yangi ro‘yxatdan, bo‘lmasa eskisidan. */
export async function findBackground(id: string): Promise<Background | undefined> {
  await catalog();
  if (!known.has(id)) await old();
  return known.get(id);
}

/** katta rasmlar xotirada ko‘p joy oladi: oxirgi ishlatilganlari turadi */
const KEEP = 6;
const images = new Map<string, ImageBitmap>();
const loading = new Map<string, Promise<void>>();
/** ochilmagan fayl va vaqti: har tahrirda qayta so‘ralmasin */
const failed = new Map<string, number>();
const RETRY_MS = 5000;

function loadImage(url: string): Promise<void> {
  const image = images.get(url);
  if (image) {
    // eng yangi ishlatilgan oxirida
    images.delete(url);
    images.set(url, image);
    return Promise.resolve();
  }
  if (Date.now() - (failed.get(url) ?? -RETRY_MS) < RETRY_MS) return Promise.resolve();
  let job = loading.get(url);
  if (!job) {
    job = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        images.set(url, await createImageBitmap(await response.blob()));
        failed.delete(url);
        for (const [key, bitmap] of images) {
          if (images.size <= KEEP) break;
          bitmap.close();
          images.delete(key);
        }
      })
      .catch((e: unknown) => {
        console.warn(`Fon rasmi ochilmadi: ${url}`, e);
        failed.set(url, Date.now());
      })
      .finally(() => loading.delete(url));
    loading.set(url, job);
  }
  return job;
}

/** Tanlangan fonning katta rasmi ochilmay qolganmi. */
export function missing(id: string, aspect: Aspect): boolean {
  const found = known.get(id);
  return !!found && failed.has(fileFor(found, aspect));
}

/** Tanlangan fonning shu format uchun hozir tayyor rasmi. */
export function plateOf(backdrop: Backdrop, aspect: Aspect, media: Media): Plate {
  const { id } = backdrop;
  if (id.startsWith(UPLOADED)) return { key: id, image: media.get(id.slice(UPLOADED.length))?.bitmap ?? null, focus: CENTRE };
  const found = known.get(id);
  if (!found) return { key: '', image: null, focus: CENTRE };
  // format almashganda yangi fayl yuklanguncha ikkinchisi turadi: gradient miltillamaydi
  const wanted = fileFor(found, aspect);
  const other = isTall(aspect) ? found.landscape : found.portrait;
  const url = images.has(wanted) || !images.has(other) ? wanted : other;
  return { key: url, image: images.get(url) ?? null, focus: found.focus ?? CENTRE };
}

/**
 * Fon rasmini yuklaydi va vaqt chizig‘idagi personajlarni fondan ajratadi.
 * Ajratib bo‘lmasa xato beradi; qayta chaqirish arzon (hammasi keshda).
 */
export async function prepareBackdrop(project: Project, media: Media): Promise<void> {
  const { backdrop, aspect } = project;
  if (!backdrop) return;
  const used = new Set(project.clips.map((c) => c.assetId));
  await Promise.all([
    backdrop.id.startsWith(UPLOADED)
      ? null
      : findBackground(backdrop.id).then((found) => found && loadImage(fileFor(found, aspect))),
    ...project.assets.filter((a) => used.has(a.id)).map((a) => media.cutout(a)),
  ]);
}
