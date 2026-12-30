/** Tayyor personaj rasmini loyihaga olib kirish va kiyimini almashtirish. */
import { character, DRESS, portraitUrl, type Character } from '../characters/catalog';
import type { Asset, Dress, Project } from '../core/types';
import type { Media } from '../media/library';

/** Loyihada shu kiyimdagi rasm bo‘lsa o‘shani, aks holda ilovadagi fayldan yangisini qaytaradi. */
export async function characterAsset(project: Project, media: Media, who: Character, dress: Dress): Promise<Asset> {
  const have = project.assets.find((a) => a.character?.id === who.id && a.character.dress === dress);
  if (have && media.get(have.id)) return have;
  const response = await fetch(portraitUrl(who, dress, import.meta.env.BASE_URL));
  // topilmagan fayl o‘rniga sahifa qaytishi mumkin
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new Error(`Personaj rasmi ochilmadi: ${who.name}. «O‘z rasmim»ni tanlab, rasm yuklasangiz ham bo‘ladi.`);
  }
  const label = DRESS.find(([id]) => id === dress)![1].toLowerCase();
  const asset = await media.import(new File([await response.blob()], `${who.name} (${label}).jpg`, { type: 'image/jpeg' }));
  asset.character = { id: who.id, dress };
  if (asset.face) asset.face.gender = who.gender;
  return asset;
}

/**
 * Vaqt chizig‘idagi personaj kliplarini boshqa kiyimga o‘tkazish uchun kerakli
 * rasmlarni tayyorlaydi. Natijani `applyDress` loyihaga yozadi.
 */
export async function dressAssets(project: Project, media: Media, dress: Dress): Promise<Map<string, Asset>> {
  const swaps = new Map<string, Asset>();
  for (const clip of project.clips) {
    const asset = project.assets.find((a) => a.id === clip.assetId);
    const who = asset?.character && asset.character.dress !== dress ? character(asset.character.id) : null;
    if (asset && who && !swaps.has(asset.id)) swaps.set(asset.id, await characterAsset(project, media, who, dress));
  }
  return swaps;
}

export function applyDress(project: Project, swaps: Map<string, Asset>): void {
  for (const next of swaps.values()) {
    if (!project.assets.some((a) => a.id === next.id)) project.assets.push(next);
  }
  for (const clip of project.clips) {
    const next = swaps.get(clip.assetId);
    if (next) clip.assetId = next.id;
  }
}
