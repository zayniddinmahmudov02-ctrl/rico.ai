/** Panellar ilovadan foydalanadigan qism. */
import type { Store } from '../core/store';
import type { Asset } from '../core/types';
import type { Media } from '../media/library';
import type { Player } from '../player/player';

export interface Selection {
  kind: 'clip' | 'audio' | 'cue' | 'title';
  id: string;
}

export type Report = (ratio: number | null, text: string) => void;

export interface Ctx {
  store: Store;
  media: Media;
  player: Player;
  selection: Selection | null;
  select(selection: Selection | null): void;
  toast(message: string, error?: boolean): void;
  /** Uzoq ish: modal oyna, progress va bekor qilish. Bekor qilinsa yoki xato bo‘lsa undefined. */
  job<T>(title: string, work: (report: Report, signal: AbortSignal) => Promise<T>): Promise<T | undefined>;
  /** `place` — vaqt chizig‘iga ham qo‘shilsin */
  importFiles(files: File[], place: boolean, options?: { faces?: boolean; backdrop?: boolean }): Promise<Asset[]>;
  addToTimeline(assetId: string): void;
}

export interface Panel {
  element: HTMLElement;
  update(): void;
}
