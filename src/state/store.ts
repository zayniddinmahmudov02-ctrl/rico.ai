/** Loyiha holati va bekor qilish / qaytarish tarixi. */
import { defaultAd, type AdSettings } from '../ad/settings';
import { neutralPose, type Keyframe, type Pose } from '../anim/pose';
import { defaultMotion, type MotionSettings } from '../anim/motion';
import type { FramingMode } from '../anim/frame';
import type { Pt } from '../face/template';
import { defaultTeeth, type TeethSettings } from '../mouth/settings';
import type { WordInfo } from '../speech/align';
import type { TimedPhone } from '../speech/visemes';

export interface Asset {
  name: string;
  dataUrl: string;
}

export interface EditState {
  points: Pt[];
  text: string;
  phones: TimedPhone[];
  words: WordInfo[];
  base: Pose;
  keyframes: Keyframe[];
  motion: MotionSettings;
  framing: FramingMode;
  ring: number;
  ad: AdSettings;
  /** og‘iz ichi: Erkak/Ayol tishlari, o‘lchami va balandligi */
  teeth: TeethSettings;
}

export interface ProjectState extends EditState {
  image: Asset | null;
  audio: Asset | null;
  /** fon musiqasi */
  music: Asset | null;
}

export const emptyState = (): ProjectState => ({
  image: null, audio: null, music: null, ad: defaultAd(), points: [], text: '', phones: [], words: [], base: neutralPose(), keyframes: [],
  motion: defaultMotion(), framing: 'auto', ring: 1.22, teeth: defaultTeeth(),
});

/** Katta fayllar (rasm, ovoz) nusxalanmaydi — havola sifatida saqlanadi. */
interface Snapshot {
  image: Asset | null;
  audio: Asset | null;
  music: Asset | null;
  json: string;
}

const snapshot = (s: ProjectState): Snapshot => {
  const { image, audio, music, ...rest } = s;
  return { image, audio, music, json: JSON.stringify(rest) };
};

const restore = (s: Snapshot): ProjectState => ({
  ...(JSON.parse(s.json) as EditState), image: s.image, audio: s.audio, music: s.music,
});

const same = (a: Snapshot, b: Snapshot) =>
  a.image === b.image && a.audio === b.audio && a.music === b.music && a.json === b.json;

export class Store {
  state: ProjectState = emptyState();
  private current = snapshot(this.state);
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private listeners: (() => void)[] = [];

  subscribe(fn: () => void) {
    this.listeners.push(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  /** Tugallangan amaldan keyin chaqiriladi: tarixga bitta qadam qo‘shadi. */
  commit() {
    const next = snapshot(this.state);
    if (!same(next, this.current)) {
      this.past.push(this.current);
      if (this.past.length > 200) this.past.shift();
      this.current = next;
      this.future = [];
    }
    this.emit();
  }

  /** Yangi loyiha: tarix tozalanadi. */
  reset(state: ProjectState) {
    this.state = state;
    this.current = snapshot(state);
    this.past = [];
    this.future = [];
    this.emit();
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.current);
    this.current = prev;
    this.state = restore(prev);
    this.emit();
  }

  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.current);
    this.current = next;
    this.state = restore(next);
    this.emit();
  }
}
