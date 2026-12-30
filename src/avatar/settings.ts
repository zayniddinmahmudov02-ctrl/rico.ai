/** Taqdimotchi modeli sozlamasi: shu brauzerda saqlanadi (loyiha fayliga yozilmaydi). */
import { HttpModel, parseLink, type PresenterModel } from './model';

export type AvatarMode = 'cloud' | 'local' | 'off';

export interface AvatarSettings {
  /** asosiy model; 'off' — rasm qimirlamaydi */
  mode: AvatarMode;
  /** ulanish kodlari (manzil#kalit) */
  cloud: string;
  local: string;
  quality: 'standart' | 'yuqori';
}

const KEY = 'rico.avatar';

export const defaultSettings = (): AvatarSettings => ({ mode: 'cloud', cloud: '', local: '', quality: 'standart' });

export function loadSettings(): AvatarSettings {
  try {
    return { ...defaultSettings(), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AvatarSettings>) };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: AvatarSettings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

/** Ishlatiladigan modellar: avval tanlangani, keyin ulanish kodi bor zaxirasi. */
export function modelsFor(settings: AvatarSettings): PresenterModel[] {
  if (settings.mode === 'off') return [];
  const order: ('cloud' | 'local')[] = settings.mode === 'cloud' ? ['cloud', 'local'] : ['local', 'cloud'];
  return order.flatMap((kind) => {
    const link = parseLink(settings[kind]);
    if (!link) return [];
    return [new HttpModel(kind === 'cloud' ? 'Bulut modeli' : 'Lokal model', link, settings.quality)];
  });
}
