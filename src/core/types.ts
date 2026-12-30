/** Loyiha ma’lumotlari. Hammasi oddiy JSON: undo va saqlash shu nusxalarga tayanadi. */

export type Aspect = '9:16' | '16:9' | '1:1' | '4:5';
export type AssetKind = 'video' | 'image' | 'audio' | 'lut';

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  size: number;
  /** video va ovoz uchun, soniyada */
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** rasmdagi yuz nuqtalari («Yuzni belgilash») */
  face?: Face;
  /** tayyor personaj rasmi (src/characters/catalog.ts) */
  character?: { id: string; dress: Dress };
  /** «Fon» bo‘limida yuklangan fon rasmi: sahnalarga va personaj o‘rniga olinmaydi */
  backdrop?: boolean;
  /** ovoz faylida har harfning vaqti (forced alignment): og‘iz shunga qarab qimirlaydi */
  align?: LetterTime[];
}

/** [harf, boshlanish, tugash] — fayl vaqtida, soniya; probel — so‘z chegarasi */
export type LetterTime = [string, number, number];

/** personaj kiyimi: rasmiy yoki norasmiy */
export type Dress = 'rasmiy' | 'norasmiy';

export type EmotionId =
  | 'neytral' | 'tabassum' | 'quvonch' | 'kulgi' | 'hayrat' | 'lol' | 'qiziqish' | 'hayajon' | 'mehr' | 'faxr'
  | 'uyalish' | 'ishonch' | 'jiddiy' | 'oylash' | 'shubha' | 'tushunmaslik' | 'xavotir' | 'qorquv' | 'gamgin'
  | 'xafa' | 'jahl' | 'asabiylik' | 'jirkanish' | 'charchoq' | 'uyqu' | 'kozqisish' | 'kinoya' | 'minnatdor'
  | 'osoyishta' | 'savol' | 'ogohlantirish' | 'taklif' | 'samimiyat' | 'hamdardlik' | 'qatiyat' | 'tantana';

/** `at` — klipning manba vaqti (subtitr va ovoz bilan bir xil o‘lchov), shu paytdan boshlab ifoda */
export interface Mood {
  at: number;
  emotion: EmotionId;
  /** 0…1; berilmasa 1 */
  strength?: number;
  /** shu ifoda bosh irg‘ash bilan boshlanadi */
  nod?: boolean;
  /** shu ifoda tegishli gap (ro‘yxatda ko‘rsatish uchun) */
  text?: string;
}

export interface Face {
  /** qo‘lda belgilangan nuqtalar: rasm pikselida, yuz andozasi tartibida (portret/src/face/template.ts) */
  points: { x: number; y: number }[];
  /** tish va til to‘plami */
  gender: 'erkak' | 'ayol';
  /** avtomatik topilgan yuzlar, chapdan o‘ngga; bo‘sh ro‘yxat — qidirilgan, topilmagan */
  found?: DetectedFace[];
  /** `found` ichidan gapiradigani */
  selected?: number;
}

export interface DetectedFace {
  /** 478 nuqta (MediaPipe: 468 yuz + 10 qorachiq), rasm pikselida: [x, y, z, …]; eski loyihalarda 468 */
  mesh: number[];
  /** yon tomonga burilish, gradus */
  yaw: number;
  /** ichki lablar orasi / og‘iz kengligi */
  mouthOpen: number;
  /** MediaPipe blendshape */
  jawOpen: number;
}

export type FilterId =
  | 'none' | 'kino' | 'issiq' | 'sovuq' | 'oqqora' | 'vintage' | 'yorqin' | 'mat'
  | 'sepiya' | 'tungi' | 'pastel' | 'dramatik' | 'zumrad';

/** egri chiziq nuqtasi: kirish va chiqish 0…1 */
export interface CurvePoint {
  x: number;
  y: number;
}
export type CurveChannel = 'm' | 'r' | 'g' | 'b';
export type Curves = Partial<Record<CurveChannel, CurvePoint[]>>;

export interface ColorSettings {
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  /** yashil-pushti muvozanati («Avto rang» ishlatadi) */
  tint: number;
  filter: FilterId;
  filterStrength: number;
  lut: string | null;
  lutStrength: number;
  /** quyidagilar eski loyihalarda yo‘q: 0 deb olinadi */
  exposure?: number;
  shadows?: number;
  highlights?: number;
  sharpness?: number;
  vignette?: number;
  /** 8 rang oralig‘i (qizil … pushti) × [tus, to‘yinganlik, yorqinlik], −1…1 */
  hsl?: [number, number, number][];
  curves?: Curves;
}

export type TransitionType = 'none' | 'fade' | 'black' | 'slide' | 'slideUp' | 'wipe' | 'zoom' | 'circle' | 'white' | 'blur' | 'spin';
export type MotionType = 'none' | 'zoomIn' | 'zoomOut';

