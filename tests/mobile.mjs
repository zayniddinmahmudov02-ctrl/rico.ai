/**
 * Telefon o‘lchamida sinov (kompyuterdagi Chrome, sensorli ekran taqlidi):
 *   npm run e2e:mobile
 * Haqiqiy telefonni almashtirmaydi. Skrinshotlar tests/out/m-*.png.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'out');
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : 'XATO '} ${name}${detail ? ` — ${detail}` : ''}`);
};

const server = await createServer({ root, server: { port: 5198, strictPort: true }, logLevel: 'error' });
await server.listen();
const BASE = 'http://localhost:5198/';
const args = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ channel: 'chrome', args }).catch(() => chromium.launch({ channel: 'msedge', args }));
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
const external = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('request', (r) => {
  const url = r.url();
  if (!url.startsWith(BASE) && !/^(data|blob):/.test(url)) external.push(url);
});
const cdp = await context.newCDPSession(page);

const rico = (fn, arg) => page.evaluate(fn, arg);
const state = () => rico(() => structuredClone({ ...window.rico.store.state, image: null, audio: null }));
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = async (name) => {
  await settle();
  await page.screenshot({ path: join(out, `m-${name}.png`) });
};
const touch = async (type, points = []) => {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
  await settle();
};
/**
 * Barmoqni ko‘tarishdan oldin to‘xtatish. Aks holda Chrome sun’iy tez surishni
 * "uloqtirish" deb oladi va keyingi bosishni yutib yuboradi (bo‘sh sahifada ham).
 */
const lift = async () => {
  await page.waitForTimeout(150);
  await touch('touchEnd');
};
/** bir barmoq bilan surish */
const swipe = async (from, dx, dy) => {
  await touch('touchStart', [from]);
  // birinchi qadam — "surildi" chegarasidan o‘tish
  const n = Math.hypot(dx, dy) || 1;
  const edge = { x: from.x + (dx / n) * 9, y: from.y + (dy / n) * 9 };
  await touch('touchMove', [edge]);
  await touch('touchMove', [{ x: edge.x + dx / 2, y: edge.y + dy / 2 }]);
  await touch('touchMove', [{ x: edge.x + dx, y: edge.y + dy }]);
  await lift();
};
const tapAt = async (p) => {
  await touch('touchStart', [p]);
  await touch('touchEnd');
};
const tab = async (name) => {
  await page.tap(`#panels [data-panel="${name}"]`);
  await settle();
};
const STEP_OF = { image: 'image', speech: 'voice', time: 'voice', points: 'points', face: 'animate', motion: 'animate', ad: 'animate', export: 'export' };
/** bo‘limni ochadi: kerak bo‘lsa avval uning qadamiga o‘tadi, yig‘ilgan bo‘lsa yoyadi */
const open = async (name) => {
  if (await page.isHidden(`#panels [data-panel="${name}"]`)) {
    await page.tap(`#steps [data-step="${STEP_OF[name]}"]`);
    await settle();
  }
  if ((await rico(() => window.rico['layout'].panel)) !== name) await tab(name);
  if (await page.locator('body.collapsed').count()) await tab(name);
};
const screenOf = (p) => rico((q) => {
  const stage = window.rico.stage;
  const r = document.getElementById('overlay').getBoundingClientRect();
  return { x: r.left + stage['view'].x + q.x * stage['view'].scale, y: r.top + stage['view'].y + q.y * stage['view'].scale };
}, p);
const pointId = (name) => rico(async (n) => (await import('/src/face/template.ts')).IDX[n], name);
const viewScale = () => rico(() => window.rico.stage['view'].scale);
const moved = (a, b) => a.filter((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) > 0.01).length;

/** ekrandan chiqib ketgan boshqaruv elementlari */
const overflow = () => page.evaluate(() => {
  const bad = [];
  const all = 'header button, #steps button, #panels button:not([hidden]), .transport > *, .panel:not([hidden]) :is(button, input, select, textarea)';
  for (const el of document.querySelectorAll(all)) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -0.5 || r.right > innerWidth + 0.5)) bad.push((el.id || el.textContent || el.tagName).trim().slice(0, 20));
  }
  const panel = document.querySelector('.panel:not([hidden])');
  if (panel.scrollWidth > panel.clientWidth + 1) bad.push(`panel ${panel.scrollWidth}>${panel.clientWidth}`);
  const header = document.querySelector('header').getBoundingClientRect();
  for (const b of document.querySelectorAll('header > button')) {
    const r = b.getBoundingClientRect();
    if (r.width && r.bottom > header.bottom + 0.5) bad.push('header qatori sig‘madi');
  }
  return bad;
});

