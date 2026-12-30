/**
 * Ko‘p qatlamli montaj sinovi (haqiqiy Chrome/Edge’da): import → tahrir → eksport.
 *   REAL=C:/video.webm node tests/montaj.mjs   # haqiqiy video bilan (ovozli, gorizontal)
 *   node tests/montaj.mjs                      # o‘zi yasagan sinov videosi bilan
 * Skrinshotlar va eksport qilingan fayllar tests/out/ ichida.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';
import { check, failures, fixture, makeFixtures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
const real = process.env.REAL && existsSync(process.env.REAL) ? process.env.REAL : null;
rmSync(join(out, `montaj-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ port: 5298, profile: 'montaj' });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const idle = (ms = 500) => page.waitForTimeout(ms);
const seek = async (t) => {
  await rico((v) => window.rico.player.seek(v), t);
  await idle(600);
};
const pixel = (x = 0.5, y = 0.5) => rico(([px, py]) => {
  const data = window.rico.player.snapshot();
  const canvas = document.querySelector('#preview');
  const at = (Math.floor(py * canvas.height) * canvas.width + Math.floor(px * canvas.width)) * 4;
  return [data[at], data[at + 1], data[at + 2]];
}, [x, y]);
/** kadrning butun tasviri — ikki holatni solishtirish uchun */
const frame = () => rico(() => Array.from(window.rico.player.snapshot().filter((_, i) => i % 388 < 3)));
const differs = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 24 ? 1 : 0), 0) / a.length;
const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const size = () => rico(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};
const tab = (side, id) => page.click(`#${side} [data-tab="${id}"]`);
const drag = async (from, to, steps = 10) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  await idle(350);
};
const center = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
};
const press = async (key) => {
  await page.keyboard.press(key);
  await idle(250);
};
const toast = () => rico(() => document.querySelector('#toast').textContent);
const total = () => rico(() => window.rico.player.duration);

