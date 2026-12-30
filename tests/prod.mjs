/**
 * Cloudflare’ga chiqadigan yig‘ilma (dist/) CSP sarlavhalari bilan:
 *   npm run build && npm run check:prod
 * Brauzerning o‘z AAC kodlovchisi ataylab o‘chiriladi — zaxira kodlovchi (WASM, blob: worker) sinaladi.
 * Modellar Hugging Face’dan shu manzil uchun alohida yuklanadi (Cache API manzilga bog‘liq).
 */
import { join } from 'node:path';
import { ALL_FORMATS, FilePathSource, Input } from 'mediabunny';
import { build } from 'vite';
import { check, failures, fixture, out, root, shot, start, NOISE } from './browser.mjs';

// chizilgan sinov yuzi: yig‘ilgan saytda /portret moduli yo‘q, shu yerda alohida yig‘iladi
const [{ output }] = await build({
  configFile: false, logLevel: 'silent', publicDir: false,
  build: { write: false, lib: { entry: join(root, 'portret/src/face/testFace.ts'), formats: ['iife'], name: 'TestFace' } },
});

const { page, base, errors, close, context } = await start({ profile: 'prod', port: 5274, built: true });
await context.addInitScript(() => {
  const original = AudioEncoder.isConfigSupported.bind(AudioEncoder);
  AudioEncoder.isConfigSupported = async (config) =>
    config.codec.startsWith('mp4a') ? { supported: false, config } : original(config);
});
const requested = [];
page.on('request', (r) => requested.push(r.url()));
const toast = (text, timeout = 600_000) => page.waitForSelector(`#toast:has-text("${text}")`, { timeout });
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForSelector('#addMedia');
  check(await page.evaluate(() => crossOriginIsolated), 'yig‘ilma: COOP/COEP ishlaydi');
  check(await page.evaluate(() => !('rico' in window)), 'sinov yordamchisi yig‘ilmaga kirmagan');

  // kompyuterga o‘rnatiladigan ilova (PWA)
  const cdp = await context.newCDPSession(page);
  const { errors: manifestErrors, data } = await cdp.send('Page.getAppManifest');
  const manifest = JSON.parse(data ?? '{}');
  check(!manifestErrors.length && manifest.display === 'standalone' && manifest.file_handlers?.length === 1,
    'manifest: alohida oyna, fayllarni ilova bilan ochish', manifestErrors.map((e) => e.message).join(' | '));
  // oldingi sinovdan qolgan eski versiya yangisini kuttirib qo‘ymasin
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const key of await caches.keys()) if (key.startsWith('rico-ai-app-')) await caches.delete(key);
  });
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForSelector('#addMedia');
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker ilova fayllarini saqladi');
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  check(!installabilityErrors.length, 'Chrome/Edge ilovani o‘rnatishga ruxsat beradi',
    installabilityErrors.map((e) => e.errorId).join(', '));

  // oldingi yugurishdan qolgan loyiha bo‘lmasin
  await page.click('#right [data-tab="project"]');
  await page.click('#newProject');
  await page.waitForSelector('#empty:not([hidden])');
  await choose('#addMedia', [fixture('narrator_news.mp4')]);
  await page.waitForSelector('.tl-item.clip');

  await page.click('#left [data-tab="subtitles"]');
  let started = Date.now();
  await page.click('#transcribe');
  await toast('ta subtitr yozildi');
  check(await page.locator('.cue-row').count() > 15, 'subtitr modeli CSP ostida yuklandi va ishladi',
    `${((Date.now() - started) / 1000).toFixed(0)} s`);

  await page.click('#left [data-tab="script"]');

  // ulanish kodi maydoni (parol turi): qo‘yish va o‘chirish ilova yorliqlariga tutilmasin
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.selectOption('#avatarMode', 'cloud');
  await page.evaluate(() => navigator.clipboard.writeText('https://misol.modal.run#kod'));
  await page.click('#avatarLink');
  await page.keyboard.press('Control+V');
  await page.keyboard.type(' sjk');
  await page.keyboard.press('Backspace');
  const typed = await page.inputValue('#avatarLink');
  check(typed === 'https://misol.modal.run#kod sj', 'ulanish kodini qo‘yish, yozish va o‘chirish mumkin', typed);
  await page.fill('#avatarLink', '');
  await page.press('#avatarLink', 'Tab');
  await page.evaluate(() => localStorage.removeItem('rico.avatar'));

  await page.fill('#script', 'Salom! Bu yig‘ilgan saytdagi sinov.\n\nIkkinchi sahna, 2026-yil.');
  started = Date.now();
  await page.click('#createVideo');
  await toast('Video tayyor');
  check(await page.locator('.tl-item.clip').count() === 2, 'ovoz modeli CSP ostida yuklandi va ishladi',
    `${((Date.now() - started) / 1000).toFixed(0)} s`);
  await shot(page, 'prod-1');

  // internetsiz: ilova ham, AI modellari ham kompyuterdan ochiladi
  await page.waitForSelector('#saved:has-text("Saqlandi")');
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#addMedia');
  await page.waitForSelector('.tl-item.clip');
  const state = await page.evaluate(async () => ({
    isolated: crossOriginIsolated,
    // navigator.onLine sinov rejimida ishonchsiz: haqiqiy tashqi so‘rov yuboramiz
    online: await fetch('https://huggingface.co/api/whoami', { cache: 'no-store' }).then(() => true, () => false),
  }));
  await shot(page, 'prod-offline');
  check(state.isolated && !state.online, 'internetsiz ochildi (COOP/COEP saqlangan)', JSON.stringify(state));
  await page.click('#left [data-tab="subtitles"]');
  await page.click('#transcribe');
  await toast('ta subtitr yozildi', 120_000);
  check(true, 'internetsiz subtitr yozildi');

  // yuzni aniqlash: MediaPipe shu CSP ostida, internetsiz
  const face = await page.evaluate(`(() => { ${output[0].code}; const c = document.createElement('canvas'); TestFace.drawTestFace(c); return c.toDataURL().split(',')[1]; })()`);
  const clips = await page.locator('.tl-item.clip').count();
  await page.click('#left [data-tab="media"]');
  await choose('#addMedia', [{ name: 'yuz.png', mimeType: 'image/png', buffer: Buffer.from(face, 'base64') }]);
  await page.waitForFunction((n) => document.querySelectorAll('.tl-item.clip').length > n, clips, { timeout: 90_000 });
  await page.locator('.tl-item.clip').last().click();
  await page.click('#right [data-tab="clip"]');
  // tugma faqat rasmda yuz topilgan bo‘lsa chiqadi
  check(await page.locator('#animateClip').isVisible(), 'internetsiz yuz avtomatik topildi (MediaPipe, CSP ostida)');
  await shot(page, 'prod-yuz');

  await page.click('#export');
  await page.selectOption('#quality', '720');
  await page.click('#startExport');
  await page.waitForSelector('#downloadLink, dialog .progress p:has-text("Xato")', { timeout: 300_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#downloadLink')]);
  const path = join(out, 'prod-eksport.mp4');
  await file.saveAs(path);
  const input = new Input({ source: new FilePathSource(path), formats: ALL_FORMATS });
  const audio = await input.getPrimaryAudioTrack();
  const codec = audio ? await audio.getCodec() : null;
  check(codec === 'aac' && requested.some((u) => u.includes('aac-encoder')), 'internetsiz eksport, AAC zaxira kodlovchisi bilan', String(codec));
  input.dispose();
  await page.click('#closeExport');

  // «Ovoz» bo‘limidagi matndan ovoz: personaj ovozida, keshdagi model bilan
  await page.click('#right [data-tab="audio"]');
  const voices = await page.locator('.tl-item.audio.voice').count();
  await page.locator('details[data-section="tts"] summary').click();
  await page.fill('#ttsText', 'Assalomu alaykum, bu matndan ovoz sinovi.');
  await page.selectOption('#ttsVoice', 'jasur');
  await page.click('#ttsRun');
  await page.waitForFunction((n) => document.querySelectorAll('.tl-item.audio.voice').length > n, voices, { timeout: 300_000 });
  check(true, 'matndan ovoz (personaj ovozi) vaqt chizig‘iga qo‘shildi');

  // shovqin tozalash (RNNoise WASM), shriftlar, shablon musiqasi va muqova — CSP ostida, internetsiz
  await page.locator('.tl-item.audio.voice').first().click();
  await page.click('#right [data-tab="clip"]');
  await page.getByLabel('Shovqinni tozalash').check();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 300_000 });
  check(await page.getByLabel('Shovqinni tozalash').isChecked(), 'shovqin tozalash yig‘ilmada ishladi');
  await page.click('#left [data-tab="titles"]');
  await page.click('#addTitle');
  await page.selectOption('#titleFont', 'russo');
  await page.waitForFunction(() => [...document.fonts].some((f) => f.family.includes('Russo') && f.status === 'loaded'), null, { timeout: 30_000 });
  check(true, 'yozuv shrifti yig‘ilmadan yuklandi');
  await page.click('#left [data-tab="templates"]');
  await page.click('[data-template="stories"]');
  await toast('Shablon qo‘llandi', 60_000);
  check(await page.locator('.tl-item.audio.music').count() === 1, 'shablon: o‘z musiqamiz va yozuvlar');
  const [cover] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.click('#makeCover')]);
  await cover.saveAs(join(out, 'prod-muqova.png'));
  check(cover.suggestedFilename() === 'muqova.png', 'muqova PNG');
  await shot(page, 'prod-studio');
  await context.setOffline(false);
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'prod-xato').catch(() => {});
} finally {
  const real = errors.filter((e) => !NOISE.test(e) && !/ERR_INTERNET_DISCONNECTED/.test(e));
  check(!real.length, 'konsolda xato yo‘q (CSP buzilishi ham)', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
