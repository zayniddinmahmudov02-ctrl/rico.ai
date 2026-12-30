/** Brauzer sinovlari uchun umumiy tayyorgarlik: server, brauzer, sinov fayllari. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const out = join(root, 'tests', 'out');
export const fixtures = join(out, 'fixtures');
mkdirSync(fixtures, { recursive: true });

export let failures = 0;
export const check = (ok, name, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : 'XATO '} ${name}${detail ? ` — ${detail}` : ''}`);
};

export const fixture = (name) => join(fixtures, name);

/** panel qaysi bo‘limda turadi (src/ui/shell.ts dagi GROUPS) */
const GROUP = {
  media: 'media', auto: 'media', script: 'characters', backdrop: 'backdrops',
  stickers: 'elements', effects: 'elements', motion: 'elements', templates: 'elements',
  titles: 'text', subtitles: 'text', music: 'music', audio: 'sound',
  filters: 'filters', clip: 'adjust', color: 'adjust', speed: 'speed', volume: 'volume', voice: 'voice',
};

/** panelni foydalanuvchi kabi tugmalar bilan ochadi (kompyuter ko‘rinishida) */
export async function openPanel(page, id) {
  if (id === 'project') {
    await page.click('#more');
    await page.click('.popup [data-menu="project"]');
    return;
  }
  await page.click(`[data-group="${GROUP[id]}"]`);
  const sub = page.locator(`.subtabs [data-tab="${id}"]`);
  if (await sub.count()) await sub.click();
}

/** Konsoldagi zararsiz xabarlar: brauzer GPU ogohlantirishlari va MediaPipe’ning ichki jurnali. */
export const NOISE = /GPU stall|Automatic fallback to software WebGL|willReadFrequently|Created TensorFlow Lite XNNPACK|^\[warning\] [WI]\d{4} [\d:.]+ +\d+ \w+\.cc:\d+\]/;

/** CHANNEL=msedge bilan Edge’da sinaladi. Doimiy profil: modellar keshi saqlanib qoladi. */
export async function start({ port = 5299, profile = 'profile', headless = true, viewport = { width: 1366, height: 657 }, built = false, args = [] } = {}) {
  const server = built
    ? await preview({ root, preview: { port, strictPort: true }, logLevel: 'error' })
    // sinov paytida fayl saqlansa sahifa o‘zi qayta yuklanib ketmasin
    : await createServer({ root, server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'error' });
  if (!built) await server.listen();
  const base = `http://localhost:${port}/`;
  const channel = process.env.CHANNEL || 'chrome';
  const context = await chromium.launchPersistentContext(join(out, `${profile}-${channel}`), {
    channel, headless, viewport, acceptDownloads: true,
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...args],
  });
  // kirish animatsiyasi sinovni sekinlatmasin
  await context.addInitScript(() => localStorage.setItem('rico.splash', 'off'));
  const page = context.pages()[0] ?? (await context.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`[${m.type()}] ${m.text()}`));
  const close = async () => {
    await context.close();
    await server.close();
  };
  return { server, context, page, base, errors, close, channel };
}

export const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

export async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: join(out, `${name}.png`) });
}

export async function makeFixtures(page) {
  const jobs = {
    'gorizontal.mp4': (f) => f.video(640, 360, 8, 210, [[0.2, 2], [3.5, 5], [6.5, 7.8]]),
    'tik.mp4': (f) => f.video(360, 640, 4, 20, [[0.1, 3.9]]),
    'rasm1.png': (f) => f.image(1200, 800, ['#123456', '#c2410c'], '1-rasm'),
    'rasm2.png': (f) => f.image(900, 1600, ['#064e3b', '#7c3aed'], '2-rasm'),
    'logo.png': (f) => f.image(300, 150, ['#fde047', '#f59e0b'], 'LOGO'),
    'musiqa.wav': (f) => f.music(12),
  };
  for (const [name, job] of Object.entries(jobs)) {
    if (existsSync(fixture(name))) continue;
    const data = await page.evaluate(async (source) => {
      const f = await import('/tests/fixtures.ts');
      return new Function(`return (${source})`)()(f);
    }, job.toString());
    writeFileSync(fixture(name), Buffer.from(data, 'base64'));
  }
  // issiq tonli LUT: qizil oshadi, ko‘k kamayadi
  const lines = ['TITLE "issiq"', 'LUT_3D_SIZE 17'];
  for (let b = 0; b < 17; b++) for (let g = 0; g < 17; g++) for (let r = 0; r < 17; r++) {
    lines.push(`${Math.min(1, (r / 16) * 1.25).toFixed(5)} ${(g / 16).toFixed(5)} ${((b / 16) * 0.6).toFixed(5)}`);
  }
  writeFileSync(fixture('issiq.cube'), lines.join('\n'));
}
