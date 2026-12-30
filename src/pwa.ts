/** Kompyuterga ilova sifatida o‘rnatish, internetsiz ochish va fayllarni ilova bilan ochish. */
import type { App } from './ui/app';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LaunchParams {
  files: FileSystemFileHandle[];
}

declare global {
  interface Window {
    launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void };
  }
}

export function setupPwa(app: App) {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { type: 'module' }).catch((e) => console.warn('Ilova keshi yoqilmadi', e));
  }

  const install = document.querySelector<HTMLButtonElement>('#install')!;
  let deferred: InstallPrompt | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    install.hidden = false;
  });
  install.addEventListener('click', async () => {
    if (!deferred) return;
    await deferred.prompt();
    if ((await deferred.userChoice).outcome === 'accepted') install.hidden = true;
    deferred = null;
  });
  window.addEventListener('appinstalled', () => {
    install.hidden = true;
    app.toast('Rico AI o‘rnatildi: uni Boshlash menyusidan yoki ish stolidan ochishingiz mumkin.');
  });

  // Explorer’da «Bilan ochish → Rico AI»
  window.launchQueue?.setConsumer(async ({ files }) => {
    if (!files?.length) return;
    await app.ready;
    await app.importFiles(await Promise.all(files.map((f) => f.getFile())), true);
  });
}
