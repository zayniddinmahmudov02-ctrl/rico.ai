/**
 * «O‘z rasmim»: yuklangan rasm tanlangan personaj ovozida gapiradi, mimika rasmga qo‘llanadi.
 *   node tests/photo.mjs [rasm.jpg]
 * AI ovoz va moslashtirish modellari yuklanmaydi: o‘rniga sun’iy tovush qaytadi, so‘ralgan ovoz esa tekshiriladi.
 */
import { readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, settle, shot, start, NOISE } from './browser.mjs';

rmSync(join(out, `photo-${process.env.CHANNEL || 'chrome'}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'photo', port: 5344 });
const project = () => page.evaluate(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};
const make = async () => {
  await page.evaluate(() => (window.requests = []));
  await page.click('#createVideo');
  await page.waitForSelector('#toast:has-text("Video tayyor")', { timeout: 60_000 });
};

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await page.evaluate(() => window.rico.ready);
  await makeFixtures(page);
  const drawn = await page.evaluate(async () => {
    const { drawTestFace } = await import('/portret/src/face/testFace.ts');
    const canvas = document.createElement('canvas');
    drawTestFace(canvas);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const given = process.argv[2];
  const face = given
    ? { name: basename(given), mimeType: 'image/jpeg', buffer: readFileSync(given) }
    : { name: 'men.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') };
  await page.evaluate(async () => {
    const { asr, tts } = await import('/src/ai/client.ts');
    asr.call = async () => ({ words: [], letters: [] });
    tts.call = async ({ items, voice }) => {
      window.requests.push(voice);
      return items.map(() => Float32Array.from({ length: 24000 * 1.6 }, (_, i) => 0.3 * Math.sin(i / 20) * Math.abs(Math.sin(i / 1900))));
    };
  });

  section('Rasm tanlash');
  await page.click('#left [data-tab="script"]');
  check(await page.locator('#photoUpload').isHidden(), 'odatda personaj rejimi');
  await page.click('[data-source="rasm"]');
  check((await project()).script.photo === '' && await page.locator('#photoUpload').isVisible(), '«O‘z rasmim» rejimi yoqildi');
  await page.fill('#script', 'Salom, men rasmdan gapiraman.\n\n[hayrat] Voy, qanday chiroyli!');
  await page.click('#createVideo');
  check(await page.locator('#toast:has-text("Avval gapiradigan rasmni yuklang")').count() === 1, 'rasm yo‘q bo‘lsa, aytiladi');
  await choose('#photoUpload', [face]);
  await page.waitForFunction(() => window.rico.store.project.script.photo, null, { timeout: 90_000 });
  let p = await project();
  const photo = p.script.photo;
  const asset = () => p.assets.find((a) => a.id === photo);
  check(asset().name === face.name && asset().face.found.length === 1, 'yuklangan rasm o‘zi tanlandi, yuz topildi');
  check(await page.locator(`.photos .face.on[data-photo="${photo}"]`).count() === 1, 'rasm bo‘limda belgilangan holda ko‘rinadi');

  section('Personajdan faqat ovoz');
  await page.click('.character[data-character="nigora"]');
  p = await project();
  check(p.script.voice === 'nigora' && p.script.photo === photo, 'personaj tanlansa, rasm o‘zgarmaydi');
  check(asset().face.gender === 'ayol', 'tishlar ovoz jinsiga moslashdi');
  check(await page.locator('#addCharacter').isHidden(), 'personaj rasmi taklif qilinmaydi');
  await make();
  p = await project();
  const asked = await page.evaluate(() => window.requests);
  check(p.clips.length === 2 && p.clips.every((c) => c.assetId === photo), 'hamma sahnada yuklangan rasm');
  check(asked.length === 1 && asked[0].base === 'f1' && asked[0].pitch === 0.9, 'ovoz — tanlangan personajniki', JSON.stringify(asked[0]));
  check(!p.assets.some((a) => a.character), 'personaj rasmi loyihaga qo‘shilmadi');
  check(p.clips.every((c) => c.talk) && p.clips[1].mood?.[0].emotion === 'hayrat', 'rasm gapiradi, matndagi mimika klipga yozildi');
  await settle(page);
  await shot(page, 'rasmim-panel');

  section('Mimika rasmda ko‘rinadi');
  const changed = await page.evaluate(async () => {
    const { store, player } = window.rico;
    const { place } = await import('/src/core/timeline.ts');
    const at = place(store.project.clips)[1].start + 1.2;
    const take = async () => {
      player.seek(at);
      await new Promise((r) => setTimeout(r, 400));
      return new Uint8ClampedArray(player.snapshot());
    };
    const mood = store.project.clips[1].mood;
    const lively = await take();
    // bo‘sh ro‘yxat — xotirjam yuz (mood yo‘q bo‘lsa, emotsiya matndan tanlanadi)
    store.project.clips[1].mood = [];
    store.commit();
    const calm = await take();
    store.project.clips[1].mood = mood;
    store.commit();
    await take();
    let n = 0;
    for (let k = 0; k < calm.length; k += 4) if (Math.abs(calm[k] - lively[k]) + Math.abs(calm[k + 1] - lively[k + 1]) > 40) n++;
    return n;
  });
  check(changed > 300, 'hayrat xotirjam yuzdan farq qiladi', `${changed} px`);
  await shot(page, 'rasmim-hayrat');

  section('Boshqa rasm va oddiy ovoz');
  await choose('#photoUpload', [fixture('rasm1.png')]);
  await page.waitForFunction((id) => window.rico.store.project.script.photo !== id, photo, { timeout: 90_000 });
  check(await page.locator('#photoMark').isVisible(), 'yuz topilmasa, qo‘lda belgilash taklif qilinadi');
  await page.click(`[data-photo="${photo}"]`);
  await page.selectOption('#voice', 'm1');
  p = await project();
  check(p.script.photo === photo && asset().face.gender === 'erkak', 'oddiy ovoz bilan ham ishlaydi');
  await page.locator('.scene select').nth(2).selectOption({ label: 'rasm1.png' });
  await make();
  p = await project();
  check(p.clips[0].assetId === photo && p.assets.find((a) => a.id === p.clips[1].assetId).name === 'rasm1.png', 'alohida sahnaga boshqa rasm qo‘ysa bo‘ladi');

  section('Saqlash va orqaga qaytish');
  await page.waitForSelector('#saved:has-text("Saqlandi")');
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await page.evaluate(() => window.rico.ready);
  await page.click('#left [data-tab="script"]');
  check((await project()).script.photo === photo && await page.locator('.photos .face.on').count() === 1, 'qayta ochilganda tanlov joyida');
  const blank = await page.evaluate(() => {
    const c = document.querySelector('.photos .face.on canvas');
    return !c.getContext('2d').getImageData(0, 0, 96, 96).data.some((v) => v);
  });
  check(!blank, 'kichik rasm ham chizildi');
  await page.click('[data-source="personaj"]');
  p = await project();
  check(p.script.photo === undefined && await page.locator('#photoUpload').isHidden(), 'personaj rejimiga qaytadi');

  section('Telefon');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  if (!await page.locator('[data-source="rasm"]').isVisible()) await page.locator('[data-tab="script"]:visible').first().click();
  await page.click('[data-source="rasm"]');
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(wide <= 0 && await page.locator('#photoUpload').isVisible(), 'telefon kengligiga sig‘adi');
  await shot(page, 'rasmim-telefon');
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'rasmim-xato').catch(() => {});
} finally {
  // personaj rasmlari alohida sinaladi (characters.mjs)
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida kutilmagan xato yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
