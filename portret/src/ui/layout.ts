/**
 * Joylashuv: qadamlar, ularning bo‘limlari va telefon/kompyuter o‘rtasida
 * elementlarni ko‘chirish (bir xil elementlar kerakli joyga ko‘chiriladi).
 */
import type { StageMode } from './stage';

export const MOBILE_QUERY = '(max-width: 900px), (pointer: coarse) and (max-height: 560px)';

export type Step = 'image' | 'voice' | 'points' | 'animate' | 'export';

/** Har bir qadam: o‘ng paneldagi bo‘limlari va markaziy oyna rejimi. */
export const STEPS: { id: Step; panels: string[]; mode: StageMode }[] = [
  { id: 'image', panels: ['image'], mode: 'preview' },
  { id: 'voice', panels: ['speech', 'time'], mode: 'preview' },
  { id: 'points', panels: ['points'], mode: 'edit' },
  { id: 'animate', panels: ['face', 'motion', 'ad', 'time'], mode: 'preview' },
  { id: 'export', panels: ['export'], mode: 'preview' },
];

/** Faqat telefonda mazmunli bo‘limlar (kompyuterda ular chap panel va pastki qatorda). */
const MOBILE_PANELS = new Set(['points', 'time']);

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const moveChildren = (from: Element, to: Element) => {
  while (from.firstChild) to.append(from.firstChild);
};

export class Layout {
  mobile = false;
  panel = 'image';
  step: Step = 'image';
  /** har bir qadamda oxirgi ochilgan bo‘lim */
  private remembered: Partial<Record<Step, string>> = {};
  private media = matchMedia(MOBILE_QUERY);

  constructor(onChange: () => void) {
    this.apply();
    this.media.addEventListener('change', () => {
      this.apply();
      this.setStep(this.step);
      onChange();
    });
  }

  /** Qadam almashganda faqat shu qadam bo‘limlari ko‘rinadi. */
  setStep(step: Step) {
    this.step = step;
    document.body.dataset.step = step;
    const { panels } = STEPS.find((s) => s.id === step)!;
    for (const b of document.querySelectorAll<HTMLElement>('#panels button')) {
      b.hidden = !panels.includes(b.dataset.panel!);
    }
    const usable = panels.filter((p) => this.mobile || !MOBILE_PANELS.has(p));
    const keep = this.remembered[step];
    this.show(keep && usable.includes(keep) ? keep : usable[0] ?? panels[0]);
  }

  show(name: string) {
    this.panel = name;
    this.remembered[this.step] = name;
    for (const b of document.querySelectorAll<HTMLElement>('#panels button')) {
      b.classList.toggle('on', b.dataset.panel === name);
    }
    for (const p of document.querySelectorAll<HTMLElement>('.panel')) p.hidden = p.dataset.panel !== name;
    document.body.classList.remove('collapsed');
  }

  private apply() {
    if (this.media.matches === this.mobile) return;
    this.mobile = this.media.matches;
    document.body.classList.toggle('mobile', this.mobile);
    const tools = $('.timeline-tools');
    const timeline = $('.timeline');
    const points = $('.panel[data-panel="points"]');
    if (this.mobile) {
      moveChildren($('.left'), points);
      $('.panel[data-panel="time"]').append(timeline, tools);
    } else {
      moveChildren(points, $('.left'));
      $('.transport').append(tools);
      $('footer').prepend($('.transport'));
      $('.transport').after(timeline);
      document.body.classList.remove('collapsed');
    }
  }
}
