/**
 * «Loyihalarim»: avto saqlash, loyihalar orasida almashish, tanlab o‘chirish.
 *   npm run e2e:projects
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
// toza boshlansin: oldingi yugurishdagi loyihalar qolmasin
rmSync(join(out, `projects-${channel}`), { recursive: true, force: true });
const { page, context, base, errors, close } = await start({ profile: 'projects', port: 5302 });
const rico = (fn, arg) => page.evaluate(fn, arg);
const section = (name) => console.log(`\n— ${name}`);
const idle = (ms = 900) => page.waitForTimeout(ms);
const project = () => rico(() => structuredClone(window.rico.store.project));
const assets = async () => (await project()).assets.map((a) => a.name).join();
const records = () => rico(async () => {
  const { listProjects } = await import('/src/core/projects.ts');
  return (await listProjects()).map((s) => ({
    id: s.id, name: s.name, updated: s.updated, thumbnail: !!s.thumbnail,
    assets: s.project.assets.map((a) => a.name).join(), ids: s.project.assets.map((a) => a.id), script: s.project.script.text,
  }));
});
const files = () => rico(async () => {
  const { dbKeys } = await import('/src/core/db.ts');
  return (await dbKeys('files')).map(String).sort();
});
const load = async () => {
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
};
const reload = async () => {
  await page.reload();
  await load();
};
const choose = async (selector, names) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(names);
};
const add = async (...names) => {
  const count = (await project()).assets.length;
  await page.click('#left [data-tab="media"]');
  await choose('#addMedia', names.map(fixture));
  await page.waitForFunction((n) => window.rico.store.project.assets.length === n, count + names.length);
  await idle();
};
const openList = async () => {
  await page.click('#projects');
  await page.waitForSelector('dialog.projects .projects-grid > *');
};
const closeList = () => page.click('#closeProjects');
const card = (id) => page.locator(`dialog.projects .project[data-id="${id}"]`);
let answer = true;

try {
  page.on('dialog', (d) => (answer ? d.accept() : d.dismiss()));
  await page.goto(base);
  await load();
  await makeFixtures(page);

  section('Avto saqlash');
  await openList();
  check((await page.locator('dialog.projects .project').count()) === 0 && (await page.locator('#deleteProjects').isDisabled()),
    'boshida ro‘yxat bo‘sh, «O‘chirish» yopiq');
  await closeList();
  await add('rasm1.png', 'musiqa.wav');
  let list = await records();
  check(list.length === 1 && list[0].name === 'Loyiha 1' && list[0].assets === 'rasm1.png,musiqa.wav' && list[0].thumbnail,
    'fayl qo‘shilishi bilan loyiha o‘zi ro‘yxatga tushdi', JSON.stringify(list.map((s) => [s.name, s.assets])));
  const first = list[0].id;

  section('Eski versiyadagi loyiha');
  await rico(async (id) => {
    const { dbDelete, dbGet, dbPut } = await import('/src/core/db.ts');
    const saved = await dbGet('project', `p:${id}`);
    await dbPut('project', 'current', saved.project);
    await dbDelete('project', `p:${id}`);
    await dbDelete('project', 'active');
  }, first);
  await reload();
  list = await records();
  const legacy = await rico(async () => (await import('/src/core/db.ts')).dbGet('project', 'current'));
  check(list.length === 1 && list[0].name === 'Loyiha 1' && list[0].thumbnail && !legacy && await assets() === 'rasm1.png,musiqa.wav',
    'bitta loyihali eski saqlov ro‘yxatga ko‘chdi va ochildi');
  const one = list[0].id;

  section('Yangi loyiha');
  await page.click('#right [data-tab="project"]');
  await page.click('#newProject');
  await page.waitForFunction(() => !window.rico.store.project.assets.length);
  await idle();
  check((await records()).length === 1, 'bo‘sh loyiha ro‘yxatga tushmaydi, oldingisi o‘chmaydi');
  await reload();
  check((await project()).assets.length === 0, 'sahifa yangilansa ham yangi loyiha ochiq');
  await add('rasm2.png');
  list = await records();
  check(list.length === 2 && list[0].name === 'Loyiha 2' && list[1].id === one, 'ikkinchi loyiha alohida saqlandi', list.map((s) => s.name).join());
  const two = list[0].id;
  check((await files()).length === 3, 'ikkala loyihaning fayllari joyida');

  section('Ochish va nomlash');
  await openList();
  check((await page.locator('dialog.projects .project').count()) === 2 && (await card(two).locator('.badge').count()) === 1,
    'ikkita loyiha, ochiq turgani belgilangan');
  await card(two).locator('input[type="text"]').fill('Reklama rolik');
  await card(two).locator('input[type="text"]').press('Enter');
  await idle(400);
  check((await records()).find((s) => s.id === two).name === 'Reklama rolik', 'nom o‘zgardi');
  await shot(page, 'loyihalar');
  const before = (await records()).find((s) => s.id === one).updated;
  await card(one).locator('.open').click();
  await page.waitForSelector('dialog.projects', { state: 'detached' });
  await idle();
  check(await assets() === 'rasm1.png,musiqa.wav', 'birinchi loyiha ochildi');
  check(await rico(() => window.rico.store.project.assets.every((a) => window.rico.media.get(a.id)) && !window.rico.store.canUndo),
    'fayllari tiklandi, «Bekor qilish» boshqa loyihaga o‘tmaydi');
  check((await records()).find((s) => s.id === one).updated === before, 'ochib ko‘rish o‘zgartirilgan vaqtni yangilamaydi');
  await reload();
  check(await assets() === 'rasm1.png,musiqa.wav', 'sahifa yangilansa oxirgi ochilgan loyiha qaytadi');
  check((await records()).find((s) => s.id === two).name === 'Reklama rolik', 'nom saqlanib qoldi');

  await page.click('#left [data-tab="script"]');
  await page.locator('#script').pressSequentially('Salom dunyo');
  await idle();
  check((await records()).find((s) => s.id === one).script === 'Salom dunyo', 'matn yozilayotganda ham saqlanadi');

  section('Loyiha fayli');
  await page.click('#right [data-tab="project"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveProject')]);
  check(download.suggestedFilename() === 'Loyiha 1.rico', 'fayl loyiha nomi bilan', download.suggestedFilename());
  const path = fixture('Nusxa.rico');
  await download.saveAs(path);
  await choose('#openProject', [path]);
  await page.waitForSelector('#toast:has-text("Ochildi")');
  await idle();
  list = await records();
  check(list.length === 3 && list[0].name === 'Nusxa' && list[0].thumbnail, 'fayldan ochilgan loyiha yangi bo‘lib qo‘shildi', list.map((s) => s.name).join());
  const copy = list[0].id;

  section('Tanlab o‘chirish');
  await openList();
  await card(two).locator('input[type="checkbox"]').check();
  await card(one).locator('input[type="checkbox"]').check();
  check(/\(2\)/.test(await page.locator('#deleteProjects').textContent()) && await page.locator('#selectAll').evaluate((e) => e.indeterminate),
    'ikkitasi tanlandi');
  await shot(page, 'loyihalar-tanlash');
  answer = false;
  await page.click('#deleteProjects');
  await idle(400);
  check((await records()).length === 3, 'tasdiqlanmasa hech narsa o‘chmaydi');
  answer = true;
  await page.click('#deleteProjects');
  await page.waitForFunction(() => document.querySelectorAll('dialog.projects .project').length === 1);
  list = await records();
  check(list.length === 1 && list[0].id === copy, 'tanlangan ikkitasi o‘chdi');
  check(JSON.stringify(await files()) === JSON.stringify([...list[0].ids].sort()),
    'o‘chganlarning fayllari ham o‘chdi, umumiy fayllar qoldi', (await files()).join());
  await closeList();
  await reload();
  check((await records()).length === 1 && await rico(() => window.rico.store.project.assets.length === 2
    && window.rico.store.project.assets.every((a) => window.rico.media.get(a.id))), 'qolgan loyiha butun');

  section('Boshqa oynada ochiq loyiha');
  const other = await context.newPage();
  await other.goto(base);
  await other.waitForFunction(() => window.rico);
  await other.evaluate(() => window.rico.ready);
  await page.bringToFront();
  await openList();
  await page.locator('#selectAll').check();
  await page.click('#deleteProjects');
  await page.waitForSelector('#toast:has-text("boshqa oynada ochiq")');
  check((await records()).length === 1, 'boshqa oynada ochiq loyiha o‘chirilmaydi');
  await other.close();

  section('Ochiq loyihani o‘chirish');
  await page.click('#deleteProjects');
  await page.waitForSelector('dialog.projects .projects-grid > .hint');
  await idle();
  check((await records()).length === 0 && (await files()).length === 0, 'hammasi o‘chdi, xotira bo‘shadi');
  await closeList();
  check((await project()).assets.length === 0 && await page.locator('#empty').isVisible(), 'muharrirda bo‘sh loyiha');
  await reload();
  check((await records()).length === 0, 'sahifa yangilansa o‘chirilgan loyiha qaytmaydi');

  section('Telefon ekrani');
  await add('rasm1.png');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  // eng tor holat: brauzerning «O‘rnatish» tugmasi ham ko‘rinib turibdi
  for (const [width, height] of [[400, 760], [360, 640], [340, 700], [320, 568], [740, 360], [861, 700]]) {
    await page.setViewportSize({ width, height });
    await rico(() => (document.querySelector('#install').hidden = false));
    await idle(300);
    const header = await rico(() => [...document.querySelectorAll('header > :not([hidden])')]
      .filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5));
    await openList();
    const fits = await rico(() => [...document.querySelectorAll('dialog.projects, dialog.projects button, dialog.projects input')]
      .every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5));
    await shot(page, `loyihalar-${width}`);
    check(header && fits, `${width}×${height}: sarlavha va oyna ekranga sig‘adi`, `sarlavha ${header}, oyna ${fits}`);
    await closeList();
  }
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'loyihalar-xato').catch(() => {});
} finally {
  section('Konsol');
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida xato va ogohlantirish yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
