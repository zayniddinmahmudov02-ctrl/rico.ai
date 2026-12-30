/**
 * Rasmdagi yuzni harakatlantiradi: rasm o‘lchamidagi yashirin kanvasda to‘r
 * deformatsiyasi va Ogiz.draw bilan tish-til. Avtomatik topilgan yuz —
 * src/face/rig.ts (468 nuqta); qo‘lda belgilangani — portret/ studiyasi to‘ri.
 */
import { IDX, GROUPS, TEMPLATE, type Pt } from '../../portret/src/face/template';
import { prepareEyes } from '../../portret/src/gl/layers';
import { mouthOpening, Renderer } from '../../portret/src/gl/renderer';
import { deform } from '../../portret/src/mesh/deform';
import { buildMesh, type Mesh } from '../../portret/src/mesh/triangulate';
import { loadTeeth, teethSet } from '../../portret/src/mouth/teeth';
import type { Asset, DetectedFace, Face } from '../core/types';
import { autoFace } from '../face/face';
import { AutoRig } from '../face/rig';
import { calmBrows, neutral, type Expression } from '../face/emotions';
import type { Motion } from '../face/warp';
import { talkFrame, type Speech, type TalkFrame } from './speech';

/** yuz atrofidagi qo‘zg‘almas halqa kattaligi */
const RING = 1.22;
/** bir vaqtda o‘tishda ikkita rasm kerak; WebGL kontekstlari soni cheklangan */
const MAX_RIGS = 3;

/** Ko‘zlar orasidagi masofa juda kichik bo‘lsa, to‘r qurib bo‘lmaydi. */
export const usablePoints = (points: Pt[]) =>
  Math.hypot(points[IDX['pupilR']].x - points[IDX['pupilL']].x, points[IDX['pupilR']].y - points[IDX['pupilL']].y) > 8;

interface Rig {
  key: string;
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  mesh: Mesh;
}

const DEG = Math.PI / 180;

/** Nutq, mimika rejasi va emotsiya → 468 nuqtali to‘r harakati. */
export function motionFrom({ mouth, pose, blink, breath, shut = 0, pucker = 0 }: TalkFrame, face: Expression = neutral()): Motion {
  // M, B, P va pauzada lab yopiq qoladi, faqat ifoda bo‘lsa (hayrat, tabassum) ochiq turadi;
  // M, B, P da esa ifoda ham lablarni ochmaydi
  const free = (1 - 0.85 * mouth.close * Math.min(1, mouth.open + mouth.close)) * (1 - shut);
  // chimirilgan qosh baland ko‘tarilmaydi
  const lift = face.knit ? 0.3 : 1;
  return {
    // open = 1.15 → lablar orasi og‘iz kengligining ~34%
    gap: (mouth.open / 1.15) * 0.34 + (face.open + face.teeth) * free,
    seal: Math.max(shut, mouth.close * (face.open + face.teeth > 0.02 ? 0.35 : 1)),
    wide: Math.max(0, mouth.wide, face.wide * (1 - shut)),
    round: Math.max(mouth.round, face.round * (1 - shut)),
    tuck: mouth.tuck, pucker,
    // ifodadagi tabassum nutqdagi mayin tabassumdan ancha kuchli; o, u da lab dumaloqlanishi ustun
    smile: (pose.smile + face.smile * 2.6) * (1 - 0.6 * mouth.round),
    brow: 0, browL: pose.browL * lift, browR: pose.browR * lift,
    blink: Math.max(blink, face.droop),
    // bosh harakati yengil: bir-ikki gradus, ifodada bir necha gradus
    yaw: (pose.headTurn * 8 + face.yaw) * DEG,
    pitch: (pose.headNod * 7 + face.pitch) * DEG,
    roll: (pose.headTilt * 5 + face.roll) * DEG,
    breath,
    smirk: face.smirk, press: face.press * (1 - Math.min(1, mouth.open * 2)), pout: face.pout,
    browInner: face.browInner, browOuter: face.browOuter, knit: face.knit, skew: face.skew,
    eyeWide: face.eyeWide, squint: face.squint, wink: face.wink,
    cheek: face.cheek, nose: face.nose, sneer: face.sneer,
    gazeX: face.gazeX + pose.gazeX, gazeY: face.gazeY + pose.gazeY,
  };
}

