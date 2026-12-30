/** Rasmdagi yuz haqidagi toza hisob-kitoblar (brauzersiz sinaladi). */
import { TEMPLATE } from '../../portret/src/face/template';
import { place, placeAudio, type Placed } from '../core/timeline';
import type { Clip, DetectedFace, Face, Project } from '../core/types';

/** Qo‘lda belgilangan nuqtalar andozaga mosmi (to‘liqmi). */
export const manualFace = (face: Face | undefined): face is Face =>
  !!face && face.points.length === TEMPLATE.length && face.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

/** Avtomatik topilganlardan tanlangani. */
export const autoFace = (face: Face | undefined): DetectedFace | null =>
  face?.found?.[face.selected ?? 0] ?? face?.found?.[0] ?? null;

/** Jonlantirsa bo‘ladimi. */
export const hasFace = (face: Face | undefined): face is Face => !!face && (!!autoFace(face) || manualFace(face));

/** Yuzning rasmdagi o‘rni. */
export function faceBox(face: DetectedFace) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < face.mesh.length; i += 3) {
    x0 = Math.min(x0, face.mesh[i]);
    y0 = Math.min(y0, face.mesh[i + 1]);
    x1 = Math.max(x1, face.mesh[i]);
    y1 = Math.max(y1, face.mesh[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Eng katta yuz — boshida shu tanlanadi. */
export function largest(faces: DetectedFace[]): number {
  const areas = faces.map((f) => faceBox(f)).map((b) => b.w * b.h);
  return Math.max(0, areas.indexOf(Math.max(...areas)));
}

/** Natija sifatini pasaytiradigan holatlar. */
export function faceWarnings(face: DetectedFace): string[] {
  const out: string[] = [];
  if (Math.abs(face.yaw) > 18) out.push('Yuz yondan olingan — og‘iz va ko‘z harakati noto‘g‘ri chiqishi mumkin. Old tomondan olingan rasm yaxshiroq.');
  if (face.mouthOpen > 0.11 || face.jawOpen > 0.3) out.push('Rasmda og‘iz ochiq — lab harakati sun’iy ko‘rinishi mumkin. Og‘zi yopiq rasm yaxshiroq.');
  return out;
}

/** Ovozi (nutq) bor kliplar. */
export function voicedClips(project: Project, placed: Placed[] = place(project.clips)): Set<string> {
  // yashirilgan nutq eshitilmaydi — og‘iz ham qimirlamaydi
  if (project.tracks.voice?.hidden) return new Set();
  const voices = placeAudio(project, placed).filter((a) => a.item.role === 'voice' && a.item.volume);
  return new Set(placed
    .filter((p) => voices.some((a) => a.start < p.end - 0.05 && a.end > p.start + 0.05))
    .map((p) => p.clip.id));
}

/**
 * Klip «gapiradimi»: foydalanuvchi tanlamagan bo‘lsa — yuz bor va klip vaqtida
 * nutq bor bo‘lsa, o‘zi yoqiladi.
 */
export const talks = (clip: Clip, face: Face | undefined, voiced: boolean): boolean => hasFace(face) && (clip.talk ?? voiced);

/** Gapiradigan kliplar. */
export function talkingClips(project: Project, placed: Placed[] = place(project.clips)): Set<string> {
  const voiced = voicedClips(project, placed);
  const faces = new Map(project.assets.filter((a) => a.kind === 'image').map((a) => [a.id, a.face]));
  return new Set(placed.filter((p) => talks(p.clip, faces.get(p.clip.assetId), voiced.has(p.clip.id))).map((p) => p.clip.id));
}

/**
 * Gapiruvchi yoki matndan yaratilgan video: kliplarning navbatma-navbat
 * yaqinlashib-uzoqlashishi o‘rniga butun video davomida bitta sekin zoom.
 */
export const calmVideo = (project: Project, talking: Set<string> = talkingClips(project)): boolean =>
  talking.size > 0 || !!project.script;

/** butun video davomidagi zoom: 1,00 dan 1,05 gacha, ikki uchida sekinlashib */
export function videoZoom(t: number, total: number): number {
  const u = Math.max(0, Math.min(1, t / (total || 1)));
  return 1 + 0.05 * u * u * (3 - 2 * u);
}