export interface SpeedPoint {
  /** klip uzunligidagi o‘rin, 0…1 */
  p: number;
  /** tezlik, 0.1…10 */
  v: number;
}

export interface Speed {
  /** o‘zgarmas tezlik; `curve` bo‘lsa ishlatilmaydi */
  rate: number;
  curve?: SpeedPoint[];
  reverse?: boolean;
}

export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'back' | 'hold';

/** Bitta keyframe hamma harakatlanadigan qiymatlarni saqlaydi. */
export interface Keyframe {
  /** element boshidan, soniya */
  at: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  /** filtr kuchi */
  strength: number;
  /** shu nuqtadan keyingisigacha */
  ease: Ease;
}

export type MaskType = 'linear' | 'mirror' | 'circle' | 'rect' | 'heart' | 'star';

export interface Mask {
  type: MaskType;
  /** markazdan siljish, tasvir o‘lchami ulushida */
  x: number;
  y: number;
  size: number;
  /** gradus */
  rotation: number;
  feather: number;
  invert: boolean;
}

export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'add' | 'difference' | 'softlight';

/** Rang bo‘yicha fonni shaffof qilish (yashil ekran). */
export interface Chroma {
  color: string;
  similarity: number;
  smooth: number;
  spill: number;
}

/** Videodagi odam fondan ajratiladi (MediaPipe). */
export interface Cutbg {
  mode: 'blur' | 'color' | 'image';
  color: string;
  /** mode = image: fon rasmi */
  asset?: string;
}

/** Barqarorlashtirish: manba vaqti bo‘yicha har `step` soniyadagi tuzatish (kadr ulushida). */
export interface Stabilization {
  step: number;
  from: number;
  dx: number[];
  dy: number[];
  zoom: number;
}

export type VoiceEffect = 'baland' | 'past' | 'robot' | 'aks' | 'zal' | 'telefon';

/** Asosiy (video/rasm) yo‘lakdagi klip. Kliplar ketma-ket turadi, orasida bo‘shliq yo‘q. */
export interface Clip {
  id: string;
  assetId: string;
  /** manbadagi boshlanish, soniya */
  in: number;
  duration: number;
  volume: number;
  /** auto — nisbat juda farq qilsa to‘liq, aks holda to‘ldirib ko‘rsatiladi */
  fit: 'auto' | 'cover' | 'contain';
  motion: MotionType;
  /** oldingi klipdan shu klipga o‘tish */
  transition: { type: TransitionType; duration: number };
  color: ColorSettings;
  /** «Gapirtirish»: rasmdagi yuz nutqqa qarab qimirlaydi; yo‘q bo‘lsa — yuz va nutq bo‘lsa o‘zi yoqiladi */
  talk?: boolean;
  /** yuz ifodasi, vaqt bo‘yicha tartiblangan; yo‘q bo‘lsa — xotirjam */
  mood?: Mood[];
  /** qirqish, burish, ko‘zgu, o‘lcham va joy; yo‘q bo‘lsa — kadrga o‘zicha joylashadi */
  transform?: Transform;
  /** yo‘q bo‘lsa — 1x, oldinga */
  speed?: Speed;
  /** muzlatilgan kadr: butun klip davomida `in` dagi kadr */
  freeze?: boolean;
  opacity?: number;
  /** boshida qorong‘idan paydo bo‘lish va oxirida so‘nish, soniya */
  fadeIn?: number;
  fadeOut?: number;
  keys?: Keyframe[];
  mask?: Mask;
  chroma?: Chroma;
  cutbg?: Cutbg;
  stab?: Stabilization;
  /** ovozidagi shovqinni tozalash */
  denoise?: boolean;
  voice?: VoiceEffect;
}

/** Tasvirning kadrdagi ko‘rinishi. */
export interface Transform {
  /** markazning kadr markazidan siljishi, kadr kengligi / balandligi ulushida */
  x: number;
  y: number;
  /** asosiy klipda — kadrga moslangan o‘lchamga nisbatan; ustki qatlamda — kenglik, kadr kengligi ulushida */
  scale: number;
  /** soat strelkasi bo‘yicha, gradus */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  /** qirqiladigan chetlar, manba o‘lchami ulushida: chap, yuqori, o‘ng, past */
  crop: { l: number; t: number; r: number; b: number };
}

/** Asosiy yo‘lak ustidagi qatlam. Ro‘yxatda birinchisi eng pastda. */
export interface LayerTrack extends TrackFlags {
  id: string;
}

