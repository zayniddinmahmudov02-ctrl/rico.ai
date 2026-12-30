/**
 * «Loyihalarim»: har bir loyiha IndexedDB’da alohida yozuv. Media fayllar umumiy omborda,
 * loyiha o‘chirilganda boshqalarida ishlatilmaydigan fayllari ham o‘chadi.
 */
import { dbDelete, dbGet, dbGetAll, dbPut } from './db';
import { emptyProject, uid, type Project } from './types';

export interface SavedProject {
  id: string;
  name: string;
  /** oxirgi o‘zgarish, ms */
  updated: number;
  thumbnail?: string;
  project: Project;
}

const PREFIX = 'p:';
const ACTIVE = 'active';
/** bitta loyihali eski versiya shu kalitga yozgan */
const LEGACY = 'current';

/** Hech narsa qo‘shilmagan loyiha ro‘yxatga tushmaydi. */
export const hasContent = (p: Project) => !!(p.assets.length || p.overlays?.length || p.titles.length || p.cues.length || p.script.text.trim());

/** yangilari oldinda */
export async function listProjects(): Promise<SavedProject[]> {
  const all = await dbGetAll<SavedProject>('project', IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`));
  return all.sort((a, b) => b.updated - a.updated);
}

export const getProject = (id: string) => dbGet<SavedProject>('project', PREFIX + id);
export const putProject = (saved: SavedProject) => dbPut('project', PREFIX + saved.id, saved);

/** sahifa yangilanganda ochiladigan loyiha */
export const activeId = () => dbGet<string>('project', ACTIVE);
export const setActive = (id: string) => dbPut('project', ACTIVE, id);

export function nextName(list: SavedProject[]): string {
  const numbers = list.map((s) => Number(/^Loyiha (\d+)$/.exec(s.name)?.[1] ?? 0));
  return `Loyiha ${Math.max(0, ...numbers) + 1}`;
}

/** Eski versiyadagi yagona loyihani ro‘yxatga ko‘chiradi. */
export async function migrateLegacy() {
  const old = await dbGet<Project>('project', LEGACY);
  if (!old) return;
  const project = { ...emptyProject(), ...old };
  if (old.version === 1 && hasContent(project)) {
    const id = uid();
    await putProject({ id, name: nextName(await listProjects()), updated: Date.now(), project });
    await setActive(id);
  }
  await dbDelete('project', LEGACY);
}

const filesOf = (saved: SavedProject) => saved.project.assets.map((a) => a.id);

/** Barcha loyihalarda ishlatiladigan fayllar. */
export const usedFiles = async () => new Set((await listProjects()).flatMap(filesOf));

/** `keep` — hozir ochiq loyihaning fayllari: ular hali yozilmagan bo‘lishi mumkin. */
export async function deleteProjects(ids: string[], keep: string[]) {
  const all = await listProjects();
  const gone = all.filter((s) => ids.includes(s.id));
  const used = new Set([...keep, ...all.filter((s) => !ids.includes(s.id)).flatMap(filesOf)]);
  for (const { id } of gone) await dbDelete('project', PREFIX + id);
  for (const file of new Set(gone.flatMap(filesOf))) if (!used.has(file)) await dbDelete('files', file);
}

// Qaysi loyiha qaysi oynada ochiq: boshqa oynadagisi o‘chirib yuborilmasin.
const lockName = (id: string) => `rico-loyiha:${id}`;
let release: (() => void) | undefined;

export function holdProject(id: string) {
  release?.();
  const held = new Promise<void>((resolve) => (release = resolve));
  void navigator.locks?.request(lockName(id), { mode: 'shared' }, () => held);
}

/** `mine` — bu oyna ham o‘sha loyihani ushlab turibdi. */
export async function openElsewhere(id: string, mine: boolean): Promise<boolean> {
  const held = (await navigator.locks?.query())?.held ?? [];
  return held.filter((lock) => lock.name === lockName(id)).length > (mine ? 1 : 0);
}