export class Talker {
  /** sinov rejimi: nuqtalar va qiymatlar ko‘rsatiladi (eksportda yoqilmaydi) */
  debug = false;
  /** sinov rejimidagi oxirgi kadr ma’lumoti */
  info = '';
  /** tish rasmlari yuklangach ko‘rinish qayta chiziladi */
  onReady: () => void = () => {};
  onError: (message: string) => void = () => {};

  private rigs = new Map<string, Rig>();
  private autos = new Map<string, { key: string; rig: AutoRig }>();
  private marks = document.createElement('canvas');

  /** `alpha` — `bitmap` foni shaffof («Fon»): natija ham shaffof bo‘ladi */
  draw(
    asset: Asset & { face: Face }, bitmap: ImageBitmap, speech: Speech, t: number, face: Expression = neutral(), alpha = false,
  ): HTMLCanvasElement {
    const { gender } = asset.face;
    if (!teethSet(gender)) {
      loadTeeth(gender).then(() => this.onReady(), (e: unknown) => this.onError(e instanceof Error ? e.message : String(e)));
    }
    const frame = talkFrame(speech, t);
    // gapirayotgan yuzda qosh faqat hayrat, savol va urg‘uda ko‘tariladi (reja), ifodada emas
    const calm = calmBrows(face);
    const found = autoFace(asset.face);
    // shaffof nusxa alohida kesh qilinadi: WebGL kontekstining alfasi keyin o‘zgarmaydi
    const id = alpha ? `${asset.id}:fon` : asset.id;
    if (found) return this.drawAuto(id, found, bitmap, frame, gender, t, calm, alpha);

    // qo‘lda belgilangan yuz: emotsiyaning tabassum, qosh, qovoq va bosh qismi
    const pose = {
      ...frame.pose,
      smile: Math.max(-1, Math.min(1, frame.pose.smile + face.smile * 0.6)),
      browL: frame.pose.browL + (calm.browOuter + calm.browInner) * 0.4 - calm.knit * 0.5,
      browR: frame.pose.browR + (calm.browOuter + calm.browInner) * 0.4 - calm.knit * 0.5,
      headTurn: frame.pose.headTurn + face.yaw / 8,
      headNod: frame.pose.headNod + face.pitch / 7,
      headTilt: frame.pose.headTilt + face.roll / 5,
      // qo‘lda belgilangan ko‘zda qorachiq qatlami: siljish kichik bo‘lsa sun’iy ko‘rinmaydi
      gazeX: frame.pose.gazeX * 0.5,
      gazeY: frame.pose.gazeY * 0.5,
    };
    const rig = this.rig(id, asset.face.points, bitmap, alpha);
    const mouth = { ...frame.mouth, open: frame.mouth.open + (face.open + face.teeth) * 3 * (1 - frame.mouth.close) };
    const deformed = deform(rig.mesh, asset.face.points, pose, mouth, Math.max(frame.blink, face.droop), {
      autoSmile: pose.smile, breath: frame.breath,
    });
    rig.renderer.render(deformed, { tongue: frame.mouth.tongue, teeth: { gender, scale: 1, shift: 0 } }, { scale: 1, x: 0, y: 0 });
    if (!this.debug) return rig.canvas;

    const open = Math.max(...mouthOpening(rig.mesh, deformed.positions));
    this.info = `t ${t.toFixed(2)} s · tovush: ${frame.sound} · balandlik ${Math.round(frame.loud * 100)}% · og‘iz ${(open * 100).toFixed(1)}%`;
    return this.mark(rig.canvas, deformed.positions);
  }

