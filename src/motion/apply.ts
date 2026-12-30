/** Motion turini yoqish, almashtirish va o‘chirish. */
import type { MotionStyleId, Project } from '../core/types';
import { motionStyle } from './styles';

/** `null` — o‘chirish: subtitr ko‘rinishi motion’dan oldingi holiga qaytadi. */
export function applyMotion(project: Project, id: MotionStyleId | null): void {
  const style = id ? motionStyle(id) : null;
  const { subtitle, motionEdit } = project;
  if (!style) {
    // foydalanuvchi subtitr uslubini o‘zi almashtirgan bo‘lsa, tanlovi qoladi
    if (motionEdit && subtitle.preset.startsWith('m-')) Object.assign(subtitle, motionEdit.before);
    project.motionEdit = null;
    return;
  }
  const before = motionEdit?.before ?? { preset: subtitle.preset, highlight: subtitle.highlight };
  project.motionEdit = { style: style.id, before };
  subtitle.preset = `m-${style.id}`;
  subtitle.highlight = style.accent;
}