const layoutCheck = async (label, shots) => {
  for (const name of ['image', 'speech', 'points', 'face', 'motion', 'ad', 'time', 'export']) {
    await open(name);
    const bad = await overflow();
    const stage = await page.locator('#stage').boundingBox();
    check(!bad.length && stage.height >= 150, `${label}: "${name}" bo‘limi sig‘adi`, bad.length ? bad.join(', ') : `rasm maydoni ${Math.round(stage.width)}×${Math.round(stage.height)}`);
    if (shots) await shot(`${label}-${name}`);
  }
};

try {
  console.log('\n— Ishga tushish (390×780)');
  await page.goto(BASE);
  await page.waitForFunction(() => window.rico);
  check(await page.locator('body.mobile').count() === 1, 'telefon joylashuvi yoqildi');
  await shot('01-bosh');
  await page.tap('header [data-cmd="more"]');
  check(await page.isVisible('#menu [data-cmd="save"]'), 'menyu ochiladi');
  await shot('02-menyu');
  await page.tap('#menu [data-cmd="sample"]');
  await page.waitForFunction(() => window.rico.store.state.keyframes.length === 4);
  await settle();
  check(await page.isHidden('#menu'), 'tanlangach menyu yopiladi');
  await rico(() => window.rico.seek(1.0));
  await shot('03-korinish');
  await layoutCheck('390', true);

  console.log('\n— Ijro va vaqt surgichi');
  await open('speech');
  await rico(() => window.rico.seek(0));
  await page.tap('#play');
  await page.waitForTimeout(1200);
  const head = await rico(() => window.rico.playhead);
  await page.tap('#play');
  check(head > 0.6 && head < 2, 'ovoz bilan ijro', `${head.toFixed(2)} s`);
  await page.locator('#scrub').fill('4');
  check(Math.abs((await rico(() => window.rico.playhead)) - 4) < 0.02, 'vaqt surgichi ishlaydi');
  await tab('speech');
  check(await page.locator('body.collapsed').count() === 1, 'ochiq bo‘limni qayta bosish uni yig‘adi');
  await shot('04-yigilgan');
  await tab('speech');

  console.log('\n— Nuqtalar: barmoq bilan');
  await open('points');
  check(await rico(() => window.rico.stage.mode === 'edit'), '"Nuqtalar" qadami tahrirlash rejimini ochadi');
  await page.tap('[data-cmd="zoomFace"]');
  await settle();
  await shot('05-yuzga');
  const corner = await pointId('mouth.cornerL');
  let before = (await state()).points;
  let at = await screenOf(before[corner]);
  const scale = await viewScale();
  await touch('touchStart', [at]);
  await touch('touchMove', [{ x: at.x - 9, y: at.y }]);
  await touch('touchMove', [{ x: at.x - 33, y: at.y + 12 }]);
  await shot('06-lupa');
  await lift();
  let after = (await state()).points;
  const dx = (after[corner].x - before[corner].x) * scale;
  const dy = (after[corner].y - before[corner].y) * scale;
  check(Math.abs(dx + 24) < 1 && Math.abs(dy - 12) < 1 && moved(after, before) === 1, 'nuqta barmoq bilan aniq suriladi', `${dx.toFixed(1)}, ${dy.toFixed(1)} px`);
  await page.tap('[data-cmd="undo"]');
  check(moved((await state()).points, before) === 0, 'bekor qilish');

  await page.tap('[data-cmd="nudgeR"]');
  after = (await state()).points;
  check(Math.abs(after[corner].x - before[corner].x - 1) < 1e-6, 'strelka tugmasi 1 px suradi');
  await page.tap('[data-cmd="undo"]');

  await page.check('#groupDrag');
  const brow = await pointId('browL.2');
  before = (await state()).points;
  await swipe(await screenOf(before[brow]), 0, -24);
  after = (await state()).points;
  check(moved(after, before) === 5, '"Butun guruh" belgisi bilan surish', `${moved(after, before)} nuqta`);
  await page.tap('[data-cmd="undo"]');
  await page.uncheck('#groupDrag');

  console.log('\n— Ikki barmoq');
  before = (await state()).points;
  const box = await page.locator('#overlay').boundingBox();
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  let s0 = await viewScale();
  await touch('touchStart', [{ x: mid.x - 40, y: mid.y }]);
  await touch('touchStart', [{ x: mid.x - 40, y: mid.y }, { x: mid.x + 40, y: mid.y }]);
  await touch('touchMove', [{ x: mid.x - 80, y: mid.y }, { x: mid.x + 80, y: mid.y }]);
  await lift();
  let s1 = await viewScale();
  check(Math.abs(s1 / s0 - 2) < 0.05 && moved((await state()).points, before) === 0, 'ikki barmoq bilan kattalashtirish', `x${(s1 / s0).toFixed(2)}`);
  await page.tap('[data-cmd="zoomFace"]');
  await settle();
  check(Math.abs((await viewScale()) - s0) < 0.01, '"Yuzga yaqinlashtirish" tugmasi');

  // bir barmoq nuqtani surayotganda ikkinchisi tegsa, surish bekor bo‘ladi
  at = await screenOf(before[corner]);
  s0 = await viewScale();
  await touch('touchStart', [at]);
  await touch('touchMove', [{ x: at.x - 12, y: at.y }]);
  await touch('touchMove', [{ x: at.x - 40, y: at.y }]);
  const during = moved((await state()).points, before);
  await touch('touchStart', [{ x: at.x - 40, y: at.y }, { x: at.x + 60, y: at.y }]);
  await touch('touchMove', [{ x: at.x - 70, y: at.y }, { x: at.x + 90, y: at.y }]);
  await touch('touchMove', [{ x: at.x - 70, y: at.y }]);
  await touch('touchMove', [{ x: at.x - 90, y: at.y }]);
  await lift();
  s1 = await viewScale();
  check(during === 1 && moved((await state()).points, before) === 0 && s1 > s0 * 1.3, 'ikkinchi barmoq nuqta surishni bekor qiladi', `x${(s1 / s0).toFixed(2)}`);
  check(!(await rico(() => window.rico.stage['drag'] || window.rico.stage['pinch'])), 'barmoqlar ko‘tarilgach holat tozalanadi');

  console.log('\n— Vaqt chizig‘i: barmoq bilan');
  await open('time');
  await page.tap('[data-cmd="tlIn"]');
  await page.tap('[data-cmd="tlIn"]');
  await rico(() => { window.rico.seek(0); window.rico.timeline.scroll = 0; window.rico.redraw(); });
  await settle();
  let tl = await page.locator('#timeline').boundingBox();
  let pps = await rico(() => window.rico.timeline.pxPerSec);
  const scroll = () => rico(() => window.rico.timeline.scroll);
  const xOf = async (t) => tl.x + (t - (await scroll())) * pps;
  const ROW = { wave: 56, phone: 108, word: 138 };
  const yOf = (row) => tl.y + ROW[row];

  let s = await state();
  const i = s.phones.findIndex((p, k) => k > 2 && p.end - p.start > 0.07 && Math.abs(s.phones[k + 1].start - p.end) < 1e-3);
  const p0 = s.phones[i];
  await swipe({ x: tl.x + 300, y: yOf('phone') }, -100, 0);
  check((await scroll()) > 0.2 && JSON.stringify((await state()).phones) === JSON.stringify(s.phones), 'tovushlar qatorida surish faqat aylantiradi', `${(await scroll()).toFixed(2)} s`);
  await rico(() => { window.rico.timeline.scroll = 0; window.rico.redraw(); });
  await settle();

  await tapAt({ x: await xOf((p0.start + p0.end) / 2), y: yOf('phone') });
  check(await rico((id) => window.rico.timeline.selected?.id === id, p0.id), 'bosib tovush tanlash');
  await shot('07-tovush-tanlangan');
  const edge = { x: (await xOf(p0.end)) + 6, y: yOf('phone') };
  await touch('touchStart', [edge]);
  await touch('touchMove', [{ x: edge.x + 7, y: edge.y }]);
  await touch('touchMove', [{ x: edge.x + 7 + 0.03 * pps, y: edge.y }]);
  await lift();
  s = await state();
  check(Math.abs(s.phones[i].end - p0.end - 0.03) < 0.006, 'tanlangan tovush chegarasini surish', `${p0.end.toFixed(3)} → ${s.phones[i].end.toFixed(3)} s`);
  const end1 = s.phones[i].end;
  await page.tap('#inspector [data-for="phone"] [data-a="later"]');
  s = await state();
  check(Math.abs(s.phones[i].end - end1 - 0.01) < 0.006, '▶ tugmasi bilan 10 ms surish', `${end1.toFixed(3)} → ${s.phones[i].end.toFixed(3)} s`);

  const count = s.phones.length;
  const middle = (s.phones[i].start + s.phones[i].end) / 2;
  await tapAt({ x: await xOf(middle), y: yOf('phone') });
  await page.tap('#inspector [data-a="delete"]');
  check((await state()).phones.length === count - 1, 'tovushni o‘chirish');
  await page.tap('#inspector [data-a="add"]');
  check((await state()).phones.length === count, '"＋ Tovush" tugmasi');

  const word0 = (await state()).words[0].emphasis;
  await tapAt({ x: await xOf((await state()).phones[0].start + 0.08), y: yOf('word') });
  check((await state()).words[0].emphasis !== word0, 'so‘zni bosib urg‘u berish');

  const phonesBefore = JSON.stringify((await state()).phones);
  await touch('touchStart', [{ x: tl.x + 140, y: yOf('wave') }]);
  await touch('touchStart', [{ x: tl.x + 140, y: yOf('wave') }, { x: tl.x + 240, y: yOf('wave') }]);
  await touch('touchMove', [{ x: tl.x + 90, y: yOf('wave') }, { x: tl.x + 290, y: yOf('wave') }]);
  await lift();
  const pps2 = await rico(() => window.rico.timeline.pxPerSec);
  check(Math.abs(pps2 / pps - 2) < 0.05 && JSON.stringify((await state()).phones) === phonesBefore, 'ikki barmoq bilan vaqt masshtabi', `${pps.toFixed(0)} → ${pps2.toFixed(0)} px/s`);
  await tapAt({ x: tl.x + 200, y: yOf('wave') });
  const expected = (await scroll()) + 200 / pps2;
  check(Math.abs((await rico(() => window.rico.playhead)) - expected) < 0.02, 'bosib vaqtga o‘tish');

  console.log('\n— Mimika va eksport');
  await open('face');
  await rico(() => window.rico.seek(0.5));
  await page.tap('#presets [data-preset="hayron"]');
  check((await state()).keyframes[0].preset === 'hayron', 'tayyor holat tanlash');
  await shot('08-hayron');
  await open('export');
  await page.check('#consent');
  await page.tap('#exportBtn');
  await page.waitForSelector('#result:not([hidden])', { timeout: 240000 });
  await shot('09-eksport');
  const info = await rico(async () => {
    const video = document.querySelector('#result video');
    if (video.readyState < 1) await new Promise((r) => (video.onloadedmetadata = r));
    const file = new File(['x'], 'a.mp4', { type: 'video/mp4' });
    return {
      size: `${video.videoWidth}×${video.videoHeight}`,
      canShare: !!navigator.canShare?.({ files: [file] }),
      shareShown: !document.getElementById('share').hidden,
    };
  });
  check(info.size === '1080×1920', 'eksport qilingan video', info.size);
  const link = await page.locator('#result a').boundingBox();
  const video = await page.locator('#result video').boundingBox();
  check(link.y > 0 && link.y + link.height <= 780 && video.height > 300, 'video markazda, yuklab olish tugmasi ekranda', `video ${Math.round(video.height)} px, tugma ${Math.round(link.y + link.height)} / 780 px`);
  check(info.shareShown === info.canShare, '"Ulashish" tugmasi faqat qo‘llanganda ko‘rinadi', String(info.shareShown));

  console.log('\n— Telefondan rasm yuklash va barmoq bilan moslash');
  const custom = await rico(async () => {
    const { drawTestFace, testPoints } = await import('/src/face/testFace.ts');
    const c = document.createElement('canvas');
    drawTestFace(c);
    return { png: c.toDataURL().split(',')[1], truth: testPoints() };
  });
  writeFileSync(join(out, 'm-yuz.png'), Buffer.from(custom.png, 'base64'));
  await page.setInputFiles('#fileImage', join(out, 'm-yuz.png'));
  await page.waitForSelector('#quickHint:not([hidden])');
  await settle();
  check(await rico(() => window.rico.stage.mode === 'edit') && await page.isVisible('[data-cmd="zoomFace"]'), 'rasm yuklangach "Nuqta" bo‘limi ochiladi');
  await shot('10-moslash');
  for (const name of ['pupilL', 'pupilR', 'mouth.cornerL', 'mouth.cornerR', 'chin.1']) {
    const target = await screenOf(custom.truth[await pointId(name)]);
    // barmoq yonroqqa tegib, keyin aniq joyga suriladi
    await touch('touchStart', [{ x: target.x + 20, y: target.y + 15 }]);
    await touch('touchMove', [target]);
    await lift();
  }
  s = await state();
  const errs = s.points.map((p, k) => Math.hypot(p.x - custom.truth[k].x, p.y - custom.truth[k].y)).sort((a, b) => a - b);
  check(errs[errs.length >> 1] < 8, '5 bosishli moslash', `mediana ${errs[errs.length >> 1].toFixed(1)} px`);
  await shot('11-moslangan');
  await page.setInputFiles('#fileImage', join(out, 'm-yuz.png'));
  await page.waitForSelector('#quickHint:not([hidden])');
  await page.tap('#quickHint [data-cmd="cancelQuick"]');
  check(await page.isHidden('#quickHint'), 'moslashni tugma bilan bekor qilish');

  console.log('\n— Boshqa o‘lchamlar');
  for (const [w, h, label] of [[360, 640, '360'], [844, 390, 'yotiq'], [667, 375, 'yotiq-kichik'], [768, 1024, 'planshet']]) {
    await page.setViewportSize({ width: w, height: h });
    await settle();
    await layoutCheck(label, label !== 'yotiq-kichik');
  }

  console.log('\n— Kompyuter joylashuviga qaytish');
  await open('time');
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle();
  const desktop = await rico(() => ({
    mobile: document.body.classList.contains('mobile'),
    timeline: document.querySelector('footer > .timeline') !== null,
    tools: document.querySelector('.transport > .timeline-tools') !== null,
    left: document.querySelector('.left #groups') !== null,
    panel: document.querySelector('.panel:not([hidden])').dataset.panel,
    canvas: document.getElementById('timeline').clientWidth,
  }));
  check(!desktop.mobile && desktop.timeline && desktop.tools && desktop.left && desktop.panel === 'speech' && desktop.canvas > 1400, 'elementlar joyiga qaytdi', JSON.stringify(desktop));
  await shot('12-kompyuter');

  console.log('\n— Safari uchun muqobillar');
  const backdrop = await rico(async () => {
    const { makeBackdrop } = await import('/src/anim/frame.ts');
    const mean = (c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2];
      return sum / (d.length * 0.75);
    };
    const withFilter = mean(makeBackdrop(window.rico.source));
    const descriptor = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'filter');
    delete CanvasRenderingContext2D.prototype.filter;
    const without = mean(makeBackdrop(window.rico.source));
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', descriptor);
    return { withFilter, without };
  });
  check(Math.abs(backdrop.without - backdrop.withFilter) < 20, 'canvas filtrisiz ham xira fon', `${backdrop.withFilter.toFixed(0)} / ${backdrop.without.toFixed(0)}`);

  console.log('\n— WebGL konteksti yo‘qolib tiklanishi');
  const sample = () => rico(() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const x = c.getContext('2d');
    x.drawImage(document.getElementById('gl'), 0, 0, 32, 32);
    return [...x.getImageData(0, 0, 32, 32).data];
  });
  await settle();
  const good = await sample();
  await rico(async () => {
    const lose = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context');
    lose.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    lose.restoreContext();
    await new Promise((r) => setTimeout(r, 500));
  });
  await settle();
  const restored = await sample();
  const diff = good.reduce((sum, v, k) => sum + Math.abs(v - restored[k]), 0) / good.length;
  check(diff < 2, 'rasm qayta chiziladi', `o‘rtacha farq ${diff.toFixed(2)}`);

  console.log('\n— Umumiy');
  check(external.length === 0, 'tashqi so‘rovlar yo‘q', external.join(', '));
  check(errors.length === 0, 'konsolda xato yo‘q', [...new Set(errors)].slice(0, 5).join(' | '));
} catch (e) {
  failures++;
  console.log('XATO  sinov to‘xtadi:', e.message);
  await page.screenshot({ path: join(out, 'm-xato.png') }).catch(() => {});
  console.log(errors.slice(0, 5));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} ta tekshiruv o‘tmadi` : '\nHamma tekshiruv o‘tdi');
process.exit(failures ? 1 : 0);