async function inspectMp4(path) {
  const input = new Input({ source: new FilePathSource(path), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  let frames = 0;
  for await (const _ of new EncodedPacketSink(video).packets()) frames++;
  const info = {
    width: await video.getDisplayWidth(), height: await video.getDisplayHeight(),
    video: await video.getCodec(), audio: audio ? await audio.getCodec() : null,
    duration: await input.computeDuration(), frames,
  };
  input.dispose();
  return info;
}

async function exportMp4(name, quality = '720') {
  await page.click('#export');
  await page.selectOption('#quality', quality);
  await page.click('#startExport');
  await page.waitForSelector('#downloadLink, dialog .progress p:has-text("Xato")', { timeout: 420_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#downloadLink')]);
  const path = join(out, name);
  await file.saveAs(path);
  await page.click('#closeExport');
  return path;
}

async function freshProject(files) {
  await tab('right', 'project');
  await page.click('#newProject');
  await page.waitForFunction(() => !window.rico.store.project.assets.length);
  await tab('left', 'media');
  await page.click('#left [data-view="files"]');
  await choose('#addMedia', files);
  await page.waitForFunction((n) => window.rico.store.project.assets.length === n, files.length, { timeout: 120_000 });
  await idle(1000);
}

/** eksport qilingan faylni ilovaning o‘ziga qaytarib, kadr va ovozini o‘qiydi */
async function readBack(path, times) {
  await tab('left', 'media');
  await page.click('#left [data-view="files"]');
  await choose('#addMedia', [path]);
  await page.waitForFunction((name) => window.rico.store.project.assets.at(-1).name === name, basename(path), { timeout: 120_000 });
  const result = await rico(async (list) => {
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const asset = window.rico.store.project.assets.at(-1);
    await window.rico.media.pcm(asset.id);
    const input = new Input({ source: new BlobSource(window.rico.media.get(asset.id).blob), formats: ALL_FORMATS });
    const sink = new CanvasSink(await input.getPrimaryVideoTrack());
    const colors = [];
    for (const { t, x, y } of list) {
      const { canvas } = await sink.getCanvas(t);
      colors.push([...canvas.getContext('2d').getImageData(canvas.width * x, canvas.height * y, 1, 1).data.slice(0, 3)]);
    }
    // oq chaqnash boshlangan kadrlar
    const flashes = [];
    let bright = false;
    for await (const { canvas, timestamp } of sink.canvases()) {
      const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width * 0.5, canvas.height * 0.5, 1, 1).data;
      const on = r > 200 && g > 200 && b > 200;
      if (on && !bright) flashes.push(timestamp);
      bright = on;
    }
    const pcm = window.rico.media.get(asset.id).decoded;
    const beeps = [];
    let quiet = 4800;
    let energy = 0;
    for (let i = 0; i < pcm.left.length; i++) {
      energy += pcm.left[i] ** 2;
      if (Math.abs(pcm.left[i]) > 0.08) {
        if (quiet >= 4800) beeps.push(i / 48000);
        quiet = 0;
      } else quiet++;
    }
    return { colors, flashes, beeps, rms: Math.sqrt(energy / pcm.left.length) };
  }, times);
  await press('Control+z');
  return result;
}

try {
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await makeFixtures(page);
  if (!existsSync(fixture('chaqnash.mp4'))) {
    const data = await rico(async () => (await import('/tests/fixtures.ts')).flashes(640, 360, 6, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]));
    writeFileSync(fixture('chaqnash.mp4'), Buffer.from(data, 'base64'));
  }
  const source = real ?? fixture('gorizontal.mp4');
  console.log(real ? `Haqiqiy video: ${basename(real)}` : 'REAL berilmagan — o‘zimiz yasagan sinov videosi ishlatiladi');

  section('Import va formatlar');
  await freshProject([source, fixture('tik.mp4'), fixture('rasm1.png')]);
  // uchta fayl asosiy yo‘lakka tushdi: sinov uchun faqat birinchisi qoladi
  await rico(() => window.rico.store.update((p) => (p.clips = p.clips.slice(0, 1))));
  await idle(600);
  let p = await project();
  const length = p.clips[0].duration;
  check(p.aspect === '16:9' && length > 5, 'video import qilindi', `${length.toFixed(2)} s, ${p.aspect}`);
  await seek(2);
  await page.selectOption('#aspectQuick', '9:16');
  await idle(700);
  const blurred = await pixel(0.5, 0.06);
  check(blurred.some((v) => v > 12), '9:16: bo‘sh joyda xira nusxa', String(blurred));
  await tab('right', 'project');
  await page.selectOption('#canvasFill', 'color');
  await page.locator('#canvasColor').evaluate((el) => {
    el.value = '#d01030';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await idle(700);
  const red = await pixel(0.5, 0.06);
  check(far(red, [208, 16, 48]) < 6, 'rangli fon', String(red));
  await page.selectOption('#aspectQuick', '4:5');
  await idle(600);
  check((await size()).join('×') === '540×676', '4:5 kadr', (await size()).join('×'));
  await page.selectOption('#aspectQuick', '1:1');
  await idle(600);
  check((await size()).join('×') === '720×720', '1:1 kadr', (await size()).join('×'));
  await page.selectOption('#aspectQuick', '16:9');
  await idle(600);

  section('Bo‘lish, kesish, birlashtirish, nusxalash');
  await rico(() => window.rico.select(null));
  await seek(3);
  await press('s');
  p = await project();
  check(p.clips.length === 2 && Math.abs(p.clips[0].duration - 3) < 0.04, 'S: kursorda bo‘lindi', p.clips.map((c) => c.duration.toFixed(2)).join(' + '));
  await press('j');
  p = await project();
  check(p.clips.length === 1 && Math.abs(p.clips[0].duration - length) < 0.01, 'J: qayta birlashdi');
  await press('Control+d');
  p = await project();
  check(p.clips.length === 2 && p.clips[1].assetId === p.clips[0].assetId, 'Ctrl+D: nusxalandi');
  await press('Delete');
  check((await project()).clips.length === 1, 'Delete: o‘chirildi');
  await press('Control+z');
  check((await project()).clips.length === 2, 'bekor qilish');
  await press('Control+y');
  check((await project()).clips.length === 1, 'qaytarish');
  await rico(() => window.rico.select(null));
  await seek(1);
  await page.click('#trimStart');
  await idle(300);
  p = await project();
  check(Math.abs(p.clips[0].in - 1) < 0.04, 'kursordan oldingisi kesildi', `in = ${p.clips[0].in.toFixed(2)}`);
  await seek(8 < length - 2 ? 8 : length - 2);
  const cutAt = await rico(() => window.rico.player.time);
  await press(']');
  p = await project();
  check(Math.abs(p.clips[0].duration - cutAt) < 0.04, 'kursordan keyingisi kesildi', `${p.clips[0].duration.toFixed(2)} s`);
  const main = p.clips[0].duration;
  await seek(0);
  await rico((id) => window.rico.select({ kind: 'clip', id }), p.clips[0].id);
  await press('Control+c');
  await press('Control+v');
  check((await project()).clips.length === 2, 'Ctrl+C / Ctrl+V');
  await press('Control+z');

  section('Kadr aniqligi va kattalashtirish');
  await rico(() => window.rico.select(null));
  await seek(2);
  await press('ArrowRight');
  const t1 = await rico(() => window.rico.player.time);
  check(Math.abs(t1 - (2 + 1 / 30)) < 1e-6, '→ aynan bir kadr', t1.toFixed(4));
  for (let i = 0; i < 9; i++) await page.click('#zoomIn');
  await idle(300);
  check(await rico(() => !!document.querySelector('.tl-ruler.frames')), 'yaqinlashtirilganda kadr chiziqlari ko‘rinadi');
  await shot(page, 'montaj-1-kadrlar');
  await page.click('#zoomFit');
  await idle(300);

  section('Kadr: burish, ko‘zgu, qirqish');
  await rico((id) => window.rico.select({ kind: 'clip', id }), (await project()).clips[0].id);
  await idle(300);
  await page.click('details.frame summary');
  await seek(2);
  const plain = await frame();
  await page.click('#flipH');
  await idle(600);
  const flipped = await frame();
  check(differs(plain, flipped) > 0.05 && (await project()).clips[0].transform.flipH, 'ko‘zgu', `${Math.round(differs(plain, flipped) * 100)}% o‘zgardi`);
  await page.click('#flipH');
  await idle(600);
  check(differs(plain, await frame()) < 0.01, 'ko‘zgu qaytarildi');
  await page.click('#rotate90');
  await idle(600);
  p = await project();
  check(p.clips[0].transform.rotation === 90 && differs(plain, await frame()) > 0.05, '90° burildi');
  await page.click('#resetFrame');
  await idle(600);
  check(!(await project()).clips[0].transform && differs(plain, await frame()) < 0.01, 'kadr asliga qaytdi');
  await page.selectOption('#cropRatio', '1');
  await idle(600);
  p = await project();
  const crop = p.clips[0].transform.crop;
  const side = await pixel(0.03, 0.5);
  check(Math.abs(crop.l - 0.21875) < 0.01 && crop.l === crop.r && crop.t === 0, 'qirqish 1:1', JSON.stringify(crop));
  check(differs(plain, await frame()) > 0.03, 'qirqilgan yonlarda fon ko‘rindi', String(side));
  await page.click('#resetFrame');
  await idle(600);
  // ko‘rish oynasida sudrab joylashtirish
  const screen = await center(page.locator('#preview'));
  await drag({ x: screen.x, y: screen.y }, { x: screen.x + screen.box.width * 0.2, y: screen.y + screen.box.height * 0.1 });
  p = await project();
  check(Math.abs(p.clips[0].transform.x - 0.2) < 0.02 && Math.abs(p.clips[0].transform.y - 0.1) < 0.02, 'asosiy klip ko‘rish oynasida surildi',
    `x=${p.clips[0].transform.x.toFixed(2)} y=${p.clips[0].transform.y.toFixed(2)}`);
  await press('Control+z');

  section('Qatlamlar: video ustida video, stiker');
  await rico(() => window.rico.select(null));
  await seek(1);
  const before = await frame();
  await tab('left', 'media');
  const tikId = (await project()).assets.find((a) => a.name === 'tik.mp4').id;
  await page.click(`.asset[data-asset="${tikId}"] .over`);
  await idle(1000);
  p = await project();
  check(p.overlays.length === 1 && p.layers.length === 1 && Math.abs(p.overlays[0].start - 1) < 0.04, 'ustki video qatlamga qo‘shildi');
  await seek(2);
  const withVideo = await frame();
  await page.click('#left [data-view="stickers"]');
  check(await page.locator('.sticker-card').count() >= 12, 'o‘z stikerlarimiz bor', String(await page.locator('.sticker-card').count()));
  await shot(page, 'montaj-2-stikerlar');
  await seek(1.5);
  await page.click('[data-sticker="yurak"]');
  await idle(800);
  p = await project();
  check(p.overlays.length === 2 && p.layers.length === 2, 'stiker ustki qatlamga tushdi', `${p.layers.length} qatlam`);
  check(await page.locator('.tl-track.layer').count() === 2, 'vaqt chizig‘ida ikkita qatlam yo‘lagi');
  check(differs(before, withVideo) > 0.02, 'ustki video ko‘rinadi');
  await seek(2);
  const both = await frame();
  check(differs(withVideo, both) > 0.01, 'stiker ko‘rinadi');

  // stikerni ko‘rish oynasida surish, kattalashtirish, burish
  const sticker = () => rico(() => window.rico.store.project.overlays.find((o) => o.sticker).transform);
  const stickerId = p.overlays.find((o) => o.sticker).id;
  await rico(() => window.rico.select(null));
  const view = await center(page.locator('#preview'));
  await drag({ x: view.x, y: view.y }, { x: view.x + view.box.width * 0.25, y: view.y - view.box.height * 0.2 });
  let t = await sticker();
  check(await rico(() => window.rico.selection?.kind) === 'overlay' && Math.abs(t.x - 0.25) < 0.02 && Math.abs(t.y + 0.2) < 0.02,
    'bosib tanlandi va surildi', `x=${t.x.toFixed(2)} y=${t.y.toFixed(2)}`);
  const scaleWas = t.scale;
  let handle = await center(page.locator('.gizmo-scale.se'));
  const box = await center(page.locator('.gizmo-box'));
  await drag(handle, { x: handle.x + (handle.x - box.x) * 0.5, y: handle.y + (handle.y - box.y) * 0.5 });
  t = await sticker();
  check(Math.abs(t.scale / scaleWas - 1.5) < 0.12, 'burchagidan kattalashtirildi', `${scaleWas.toFixed(2)} → ${t.scale.toFixed(2)}`);
  handle = await center(page.locator('.gizmo-rotate'));
  const pivot = await center(page.locator('.gizmo-box'));
  await drag(handle, { x: pivot.x + Math.abs(pivot.y - handle.y), y: pivot.y });
  t = await sticker();
  // element kadr tepasiga yaqin bo‘lsa, tutqich pastda turadi — burish yo‘nalishi shunga qarab
  const quarter = handle.y < pivot.y ? 90 : -90;
  check(Math.abs(t.rotation - quarter) < 1, 'tutqichdan burildi (90° ga yopishdi)', `${t.rotation}°`);
  await shot(page, 'montaj-3-qatlamlar');

  section('Yashirish va qulflash');
  const shown = await frame();
  const eye = (track) => page.click(`.tl-label[data-track="${track}"] button[data-flag="hidden"]`);
  const lock = (track) => page.click(`.tl-label[data-track="${track}"] button[data-flag="locked"]`);
  const stickerLayer = await rico((id) => window.rico.store.project.overlays.find((o) => o.id === id).layerId, stickerId);
  await eye(stickerLayer);
  await idle(500);
  check(differs(shown, await frame()) > 0.005, 'yashirilgan qatlam ko‘rinmaydi');
  await eye(stickerLayer);
  await idle(500);
  check(differs(shown, await frame()) < 0.005, 'qayta ko‘rsatildi');
  await eye('main');
  await idle(500);
  const hidden = await pixel(0.05, 0.5);
  check(far(hidden, [0, 0, 0]) < 6 || far(hidden, [208, 16, 48]) < 6, 'asosiy video yashirilsa, o‘rnida fon', String(hidden));
  await eye('main');
  await idle(500);
  check(differs(shown, await frame()) < 0.005, 'asosiy video qaytdi');
  await rico(() => window.rico.select(null));
  await lock('main');
  await lock(stickerLayer);
  await idle(300);
  const clipsBefore = JSON.stringify((await project()).clips);
  await page.locator('.tl-item.clip').first().click({ position: { x: 10, y: 10 } });
  await seek(3);
  await press('s');
  await press('Delete');
  check(JSON.stringify((await project()).clips) === clipsBefore && (await toast()).includes('qulflangan'), 'qulflangan yo‘lak o‘zgarmaydi');
  await page.locator('.tl-item.overlay.sticker').click();
  check(await rico(() => window.rico.selection) === null, 'qulflangan qatlam elementi tanlanmaydi');
  await lock('main');
  await lock(stickerLayer);
  await idle(300);

  section('Vaqt chizig‘ida sudrash va magnit');
  const videoItem = () => page.locator('.tl-item.overlay.video').first();
  const overlay = async () => (await project()).overlays.find((o) => o.assetId === tikId);
  let item = await overlay();
  await seek(6);
  const head = await rico(() => window.rico.player.time);
  let grab = await center(videoItem());
  const perSecond = grab.box.width / item.duration;
  await drag(grab, { x: grab.x + (head - item.start) * perSecond + 4, y: grab.y });
  item = await overlay();
  check(Math.abs(item.start - head) < 1e-6, 'magnit: element kursorga yopishdi', `${item.start.toFixed(4)} s`);
  await press('n');
  grab = await center(videoItem());
  await drag(grab, { x: grab.x + 5, y: grab.y });
  item = await overlay();
  check(Math.abs(item.start - head) > 0.01 && Math.abs(item.start * 30 - Math.round(item.start * 30)) < 1e-6,
    'magnit o‘chiq: kadrga yaxlitlanib erkin suriladi', `${item.start.toFixed(4)} s`);
  await press('n');
  // boshqa qatlamga: eng ustidan yuqoriga sudrash yangi qatlam ochadi
  const layersBefore = (await project()).layers.length;
  grab = await center(videoItem());
  const top = await page.locator('.tl-track.layer').first().boundingBox();
  await drag(grab, { x: grab.x, y: top.y - 8 });
  p = await project();
  const video = p.overlays.find((o) => o.assetId === tikId);
  check(p.layers.length >= layersBefore && p.layers.at(-1).id === video.layerId, 'element eng ustki qatlamga ko‘chdi',
    `${p.layers.findIndex((l) => l.id === video.layerId) + 1}-qatlam`);
  // chetidan kesish
  grab = await center(videoItem());
  const full = video.duration;
  await drag({ x: grab.box.x + grab.box.width - 3, y: grab.y }, { x: grab.box.x + grab.box.width - 3 - grab.box.width / 2, y: grab.y });
  check(Math.abs((await overlay()).duration - full / 2) < 0.2, 'chetidan sudrab qisqartirildi', `${(await overlay()).duration.toFixed(2)} s`);
  await press('Control+z');
  await rico(() => window.rico.select(null));

  section('Ovoz qatlamlari');
  await page.click('#left [data-view="files"]');
  const mixOf = () => rico(async () => {
    const { buildMix, prepareAudio } = await import('/src/audio/plan.ts');
    await prepareAudio(window.rico.store.project, window.rico.media);
    return buildMix(window.rico.store.project, window.rico.media).items.length;
  });
  const sounds = await mixOf();
  const videoLayer = (await overlay()).layerId;
  await eye(videoLayer);
  await idle(500);
  check(await mixOf() === sounds - 1, 'ustki videoning ovozi miksda, yashirilsa chiqariladi', `${sounds} → ${sounds - 1}`);
  await eye(videoLayer);
  await idle(500);

  section('Saqlash');
  await seek(2);
  await idle(900);
  const saved = await project();
  const picture = await frame();
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  check(JSON.stringify(await project()) === JSON.stringify(saved), 'qatlamlar bilan loyiha tiklandi');
  await seek(2);
  await idle(800);
  check(differs(picture, await frame()) < 0.02, 'tiklangan kadr o‘sha', `${(differs(picture, await frame()) * 100).toFixed(1)}%`);

  section('Eksport');
  const expected = await total();
  // ko‘rish oynasidagi ranglar eksport bilan solishtiriladi
  const points = [{ t: 2, x: 0.5, y: 0.5 }, { t: 2, x: 0.75, y: 0.3 }, { t: 2, x: 0.1, y: 0.9 }];
  const preview = [];
  await seek(2);
  await idle(600);
  for (const { x, y } of points) preview.push(await pixel(x, y));
  const started = Date.now();
  const path = await exportMp4('montaj-720.mp4');
  const info = await inspectMp4(path);
  check(info.video === 'avc' && info.audio === 'aac' && info.width === 1280 && info.height === 720, '720p: H.264 + AAC',
    `${info.width}×${info.height}, ${((Date.now() - started) / 1000).toFixed(0)} s da`);
  check(Math.abs(info.duration - expected) < 0.1 && Math.abs(info.frames - expected * 30) <= 1, 'davomiylik va kadrlar soni',
    `${info.duration.toFixed(2)} s (kutilgan ${expected.toFixed(2)}), ${info.frames} kadr`);
  const back = await readBack(path, points);
  const worst = Math.max(...back.colors.map((c, i) => far(c, preview[i])));
  check(worst < 30, 'eksport kadri ko‘rish oynasiga mos (asosiy video, qatlam, stiker)', `eng katta farq ${worst}`);
  check(back.rms > 0.005, 'eksportda ovoz bor', `rms ${back.rms.toFixed(3)}`);

  section('Boshqa format: 4:5, yashirilgan qatlam bilan');
  await page.selectOption('#aspectQuick', '4:5');
  await idle(600);
  const tall = await inspectMp4(await exportMp4('montaj-4x5.mp4'));
  check(tall.width === 720 && tall.height === 900, '4:5 eksport o‘lchami', `${tall.width}×${tall.height}`);

  section('Ovoz va tasvir mosligi');
  await freshProject([fixture('chaqnash.mp4')]);
  // boshidan 1,2 s kesiladi va ustiga o‘sha videoning nusxasi qatlam qilib qo‘yiladi
  await rico(() => window.rico.player.seek(1.2));
  await idle(400);
  await press('[');
  p = await project();
  await rico(() => window.rico.player.seek(2));
  await tab('left', 'media');
  await page.click(`.asset[data-asset="${p.assets[0].id}"] .over`);
  await idle(600);
  await rico(() => window.rico.store.update((q) => {
    Object.assign(q.overlays[0], { start: 2.6, duration: 2.2, in: 0.4 });
    q.overlays[0].transform = { ...q.overlays[0].transform, scale: 0.2, x: 0.35, y: -0.35 };
    q.clips[0].volume = 1;
  }));
  await idle(600);
  const sync = await readBack(await exportMp4('montaj-sinxron.mp4'), [{ t: 0.3, x: 0.5, y: 0.5 }]);
  // asosiy klip: manbadagi 1,5 / 2,5 / … chaqnashlar 1,2 s oldinga siljiydi
  const want = [0.3, 1.3, 2.3, 3.3, 4.3];
  const offsets = sync.flashes.map((f) => (sync.beeps.find((b) => Math.abs(b - f) < 0.2) ?? 99) - f);
  check(sync.flashes.length === want.length && sync.flashes.every((f, i) => Math.abs(f - want[i]) < 0.04),
    'kesilgan videoda kadrlar o‘z joyida', sync.flashes.map((f) => f.toFixed(2)).join(', '));
  check(offsets.length === want.length && offsets.every((d) => Math.abs(d) < 0.05), 'ovoz tasvirga mos',
    `${offsets.map((d) => `${Math.round(d * 1000)} ms`).join(', ')}`);
  // ustki qatlam (manbaning 0,4 s idan, 2,6 s da boshlanadi): signallari 2,7 / 3,7 / 4,7 s da
  check([2.7, 3.7, 4.7].every((t) => sync.beeps.some((b) => Math.abs(b - t) < 0.05)), 'ustki qatlam ovozi o‘z vaqtida',
    sync.beeps.map((b) => b.toFixed(2)).join(', '));

  section('Telefon ekrani');
  await page.setViewportSize({ width: 390, height: 844 });
  await idle(500);
  if (await page.locator('#sheetClose').isVisible()) await page.click('#sheetClose');
  await idle(800);
  check(await page.locator('.tl-track.layer').first().isVisible(), 'telefonda ustki qatlam yo‘lagi ko‘rinadi');
  check(await rico(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight), '390×844 ga sig‘adi');
  await shot(page, 'montaj-4-telefon');
  await page.setViewportSize({ width: 1366, height: 657 });
  await idle(500);
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'montaj-xato').catch(() => {});
} finally {
  section('Konsol');
  const bad = errors.filter((e) => !NOISE.test(e));
  check(!bad.length, 'brauzer konsolida xato va ogohlantirish yo‘q', bad.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
