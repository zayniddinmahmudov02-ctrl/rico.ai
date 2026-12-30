/**
 * Reels xavfsiz zonasi chiziqlari: ko‘rish oynasi ustidagi DOM qatlam, shuning
 * uchun eksportga tushmaydi. Chegaralar Meta tavsiyasiga yaqin: tepada 14%,
 * pastda 35%, yonlarda 6% — u yerda ilova tugmalari va tavsif turadi.
 */
import { h } from './dom';
import { icon } from './icons';

export const SAFE_ZONE = { top: 0.14, bottom: 0.35, side: 0.06 };
const KEY = 'rico.guides';

const percent = (v: number) => `${v * 100}%`;

export function setupGuides() {
  const { top, bottom, side } = SAFE_ZONE;
  const layer = h('div', { id: 'guides', 'aria-hidden': 'true' },
    h('div', { class: 'safe', style: `top:${percent(top)};bottom:${percent(bottom)};left:${percent(side)};right:${percent(side)}` }),
    h('span', {}, 'Reels xavfsiz zonasi'));
  const toggle = h('button', { type: 'button', id: 'guidesToggle', class: 'quiet desktop-only', title: 'Reels xavfsiz zonasi chiziqlari', 'aria-label': 'Xavfsiz zona' }, icon('frame', 18));
  let on = localStorage.getItem(KEY) !== 'off';
  let portrait = true;
  const apply = () => {
    layer.hidden = !(on && portrait);
    toggle.hidden = !portrait;
    toggle.setAttribute('aria-pressed', String(on));
  };
  toggle.addEventListener('click', () => {
    on = !on;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    apply();
  });
  document.querySelector('#screen')!.append(layer);
  document.querySelector('#zoomOut')!.before(toggle);
  apply();
  return (is916: boolean) => {
    portrait = is916;
    apply();
  };
}
