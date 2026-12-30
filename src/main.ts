import './render/fonts';
import './styles.css';
import { setupPwa } from './pwa';
import { runSplash } from './splash/splash';
import { setupMobile } from './ui/mobile';
import { setupTheme } from './ui/theme';
import { App } from './ui/app';
import { AudioPanel } from './ui/audioPanel';
import { AutoPanel } from './ui/autoPanel';
import { BackdropPanel } from './ui/backdropPanel';
import { ColorPanel } from './ui/colorPanel';
import { EffectPanel } from './ui/effectPanel';
import { FilterPanel } from './ui/filterPanel';
import { StickerPanel } from './ui/mediaPanel';
import { MotionPanel } from './ui/motionPanel';
import { SpeedPanel, VoicePanel, VolumePanel, ZoomPanel } from './ui/quickPanels';
import { ScriptPanel } from './ui/scriptPanel';
import { SubtitlePanel } from './ui/subtitlePanel';
import { TemplatePanel } from './ui/templatePanel';
import { TitlePanel } from './ui/titlePanel';

try {
  setupTheme();
  /** «Ovoz tanlash»dan boshqa bo‘limlarga o‘tish */
  const voice = {
    characters: () => app.panels.reveal('script'),
    speech: () => {
      app.panels.reveal('audio');
      const section = document.querySelector<HTMLDetailsElement>('[data-panel="audio"] details[data-section="tts"]');
      if (!section) return;
      section.open = true;
      section.scrollIntoView({ block: 'nearest' });
    },
  };
  // tartib bo‘lim ichidagi yorliqlar tartibini belgilaydi
  const app: App = new App([
    { id: 'auto', label: 'Avto montaj', group: 'media', create: (ctx) => new AutoPanel(ctx) },
    { id: 'script', label: 'Qahramonlar', group: 'characters', create: (ctx) => new ScriptPanel(ctx) },
    { id: 'backdrop', label: 'Fonlar', group: 'backdrops', create: (ctx) => new BackdropPanel(ctx) },
    { id: 'stickers', label: 'Stikerlar', group: 'elements', create: (ctx) => new StickerPanel(ctx) },
    { id: 'effects', label: 'Effekt', group: 'elements', create: (ctx) => new EffectPanel(ctx) },
    { id: 'motion', label: 'Motion', group: 'elements', create: (ctx) => new MotionPanel(ctx) },
    { id: 'templates', label: 'Shablon', group: 'elements', create: (ctx) => new TemplatePanel(ctx) },
    { id: 'titles', label: 'Yozuv', group: 'text', create: (ctx) => new TitlePanel(ctx) },
    { id: 'subtitles', label: 'Subtitr', group: 'text', create: (ctx) => new SubtitlePanel(ctx) },
    { id: 'music', label: 'Musiqa', group: 'music', create: (ctx) => new AudioPanel(ctx, 'music') },
    { id: 'audio', label: 'Ovoz', group: 'sound', create: (ctx) => new AudioPanel(ctx, 'sound') },
    { id: 'filters', label: 'Filtrlar', group: 'filters', create: (ctx) => new FilterPanel(ctx) },
    { id: 'color', label: 'Rang', group: 'adjust', create: (ctx) => new ColorPanel(ctx) },
    { id: 'speed', label: 'Tezlik', group: 'speed', create: (ctx) => new SpeedPanel(ctx) },
    { id: 'volume', label: 'Balandlik', group: 'volume', create: (ctx) => new VolumePanel(ctx) },
    { id: 'voice', label: 'Ovoz tanlash', group: 'voice', create: (ctx) => new VoicePanel(ctx, voice) },
    { id: 'zoom', label: 'Zoom', group: 'zoom', create: (ctx) => new ZoomPanel(ctx) },
  ]);
  setupMobile(app);
  setupPwa(app);
  runSplash(app.ready);
  // avtomatik sinovlar uchun (faqat ishlab chiqish rejimida)
  if (import.meta.env.DEV) Object.assign(window, { rico: app });
} catch (e) {
  console.error(e);
  document.body.textContent = `Ilovani ishga tushirib bo‘lmadi: ${e instanceof Error ? e.message : e}`;
}
