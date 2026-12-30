/** Telefon joylashuvi: bo‘limlar tugmalari va panel varag‘i. Ko‘rinishi — ../mobile.css */
import '../mobile.css';
import type { Ctx } from './context';
import { button, pickFiles } from './dom';
import { ACCEPT } from './mediaPanel';

export function setupMobile(app: Pick<Ctx, 'importFiles'>) {
  const { body } = document;
  const close = () => delete body.dataset.sheet;

  for (const side of ['left', 'right']) {
    const tabs = document.querySelector(`#${side} > .tabs`)!;
    // tik ekranda pastki qator eni tugmalardagi yozuv uzunligiga qarab taqsimlanadi
    const letters = [...tabs.children].reduce((sum, tab) => sum + tab.textContent!.length + 1, 0);
    body.style.setProperty(`--${side}-tabs`, `${letters}fr`);
    body.style.setProperty(`--${side}-n`, String(tabs.childElementCount));
    // capture: tugma o‘z holatini o‘zgartirishidan oldin o‘qiladi
    tabs.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest('button');
      if (!tab) return;
      // ochiq bo‘lim qayta bosilsa, varaq yopiladi
      if (body.dataset.sheet === side && tab.classList.contains('on')) close();
      else body.dataset.sheet = side;
    }, true);
  }
  body.append(button('✕', close, { id: 'sheetClose', class: 'narrow-only', 'aria-label': 'Panelni yopish' }));

  document.querySelector('#emptyAdd')!.addEventListener('click', async () => {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await app.importFiles(files, true);
  });
}
