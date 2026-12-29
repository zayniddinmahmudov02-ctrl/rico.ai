/** Mimika parametrlari, tayyor holatlar va vaqt chizig‘idagi kalit kadrlar. */

export const PARAMS = [
  { id: 'browL', label: 'Chap qosh', section: 'Qoshlar va peshona', min: -1, max: 1 },
  { id: 'browR', label: 'O‘ng qosh', section: 'Qoshlar va peshona', min: -1, max: 1 },
  { id: 'browInner', label: 'Qoshlarning ichki uchi', section: 'Qoshlar va peshona', min: -1, max: 1 },
  { id: 'browFurrow', label: 'Qosh chimirish', section: 'Qoshlar va peshona', min: 0, max: 1 },
  { id: 'forehead', label: 'Peshona ko‘tarilishi', section: 'Qoshlar va peshona', min: 0, max: 1 },
  { id: 'eyeL', label: 'Chap ko‘z (yumuq ↔ katta)', section: 'Ko‘zlar', min: -1, max: 1 },
  { id: 'eyeR', label: 'O‘ng ko‘z (yumuq ↔ katta)', section: 'Ko‘zlar', min: -1, max: 1 },
  { id: 'lowerLid', label: 'Pastki qovoq qisilishi', section: 'Ko‘zlar', min: 0, max: 1 },
  { id: 'gazeX', label: 'Qarash: chap ↔ o‘ng', section: 'Ko‘zlar', min: -1, max: 1 },
  { id: 'gazeY', label: 'Qarash: tepa ↔ past', section: 'Ko‘zlar', min: -1, max: 1 },
  { id: 'noseWrinkle', label: 'Burun jiyirish', section: 'Burun va yonoqlar', min: 0, max: 1 },
  { id: 'nostrilFlare', label: 'Burun teshiklari kengayishi', section: 'Burun va yonoqlar', min: 0, max: 1 },
  { id: 'cheekRaise', label: 'Yonoq ko‘tarilishi', section: 'Burun va yonoqlar', min: 0, max: 1 },
  { id: 'cheekPuff', label: 'Lunj shishirish', section: 'Burun va yonoqlar', min: 0, max: 1 },
  { id: 'smile', label: 'Lab burchaklari (xafa ↔ tabassum)', section: 'Og‘iz', min: -1, max: 1 },
  { id: 'mouthWidth', label: 'Og‘iz kengligi', section: 'Og‘iz', min: -1, max: 1 },
  { id: 'pucker', label: 'Lablarni cho‘chchaytirish', section: 'Og‘iz', min: 0, max: 1 },
  { id: 'upperLip', label: 'Yuqori lab ko‘tarilishi', section: 'Og‘iz', min: -0.5, max: 1 },
  { id: 'lowerLip', label: 'Pastki lab tushishi', section: 'Og‘iz', min: -0.5, max: 1 },
  { id: 'lipPress', label: 'Lablarni qisish', section: 'Og‘iz', min: 0, max: 1 },
  { id: 'jawOpen', label: 'Jag‘ ochilishi', section: 'Jag‘ va iyak', min: 0, max: 1 },
  { id: 'chinRaise', label: 'Iyak ko‘tarilishi', section: 'Jag‘ va iyak', min: 0, max: 1 },
  { id: 'headNod', label: 'Bosh: tepa ↔ past', section: 'Bosh va bo‘yin', min: -1, max: 1 },
  { id: 'headTurn', label: 'Bosh: chap ↔ o‘ng burilish', section: 'Bosh va bo‘yin', min: -1, max: 1 },
  { id: 'headTilt', label: 'Bosh og‘ishi', section: 'Bosh va bo‘yin', min: -1, max: 1 },
  { id: 'headShift', label: 'Bo‘yin cho‘zilishi', section: 'Bosh va bo‘yin', min: -1, max: 1 },
] as const;

export type ParamId = (typeof PARAMS)[number]['id'];
export type Pose = Record<ParamId, number>;

export const neutralPose = (): Pose => Object.fromEntries(PARAMS.map((p) => [p.id, 0])) as Pose;
export const makePose = (values: Partial<Pose>): Pose => ({ ...neutralPose(), ...values });

export const PRESETS = [
  { id: 'oddiy', label: 'Oddiy', values: {} },
  { id: 'tabassum', label: 'Tabassum', values: { smile: 0.55, cheekRaise: 0.35, lowerLid: 0.2 } },
  {
    id: 'xursand', label: 'Xursand',
    values: { smile: 1, cheekRaise: 0.8, lowerLid: 0.5, jawOpen: 0.28, mouthWidth: 0.3, browL: 0.3, browR: 0.3 },
  },
  {
    id: 'hayron', label: 'Hayron',
    values: { browL: 1, browR: 1, browInner: 0.3, eyeL: 1, eyeR: 1, jawOpen: 0.6, pucker: 0.3, forehead: 1 },
  },
  {
    id: 'jiddiy', label: 'Jiddiy',
    values: { browFurrow: 0.9, browL: -0.45, browR: -0.45, lipPress: 0.6, smile: -0.25, eyeL: -0.15, eyeR: -0.15 },
  },
] as const satisfies readonly { id: string; label: string; values: Partial<Pose> }[];

export interface Keyframe {
  id: number;
  t: number;
  preset: string;
  values: Pose;
  /** oldingi holatdan o‘tish davomiyligi, soniya */
  transition: number;
  /** "Avto mimika" qo‘shgan va hali qo‘lda o‘zgartirilmagan */
  auto?: boolean;
}

export const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** t vaqtdagi holat: asosiy holatdan boshlab kalit kadrlar ketma-ket qo‘llanadi. */
export function poseAt(t: number, base: Pose, keys: Keyframe[]): Pose {
  const out = { ...base };
  for (const k of [...keys].sort((a, b) => a.t - b.t)) {
    if (t < k.t) break;
    const w = smooth(k.transition > 0 ? (t - k.t) / k.transition : 1);
    for (const p of PARAMS) out[p.id] += ((k.values[p.id] ?? 0) - out[p.id]) * w;
  }
  return out;
}
