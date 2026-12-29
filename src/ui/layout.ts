/** Telefon va kompyuter joylashuvi: bir xil elementlar kerakli joyga ko‘chiriladi. */
import type { StageMode } from './stage';

export const MOBILE_QUERY = '(max-width: 900px), (pointer: coarse) and (max-height: 560px)';

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const moveChildren = (from: Element, to: Element) => {
  while (from.firstChild) to.append(from.firstChild);
};

export class Layout {
  mobile = false;
  panel = 'speech';
  /** "Nuqta"dan boshqa oxirgi ochilgan bo‘lim */
  private last = 'speech';
  private media = matchMedia(MOBILE_QUERY);

  constructor(onChange: () => void) {
    this.apply();
    this.media.addEventListener('change', () => {
      this.apply();
      onChange();
    });
  }

  show(name: string) {
    this.panel = name;
    if (name !== 'points') this.last = name;
    for (const b of document.querySelectorAll<HTMLElement>('#panels button')) b.classList.toggle('on', b.dataset.panel === name);
    for (const p of document.querySelectorAll<HTMLElement>('.panel')) p.hidden = p.dataset.panel !== name;
    document.body.classList.remove('collapsed');
  }

  /** Ko‘rinish rejimi almashganda telefonda pastki bo‘limni moslaydi. */
  follow(mode: StageMode) {
    if (!this.mobile) return;
    if (mode === 'edit' && this.panel !== 'points') this.show('points');
    else if (mode === 'preview' && this.panel === 'points') this.show(this.last);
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
      $('footer').append(timeline);
      document.body.classList.remove('collapsed');
      if (this.panel === 'points' || this.panel === 'time') this.show('speech');
    }
  }
}
