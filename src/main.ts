import './render/fonts';
import './styles.css';
import { setupPwa } from './pwa';
import { runSplash } from './splash/splash';
import { setupMobile } from './ui/mobile';
import { App } from './ui/app';
import { AudioPanel } from './ui/audioPanel';
import { AutoPanel } from './ui/autoPanel';
import { BackdropPanel } from './ui/backdropPanel';
import { ColorPanel } from './ui/colorPanel';
import { EffectPanel } from './ui/effectPanel';
import { MotionPanel } from './ui/motionPanel';
import { ScriptPanel } from './ui/scriptPanel';
import { SubtitlePanel } from './ui/subtitlePanel';
import { TemplatePanel } from './ui/templatePanel';
import { TitlePanel } from './ui/titlePanel';

try {
  const app = new App([
    { id: 'subtitles', label: 'Subtitr', side: 'left', create: (ctx) => new SubtitlePanel(ctx) },
    { id: 'titles', label: 'Yozuv', side: 'left', create: (ctx) => new TitlePanel(ctx) },
    { id: 'motion', label: 'Motion', side: 'left', create: (ctx) => new MotionPanel(ctx) },
    { id: 'auto', label: 'Avto', side: 'left', create: (ctx) => new AutoPanel(ctx) },
    { id: 'script', label: 'Matn', side: 'left', create: (ctx) => new ScriptPanel(ctx) },
    { id: 'templates', label: 'Shablon', side: 'left', create: (ctx) => new TemplatePanel(ctx) },
    { id: 'audio', label: 'Ovoz', side: 'right', create: (ctx) => new AudioPanel(ctx) },
    { id: 'backdrop', label: 'Fon', side: 'right', create: (ctx) => new BackdropPanel(ctx) },
    { id: 'color', label: 'Rang', side: 'right', create: (ctx) => new ColorPanel(ctx) },
    { id: 'effects', label: 'Effekt', side: 'right', create: (ctx) => new EffectPanel(ctx) },
  ]);
  setupMobile(app);
  setupPwa(app);
  runSplash(app.ready);
  // avtomatik sinovlar uchun (faqat ishlab chiqish rejimida)
  if (import.meta.env.DEV) Object.assign(window, { rico: app });
} catch (e) {
  document.body.textContent = `Ilovani ishga tushirib bo‘lmadi: ${e instanceof Error ? e.message : e}`;
}