/** Ustki qatlamdagi video, rasm yoki stiker. Vaqti — vaqt chizig‘i vaqti: asosiy klip surilsa, joyida qoladi. */
export interface Overlay {
  id: string;
  layerId: string;
  /** yuklangan fayl; tayyor stikerda null */
  assetId: string | null;
  /** tayyor stiker id si (src/render/stickers.ts) */
  sticker?: string;
  start: number;
  duration: number;
  /** video ichidagi boshlanish */
  in: number;
  volume: number;
  opacity: number;
  fadeIn?: number;
  fadeOut?: number;
  transform: Transform;
  keys?: Keyframe[];
  mask?: Mask;
  chroma?: Chroma;
  blend?: BlendMode;
}

export interface TrackFlags {
  /** yashirilgan yo‘lak videoda ham, ovozda ham qatnashmaydi */
  hidden?: boolean;
  /** qulflangan yo‘lakdagi elementlarni tanlab yoki surib bo‘lmaydi */
  locked?: boolean;
}

/** doimiy yo‘laklar; ustki qatlamlar o‘z bayroqlarini `LayerTrack` da saqlaydi */
export type FixedTrack = 'main' | 'title' | 'cue' | 'voice' | 'music' | 'sfx' | 'effect';

export type EffectId = 'xira' | 'glitch' | 'silkinish' | 'zoom' | 'chaqnash' | 'vhs' | 'piksel' | 'kozgu' | 'radial';

/** Asosiy video ustidagi vaqtli effekt. Vaqt — vaqt chizig‘i vaqti. */
export interface Effect {
  id: string;
  type: EffectId;
  start: number;
  duration: number;
  /** 0…1 */
  strength: number;
}

/** kadrni to‘ldirmagan tasvir atrofidagi fon */
export interface Canvas {
  fill: 'blur' | 'color';
  color: string;
}

/** Musiqa, nutq (AI yoki yozilgan ovoz) yoki tovush effekti. */
export interface AudioClip {
  id: string;
  assetId: string;
  role: 'music' | 'voice' | 'sfx';
  /** bog‘langan asosiy klip: u surilsa, ovoz ham suriladi */
  anchor: string | null;
  /** anchor bo‘lsa — o‘sha klipning manba vaqti, aks holda vaqt chizig‘i vaqti */
  start: number;
  in: number;
  duration: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  /** manba tugasa qaytadan boshlanadi va video oxirigacha davom etadi */
  loop: boolean;
  denoise?: boolean;
  voice?: VoiceEffect;
}

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Bir ekranda ko‘rinadigan subtitr. Vaqtlar AudioClip.start bilan bir xil o‘lchovda. */
export interface Cue {
  id: string;
  anchor: string | null;
  words: Word[];
}

/** «Motion» bo‘limidagi 10 tur (ta’riflari — src/motion/styles.ts). */
export type MotionStyleId =
  | 'futuristik' | 'animatik' | 'glitch' | 'neon' | 'kino'
  | 'dinamik' | 'minimal' | 'retro' | 'komiks' | 'bayram';

/** `m-…` — motion turiga tegishli animatsiyali subtitr. */
export type SubtitlePreset = 'klassik' | 'soz' | 'quti' | 'karaoke' | 'katta' | 'neon' | `m-${MotionStyleId}`;

/**
 * Motion edit: faqat tur saqlanadi. Animatsiya, ovoz effektlari va grafikalar
 * vaqt chizig‘idan har safar qayta hisoblanadi, kliplarga tegilmaydi.
 */
export interface MotionEdit {
  style: MotionStyleId;
  /** o‘chirilganda qaytadigan subtitr ko‘rinishi */
  before: { preset: SubtitlePreset; highlight: string };
}

export type FontId = 'tizim' | 'sora' | 'montserrat' | 'oswald' | 'playfair' | 'caveat' | 'russo';

export type TextAnimation = 'none' | 'fade' | 'pop' | 'slideUp' | 'slideLeft' | 'zoom' | 'type' | 'bounce';

export interface SubtitleStyle {
  preset: SubtitlePreset;
  font?: FontId;
  size: number;
  position: 'top' | 'middle' | 'bottom';
  /** blok markazining balandligi (kadr ulushida, yuqoridan); yo‘q bo‘lsa — `position` bo‘yicha */
  y?: number;
  highlight: string;
}

/** Kadr ustidagi katta yozuv yoki narx yorlig‘i. Vaqt — vaqt chizig‘i vaqti. */
export interface Title {
  id: string;
  text: string;
  style: 'text' | 'badge';
  /** matn rangi */
  color: string;
  /** yorliq foni yoki yozuv hoshiyasi */
  background: string;
  /** markaz, kadr ulushida: nisbat o‘zgarsa ham joyi saqlanadi */
  x: number;
  y: number;
  size: number;
  start: number;
  duration: number;
  font?: FontId;
  /** hoshiya qalinligi (1 — odatdagi) va soya kuchi (1 — odatdagi) */
  outline?: number;
  shadow?: number;
  /** yoy bo‘ylab egilish: −1 … 1 */
  arc?: number;
  rotation?: number;
  animIn?: TextAnimation;
  animOut?: TextAnimation;
}

