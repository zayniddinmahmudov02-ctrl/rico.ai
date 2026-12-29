import './styles.css';
import { App } from './ui/app';

try {
  const app = new App();
  // avtomatik sinovlar uchun (faqat ishlab chiqish rejimida)
  if (import.meta.env.DEV) Object.assign(window, { rico: app });
} catch (e) {
  document.body.textContent = `Ilovani ishga tushirib bo‘lmadi: ${e instanceof Error ? e.message : e}`;
}
