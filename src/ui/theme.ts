/**
 * Kun (oq-yashil) va tun (qora-yashil) rejimi. Ranglar styles.css dagi o‘zgaruvchilarda,
 * bu yerda faqat `data-theme` almashadi va tanlov brauzerda saqlanadi.
 */
import { icon } from './icons';
import { DESKTOP } from './shell';

export type Theme = 'light' | 'dark';

const KEY = 'rico.theme';
/** brauzer manzil qatorining rangi: yuqori panel bilan bir xil (--panel) */
const BAR: Record<Theme, string> = { light: '#ffffff', dark: '#16191f' };

export function setupTheme(): void {
  const button = document.querySelector<HTMLButtonElement>('#theme')!;
  const show = (theme: Theme) => {
    document.documentElement.dataset.theme = theme;
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = BAR[theme];
    document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content = theme;
    // tugma o‘tiladigan rejimni ko‘rsatadi
    const label = theme === 'light' ? 'Tun rejimi' : 'Kun rejimi';
    button.replaceChildren(icon(theme === 'light' ? 'moon' : 'sun'));
    button.title = label;
    button.setAttribute('aria-label', label);
  };
  // tanlanmagan bo‘lsa — kun rejimi
  let theme: Theme = localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  show(theme);
  button.addEventListener('click', () => {
    theme = theme === 'light' ? 'dark' : 'light';
    localStorage.setItem(KEY, theme);
    show(theme);
  });

  // kompyuterda o‘ngdagi amallar qatorida; telefonda chapda, chunki o‘ngda joy yo‘q
  const wide = matchMedia(DESKTOP);
  const place = () => {
    if (wide.matches) document.querySelector('#install')!.before(button);
    else document.querySelector('#help')!.after(button);
  };
  wide.addEventListener('change', place);
  place();
}
