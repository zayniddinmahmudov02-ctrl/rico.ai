/**
 * Personajlar va kiyim — haqiqiy Chrome/Edge’da: node tests/characters.mjs
 * AI modeli yuklanmaydi (ovoz e2e.mjs ai da sinaladi). Natija: tests/out/personajlar.jpg
 */
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
const present = readdirSync(new URL('../public/characters', import.meta.url));
rmSync(join(out, `chars-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'chars', port: 5321 });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const save = (name, base64) => writeFileSync(join(out, name), Buffer.from(base64, 'base64'));

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);

  section('Personajlar');
  await page.click('#left [data-tab="script"]');
  const cards = page.locator('.characters .character');
  await page.waitForFunction(() => [...document.querySelectorAll('.characters img')].every((i) => i.complete));
  const loaded = await rico(() => [...document.querySelectorAll('.characters img')].filter((i) => i.naturalWidth > 0).length);
  check(await cards.count() === 10 && loaded === 10, 'o‘nta personaj rasmi bilan', `${await cards.count()} karta, ${loaded} rasm`);

  const all = await rico(async (present) => {
    const { CHARACTERS } = await import('/src/characters/catalog.ts');
    const { characterAsset } = await import('/src/features/characters.ts');
    const { faceBox, faceWarnings } = await import('/src/face/face.ts');
    const { media, store } = window.rico;
    const rows = [];
    const sheet = document.createElement('canvas');
    sheet.width = 200 * 10;
    sheet.height = 356 * 2;
    const g = sheet.getContext('2d');
    for (const [i, c] of CHARACTERS.entries()) {
      for (const [k, dress] of ['norasmiy', 'rasmiy'].entries()) {
        if (!present.includes(`${c.id}-${dress}.jpg`)) continue;
        const asset = await characterAsset(store.project, media, c, dress);
        const found = asset.face?.found ?? [];
        const box = found[0] && faceBox(found[0]);
        rows.push({ name: `${c.id}-${dress}`, faces: found.length, warn: found[0] ? faceWarnings(found[0]) : [],
          width: box ? box.w / asset.width : 0, portrait: asset.height > asset.width * 1.5 });
        g.drawImage(media.get(asset.id).bitmap, i * 200, k * 356, 200, 356);
      }
    }
    return { rows, sheet: sheet.toDataURL('image/jpeg', 0.9).split(',')[1] };
  }, present);
  save('personajlar.jpg', all.sheet);
  const bad = all.rows.filter((r) => r.faces !== 1 || r.warn.length || r.width < 0.25 || !r.portrait);
  check(all.rows.length === 20, '10 personaj × 2 kiyim = 20 ta rasm', `${all.rows.length} ta`);
  check(!bad.length, 'har rasmda bittadan yuz, to‘g‘ri qaragan, og‘zi yopiq', bad.map((r) => `${r.name}: ${JSON.stringify(r)}`).join(' | '));

  section('Tanlash va kiyim rejimi');
  await page.click('.character[data-character="amara"]');
  check((await project()).script.voice === 'amara' && await page.locator('#voice').inputValue() === 'amara', 'karta bosilsa ovoz ham tanlanadi');
  await page.click('.dress [data-dress="rasmiy"]');
  await page.waitForFunction(() => window.rico.store.project.script.dress === 'rasmiy');
  check((await project()).script.manner === 'assistant_formal/warm', 'rasmiy rejimda nutq ohangi ham rasmiy');
  await page.click('#addCharacter');
  await page.waitForFunction(() => window.rico.store.project.clips.length === 1);
  let p = await project();
  const asset = () => p.assets.find((a) => a.id === p.clips[0].assetId);
  check(asset().character?.id === 'amara' && asset().character.dress === 'rasmiy', 'rasm vaqt chizig‘iga qo‘shildi', asset().name);
  await page.click('.dress [data-dress="norasmiy"]');
  await page.waitForFunction(() => {
    const s = window.rico.store.project;
    return s.assets.find((a) => a.id === s.clips[0].assetId).character.dress === 'norasmiy';
  });
  p = await project();
  check(asset().character.id === 'amara', 'rejim almashsa klipdagi kiyim almashadi', asset().name);
  await rico(() => window.rico.store.undo());
  p = await project();
  check(asset().character.dress === 'rasmiy', '«Bekor qilish» kiyimni qaytaradi');
  await shot(page, 'personaj-panel');

} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'personaj-xato').catch(() => {});
} finally {
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida kutilmagan xato yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
