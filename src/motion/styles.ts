/** Motion turlari: har birida kamera harakati, shader ko‘rinishi va ovoz effektlari. */
import type { MotionStyleId } from '../core/types';

export type SfxName =
  | 'whoosh' | 'swish' | 'impact' | 'boom' | 'riser' | 'pop' | 'boing' | 'click' | 'beep' | 'blip'
  | 'power' | 'glitch' | 'zap' | 'chime' | 'sparkle' | 'tape' | 'punch' | 'type';

/** Kliplar almashgan joydagi kamera effekti. */
export type CutEffect = 'zoom' | 'bounce' | 'glitch' | 'spin' | 'fade' | 'whip' | 'soft' | 'tape' | 'punch' | 'twirl';

export interface MotionStyle {
  id: MotionStyleId;
  label: string;
  note: string;
  /** asosiy rang (subtitr ajratish rangi ham) va ikkinchi rang */
  accent: string;
  second: string;
  camera: {
    /** klip davomida sekin yaqinlashish/uzoqlashish */
    drift: number;
    /** urg‘uda yaqinlashish koeffitsiyenti */
    punch: number;
    /** urg‘uda silkinish, kadr ulushida */
    shake: number;
    cut: CutEffect;
  };
  /** butun video bo‘ylab turadigan ko‘rinish */
  look: { rgb: number; grain: number; scan: number; vignette: number };
  /** voqea turiga qarab chalinadigan effektlar; `word` — har yangi subtitrda */
  sounds: { intro: SfxName[]; cut: SfxName[]; beat: SfxName[]; title: SfxName[]; word?: SfxName };
}

export const MOTION_STYLES: readonly MotionStyle[] = [
  {
    id: 'futuristik', label: 'Futuristik', note: 'HUD, skaner, raqamli ovoz',
    accent: '#00e5ff', second: '#7c4dff',
    camera: { drift: 0.06, punch: 1.12, shake: 0, cut: 'zoom' },
    look: { rgb: 0, grain: 0, scan: 0.05, vignette: 0.3 },
    sounds: { intro: ['power'], cut: ['whoosh'], beat: ['beep'], title: ['power'] },
  },
  {
    id: 'animatik', label: 'Animatik', note: 'Multfilm chiziqlari, sakrash',
    accent: '#ffd23f', second: '#ff5d8f',
    camera: { drift: 0.03, punch: 1.1, shake: 0, cut: 'bounce' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0 },
    sounds: { intro: ['boing'], cut: ['swish', 'boing'], beat: ['pop'], title: ['boing'], word: 'pop' },
  },
  {
    id: 'glitch', label: 'Glitch', note: 'Buzilgan signal, kiber',
    accent: '#00ffa3', second: '#ff2bd6',
    camera: { drift: 0.04, punch: 1.14, shake: 0.006, cut: 'glitch' },
    look: { rgb: 0.0022, grain: 0.05, scan: 0.08, vignette: 0.25 },
    sounds: { intro: ['glitch'], cut: ['glitch', 'zap'], beat: ['zap'], title: ['glitch'] },
  },
  {
    id: 'neon', label: 'Neon', note: 'Yorqin chiziqlar, tungi',
    accent: '#ff3df2', second: '#3df2ff',
    camera: { drift: 0.07, punch: 1.1, shake: 0, cut: 'spin' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0.45 },
    sounds: { intro: ['power', 'chime'], cut: ['whoosh'], beat: ['sparkle'], title: ['chime'] },
  },
  {
    id: 'kino', label: 'Kino', note: 'Sokin kamera, qora hoshiya',
    accent: '#e9c46a', second: '#ff9a3c',
    camera: { drift: 0.11, punch: 1.05, shake: 0, cut: 'fade' },
    look: { rgb: 0, grain: 0.07, scan: 0, vignette: 0.55 },
    sounds: { intro: ['boom'], cut: ['riser', 'boom'], beat: [], title: ['boom'] },
  },
  {
    id: 'dinamik', label: 'Dinamik', note: 'Keskin zoom, tezlik chiziqlari',
    accent: '#ffe600', second: '#ff3b30',
    camera: { drift: 0.04, punch: 1.22, shake: 0.012, cut: 'whip' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0.2 },
    sounds: { intro: ['impact'], cut: ['whoosh', 'impact'], beat: ['swish'], title: ['impact'] },
  },
  {
    id: 'minimal', label: 'Minimal', note: 'Ingichka chiziq, yumshoq',
    accent: '#2fd6a4', second: '#ffffff',
    camera: { drift: 0.045, punch: 1.06, shake: 0, cut: 'soft' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0 },
    sounds: { intro: ['chime'], cut: ['swish'], beat: ['click'], title: ['click'] },
  },
  {
    id: 'retro', label: 'Retro VHS', note: 'Kasseta, REC, 80-yillar',
    accent: '#ffb703', second: '#fb5607',
    camera: { drift: 0.03, punch: 1.08, shake: 0.003, cut: 'tape' },
    look: { rgb: 0.0028, grain: 0.12, scan: 0.2, vignette: 0.35 },
    sounds: { intro: ['tape'], cut: ['tape'], beat: ['blip'], title: ['blip'], word: 'type' },
  },
  {
    id: 'komiks', label: 'Komiks', note: 'BUM! yulduzlar, qalin hoshiya',
    accent: '#ffdd00', second: '#ff3b30',
    camera: { drift: 0.02, punch: 1.18, shake: 0.008, cut: 'punch' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0 },
    sounds: { intro: ['punch'], cut: ['swish', 'punch'], beat: ['punch'], title: ['punch'], word: 'pop' },
  },
  {
    id: 'bayram', label: 'Bayram', note: 'Konfetti, jarangli ovoz',
    accent: '#ff4d8d', second: '#4cc9f0',
    camera: { drift: 0.05, punch: 1.1, shake: 0, cut: 'twirl' },
    look: { rgb: 0, grain: 0, scan: 0, vignette: 0 },
    sounds: { intro: ['pop', 'sparkle'], cut: ['swish', 'sparkle'], beat: ['sparkle'], title: ['pop', 'chime'] },
  },
];

export const motionStyle = (id: string | undefined): MotionStyle | null => MOTION_STYLES.find((s) => s.id === id) ?? null;