export interface Logo {
  assetId: string;
  corner: 'tl' | 'tr' | 'bl' | 'br';
  /** kadr kengligiga nisbatan */
  size: number;
  opacity: number;
}

/** Personajning fondagi joyi. 0, 0, 1 — o‘z-o‘zidan joylashuv: pastda, markazda. */
export interface Placement {
  /** o‘ngga siljish, kadr kengligi ulushida */
  x: number;
  /** pastga siljish, kadr balandligi ulushida */
  y: number;
  scale: number;
}

/** «Fon» bo‘limi: yuzli rasm yoki shaffof PNG kliplar ortidagi fon. */
export interface Backdrop {
  /** public/assets/backgrounds/backgrounds.json dagi id yoki `asset:<fayl id si>` — yuklangani */
  id: string;
  /** xiralik: qisqa tomoni 1080 bo‘lgan kadr pikselida, 0…20 */
  blur: number;
  /** −0.5…0.5 */
  brightness: number;
  /** −1 sovuq … 1 issiq */
  temperature: number;
  /** har kadr nisbati uchun alohida */
  place: Partial<Record<Aspect, Placement>>;
}

export interface MixSettings {
  duck: boolean;
  /** nutq paytida musiqa necha dB pasayadi */
  duckDb: number;
  normalize: boolean;
  /** «Ovoz» bo‘limidagi umumiy balandliklar (1 — o‘zgarishsiz): matn ovozi, musiqa, «Motion» effektlari */
  voiceVolume: number;
  musicVolume: number;
  sfxVolume: number;
}

export interface Project {
  version: 1;
  aspect: Aspect;
  assets: Asset[];
  clips: Clip[];
  audio: AudioClip[];
  cues: Cue[];
  subtitle: SubtitleStyle;
  logo: Logo | null;
  titles: Title[];
  mix: MixSettings;
  /** «Motion» bo‘limi; yo‘q bo‘lsa — oddiy montaj */
  motionEdit?: MotionEdit | null;
  /** «Fon» bo‘limi; yo‘q bo‘lsa — rasm o‘z foni bilan */
  backdrop?: Backdrop | null;
  /** ustki qatlamlar, pastdan yuqoriga */
  layers: LayerTrack[];
  overlays: Overlay[];
  /** doimiy yo‘laklarning yashirish va qulflash holati */
  tracks: Partial<Record<FixedTrack, TrackFlags>>;
  canvas: Canvas;
  effects?: Effect[];
  /** ritm va qo‘lda qo‘yilgan belgilar, vaqt chizig‘i vaqtida, tartiblangan */
  markers?: number[];
  /** `voice` — personaj id si, oddiy ovoz («f1», «m1») yoki foydalanuvchining o‘z ovozi («my-…») */
  script: {
    text: string; voice: string; manner: string; dress?: Dress;
    /**
     * «O‘z rasmim»: hamma sahnada gapiradigan yuklangan rasm (fayl id si; bo‘sh — hali tanlanmagan).
     * Yo‘q bo‘lsa — personajning o‘z rasmi.
     */
    photo?: string;
    /** ovozga o‘qiladigan matn («Vizu Doych, A bir»); bo‘sh bo‘lsa `text` o‘qiladi */
    voiceText?: string;
    /** qo‘lda tanlangan emotsiya: ekran matnidagi gap → emotsiya */
    moods?: Record<string, EmotionId>;
    /** egasidan ruxsat borligi tasdiqlangan rasmlar (fayl id lari) */
    consent?: string[];
    /** montaj: grafik kadrlar va fon musiqasi; yo‘q bo‘lsa — yoqilgan */
    slides?: boolean;
    music?: boolean;
  };
}

export const uid = () => Math.random().toString(36).slice(2, 10);

export const defaultColor = (): ColorSettings => ({
  brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0,
  filter: 'none', filterStrength: 1, lut: null, lutStrength: 1,
});

export const defaultTransform = (scale = 1): Transform => ({
  x: 0, y: 0, scale, rotation: 0, flipH: false, flipV: false, crop: { l: 0, t: 0, r: 0, b: 0 },
});

export const emptyProject = (): Project => ({
  version: 1,
  aspect: '9:16',
  assets: [],
  clips: [],
  audio: [],
  cues: [],
  subtitle: { preset: 'soz', size: 1, position: 'bottom', highlight: '#ffd400' },
  logo: null,
  titles: [],
  mix: { duck: true, duckDb: 14, normalize: true, voiceVolume: 1, musicVolume: 1, sfxVolume: 0.5 },
  layers: [],
  overlays: [],
  tracks: {},
  canvas: { fill: 'blur', color: '#000000' },
  script: { text: '', voice: 'f1', manner: 'narrator/book' },
});
