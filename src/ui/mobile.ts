/** Telefonga xos qism: ko‘rinishi — ../mobile.css, bo‘sh ekrandagi «Fayl qo‘shish». */
import '../mobile.css';
import type { Ctx } from './context';
import { pickFiles } from './dom';
import { ACCEPT } from './mediaPanel';

export function setupMobile(app: Pick<Ctx, 'importFiles'>) {
  document.querySelector('#emptyAdd')!.addEventListener('click', async () => {
    const files = await pickFiles(ACCEPT, true);
    if (files.length) await app.importFiles(files, true);
  });
}
