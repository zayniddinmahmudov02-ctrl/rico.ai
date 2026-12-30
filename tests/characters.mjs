/**
 * Personajlar va mimika — haqiqiy Chrome/Edge’da: node tests/characters.mjs
 * AI modeli yuklanmaydi (ovoz e2e.mjs ai da sinaladi). Natija: tests/out/personajlar.jpg, emotsiyalar.jpg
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
const idle = (ms = 500) => page.waitForTimeout(ms);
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
        rows.push({ name: `${c.id}-${dress}`, faces: found.length, warn: found[0] ? faceWarnings(found[0]) : [], gender: asset.face?.gender === c.gender,
          width: box ? box.w / asset.width : 0, portrait: asset.height > asset.width * 1.5 });
        g.drawImage(media.get(asset.id).bitmap, i * 200, k * 356, 200, 356);
      }
    }
    return { rows, sheet: sheet.toDataURL('image/jpeg', 0.9).split(',')[1] };
  }, present);
  save('personajlar.jpg', all.sheet);
  const bad = all.rows.filter((r) => r.faces !== 1 || r.warn.length || !r.gender || r.width < 0.25 || !r.portrait);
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

  section('Mimika');
  await page.locator('.tl-item.clip').click();
  await page.click('#right [data-tab="clip"]');
  const options = await page.locator('#mood option').count();
  check(options >= 21, 'klip bo‘limida 20 dan ortiq mimika', String(options));
  await page.selectOption('#mood', 'hayrat');
  p = await project();
  check(p.clips[0].talk === true && p.clips[0].mood[0].emotion === 'hayrat', 'tanlangan mimika klipga yozildi, yuz jonlandi');
  await idle(400);
  await shot(page, 'personaj-hayrat');

  // har bir mimika: xotirjam holatdan farqi va ko‘zdan kechirish uchun yuz kesimlari
  const gallery = await rico(async () => {
    const { EMOTIONS } = await import('/src/face/emotions.ts');
    const { faceBox } = await import('/src/face/face.ts');
    const { store, player, media } = window.rico;
    const clip = () => store.project.clips[0];
    const picture = store.project.assets.find((a) => a.id === clip().assetId);
    const box = faceBox(picture.face.found[0]);
    const canvas = document.querySelector('#preview');
    const scale = Math.max(canvas.width / picture.width, canvas.height / picture.height);
    const side = Math.max(box.w, box.h) * scale * 1.35;
    const cx = canvas.width / 2 + (box.x + box.w / 2 - picture.width / 2) * scale;
    const cy = canvas.height / 2 + (box.y + box.h / 2 - picture.height / 2) * scale;
    const sheet = document.createElement('canvas');
    sheet.width = 240 * 6;
    sheet.height = 262 * Math.ceil(EMOTIONS.length / 6);
    const g = sheet.getContext('2d');
    g.fillStyle = '#111';
    g.fillRect(0, 0, sheet.width, sheet.height);
    let neutral = null;
    const diffs = [];
    for (const [i, e] of EMOTIONS.entries()) {
      clip().mood = [{ at: -1, emotion: e.id }];
      clip().talk = true;
      store.commit();
      player.seek(0.55);
      await new Promise((r) => setTimeout(r, 120));
      const data = player.snapshot();
      const image = new ImageData(new Uint8ClampedArray(data), canvas.width, canvas.height);
      const bitmap = await createImageBitmap(image);
      const [x, y] = [i % 6 * 240, Math.floor(i / 6) * 262];
      g.drawImage(bitmap, cx - side / 2, cy - side / 2, side, side, x, y, 240, 240);
      g.fillStyle = '#fff';
      g.font = '15px sans-serif';
      g.fillText(e.label, x + 8, y + 256);
      if (!neutral) neutral = data;
      else {
        let changed = 0;
        for (let k = 0; k < data.length; k += 4) if (Math.abs(data[k] - neutral[k]) + Math.abs(data[k + 1] - neutral[k + 1]) > 40) changed++;
        diffs.push({ id: e.id, changed });
      }
    }
    return { diffs, sheet: sheet.toDataURL('image/jpeg', 0.92).split(',')[1] };
  });
  save('emotsiyalar.jpg', gallery.sheet);
  const weak = gallery.diffs.filter((d) => d.changed < 300);
  check(!weak.length, 'har bir mimika ekranda ko‘rinadi', weak.map((d) => `${d.id}: ${d.changed} px`).join(', ') || `eng kami ${Math.min(...gallery.diffs.map((d) => d.changed))} px`);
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