  dispose() {
    for (const rig of this.rigs.values()) rig.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    for (const { rig } of this.autos.values()) rig.dispose();
    this.rigs.clear();
    this.autos.clear();
  }

  private drawAuto(
    id: string, face: DetectedFace, bitmap: ImageBitmap, frame: TalkFrame, gender: Face['gender'], t: number, expression: Expression,
    alpha: boolean,
  ): HTMLCanvasElement {
    const key = `${face.mesh[0]},${face.mesh[1]},${face.mesh[3]},${bitmap.width}`;
    let entry = this.autos.get(id);
    this.autos.delete(id);
    if (entry?.key !== key) {
      entry?.rig.dispose();
      entry = { key, rig: new AutoRig(face, bitmap, alpha) };
    }
    // oxirgi ishlatilgani oxirida turadi
    this.autos.set(id, entry);
    for (const [other, old] of this.autos) {
      if (this.autos.size <= MAX_RIGS) break;
      old.rig.dispose();
      this.autos.delete(other);
    }
    const canvas = entry.rig.render(motionFrom(frame, expression), frame.mouth.tongue, gender);
    if (!this.debug) return canvas;

    const { positions, warp } = entry.rig;
    this.info = `t ${t.toFixed(2)} s · tovush: ${frame.sound} · balandlik ${Math.round(frame.loud * 100)}% · og‘iz ${(warp.opening(positions) * 100).toFixed(1)}%`;
    // o‘lcham qayta berilganda kanvas tozalanadi: shaffof nusxada oldingi kadr qolmaydi
    const c = this.marks;
    c.width = canvas.width;
    c.height = canvas.height;
    const g = c.getContext('2d')!;
    g.drawImage(canvas, 0, 0);
    g.fillStyle = '#4ef2a0';
    const radius = Math.max(1.2, warp.eyeDistance / 110);
    for (let i = 0; i < 468; i++) {
      g.beginPath();
      g.arc(positions[i * 2], positions[i * 2 + 1], radius, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  private rig(id: string, points: Pt[], bitmap: ImageBitmap, alpha: boolean): Rig {
    const key = JSON.stringify(points);
    let rig = this.rigs.get(id);
    this.rigs.delete(id);
    if (rig?.key !== key) {
      const source = document.createElement('canvas');
      source.width = bitmap.width;
      source.height = bitmap.height;
      source.getContext('2d', { willReadFrequently: true })!.drawImage(bitmap, 0, 0);
      const canvas = rig?.canvas ?? document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const renderer = rig?.renderer ?? new Renderer(canvas, false, alpha);
      const mesh = buildMesh(points, { width: bitmap.width, height: bitmap.height, ring: RING });
      renderer.setImage(source);
      renderer.setMesh(mesh, prepareEyes(source, points));
      rig = { key, canvas, renderer, mesh };
    }
    // oxirgi ishlatilgani oxirida turadi
    this.rigs.set(id, rig);
    for (const [other, old] of this.rigs) {
      if (this.rigs.size <= MAX_RIGS) break;
      old.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
      this.rigs.delete(other);
    }
    return rig;
  }

  /** nuqtalar rasm ustiga chiziladi: yaqinlashtirish va moslash bilan birga yuradi */
  private mark(source: HTMLCanvasElement, positions: Float32Array): HTMLCanvasElement {
    const c = this.marks;
    c.width = source.width;
    c.height = source.height;
    const g = c.getContext('2d')!;
    g.drawImage(source, 0, 0);
    const radius = Math.max(2, Math.max(c.width, c.height) / 160);
    const colors = new Map<string, string>(GROUPS.map((group) => [group.id, group.color]));
    TEMPLATE.forEach((p, i) => {
      g.fillStyle = colors.get(p.group)!;
      g.beginPath();
      g.arc(positions[i * 2], positions[i * 2 + 1], radius, 0, Math.PI * 2);
      g.fill();
    });
    return c;
  }
}
