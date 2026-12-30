/**
 * «Fon» bo‘limi: 18 ta fon ikkala formatda, saralash va qidiruv, kerak paytda yuklash, personajni
 * ajratish, surish va kattalashtirish, sozlamalar, o‘z foni, shaffof PNG, eski loyiha foni,
 * topilmagan rasm va tanlangan fon bilan eksport.
 *   node tests/backdrop.mjs
 * SOFTWARE=1 — videokartasiz chiziladi (videokarta boshqa ish bilan band bo‘lsa).
 * Natija: tests/out/fon-9x16.png va fon-16x9.png — hamma fonning umumiy ko‘rinishi.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, root, settle, shot, start, NOISE, openPanel } from './browser.mjs';

const CATALOG = JSON.parse(readFileSync(join(root, 'public', 'backgrounds', 'backgrounds.json'), 'utf8'));
const IDS = CATALOG.backgrounds.map((b) => b.id);
/** g‘isht devor: xiralik, yorqinlik va harorat unda yaxshi seziladi */
const BG = 'loft-gisht';
/** shu vaqtgacha so‘ralgan katta fon rasmlari */
const full = [];

rmSync(join(out, `backdrop-${process.env.CHANNEL || 'chrome'}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({
  profile: 'backdrop', port: 5362, args: process.env.SOFTWARE ? ['--use-angle=swiftshader'] : [],
});
const project = () => page.evaluate(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const save = (name, url) => writeFileSync(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
const card = (id) => page.click(`[data-panel="backdrop"] [data-backdrop="${id}"]`);
const cards = () => page.locator('.backdrops .backdrop-card').evaluateAll((list) => list.map((c) => c.dataset.backdrop));
const format = (aspect) => page.click(`[data-format="${aspect}"]`);
const set = (label, value) => page.locator(`[data-panel="backdrop"] input[aria-label="${label}"]`).fill(String(value));

/** joriy kadr: fon va personaj tayyor bo‘lgach ko‘rish oynasidan olinadi */
const frame = () => page.evaluate(async () => {
  const { store, media, player } = window.rico;
  const { prepareBackdrop } = await import('/src/backdrop/library.ts');
  await prepareBackdrop(store.project, media);
  player.snapshot();
  return document.querySelector('#preview').toDataURL('image/png');
});

/** ikki kadrning o‘rtacha rang farqi (0–255), `area` — kadr ulushlarida [x, y, w, h] */
const diff = (a, b, area = [0, 0, 1, 1]) => page.evaluate(async ([a, b, [x, y, w, h]]) => {
  const read = async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = new OffscreenCanvas(270, 270);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, 0, 0, 270, 270);
    return ctx.getImageData(0, 0, 270, 270).data;
  };
  const [p, q] = [await read(a), await read(b)];
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]);
  return sum / (p.length / 4) / 3;
}, [a, b, area]);

/** kadrlarni nomi bilan bitta rasmga teradi */
const sheet = (items, width, height) => page.evaluate(async ([items, width, height]) => {
  const columns = 6;
  const canvas = new OffscreenCanvas(columns * width, Math.ceil(items.length / columns) * (height + 24));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = '#000';
  for (const [i, [name, url]] of items.entries()) {
    const x = (i % columns) * width;
    const y = Math.floor(i / columns) * (height + 24);
    ctx.drawImage(await createImageBitmap(await (await fetch(url)).blob()), x + 2, y + 22, width - 4, height);
    ctx.fillText(name, x + 6, y + 16);
  }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(text)}`;
}, [items, width, height]);

/** joriy format uchun chiziladigan rasm: manzili va o‘lchami */
const plate = () => page.evaluate(async () => {
  const { store, media } = window.rico;
  const { plateOf, prepareBackdrop } = await import('/src/backdrop/library.ts');
  await prepareBackdrop(store.project, media);
  const { key, image } = plateOf(store.project.backdrop, store.project.aspect, media);
  return { file: key, size: image ? `${image.width}x${image.height}` : '' };
});

try {
  page.on('dialog', (d) => d.accept());
  page.on('request', (r) => {
    const found = /\/backgrounds\/(?:16x9|9x16)\/.*$/.exec(new URL(r.url()).pathname);
    if (found) full.push(found[0]);
  });
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await page.evaluate(() => window.rico.ready);
  await makeFixtures(page);
  await page.evaluate(async () => {
    const { asr, tts } = await import('/src/ai/client.ts');
    tts.call = async ({ items }) =>
      items.map(() => Float32Array.from({ length: 24000 * 1.6 }, (_, i) => 0.3 * Math.sin(i / 20) * Math.abs(Math.sin(i / 1900))));
    asr.call = async () => ({ words: [], letters: [] });
  });

  section('Gapiradigan personaj');
  await openPanel(page, 'script');
  await page.click('.character[data-character="nigora"]');
  await page.fill('#script', 'Salom, bugun yangi fonni sinab ko‘ramiz.\n\nPersonaj tanlangan xonada gapiradi.');
  await page.click('#createVideo');
  await page.waitForSelector('#toast:has-text("Video tayyor")', { timeout: 90_000 });
  check((await project()).clips.length === 2, 'ikki sahnali video tayyor');
  await page.evaluate(() => window.rico.player.seek(1));
  const plain = await frame();

  section('Kutubxona');
  await openPanel(page, 'backdrop');
  await page.waitForFunction((n) => document.querySelectorAll('.backdrops .backdrop-card').length === n, IDS.length, { timeout: 10_000 }).catch(() => {});
  check(IDS.length === 18 && (await cards()).join() === IDS.join(), 'backgrounds.json dagi 18 ta fon galereyada');
  const chips = await page.locator('.backdrop-filter button').allTextContents();
  check(chips.join() === ['Hammasi', ...CATALOG.categories].join(), 'toifalar ro‘yxatdan', chips.join(', '));
  check(await page.locator('.backdrops img[loading="lazy"]').count() === 18, 'kichik rasmlar loading="lazy"');
  check(await page.locator('[data-backdrop="none"]').isVisible() && await page.locator('#backdropUpload').isVisible(),
    '«Fonsiz» va «O‘z rasmimni yuklash» tugmalari');
  check(!full.length, 'ro‘yxat ochilganda katta rasm yuklanmadi', full.join());
  await shot(page, 'fon-bolimi-bosh');

  section('Saralash va qidiruv');
  for (const category of CATALOG.categories) {
    await page.click(`[data-category="${category}"]`);
    const want = CATALOG.backgrounds.filter((b) => b.category === category).map((b) => b.id);
    check((await cards()).join() === want.join(), `toifa: ${category}`, `${want.length} ta`);
  }
  await page.click('[data-category=""]');
  await page.locator('#backdropSearch').pressSequentially('oq ');
  check((await cards()).join() === 'oq-studiya,oq-doska', 'nom bo‘yicha qidiruv', (await cards()).join());
  await page.fill('#backdropSearch', 'ko‘k');
  check((await cards()).join() === 'kok-fon', 'tirnoq turi qidiruvga xalaqit bermaydi', (await cards()).join());
  await page.fill('#backdropSearch', 'zzz');
  check(!(await cards()).length && await page.locator('[data-panel="backdrop"] .hint:has-text("Bunday nomli fon")').isVisible(), 'topilmasa aytiladi');
  await page.fill('#backdropSearch', '');
  check((await cards()).length === 18, 'qidiruv tozalanganda hammasi qaytadi');

  section('Fayllar');
  const files = await page.evaluate(async () => {
    const { catalog } = await import('/src/backdrop/library.ts');
    const size = async (url) => {
      const response = await fetch(url);
      if (!response.ok) return '';
      const bitmap = await createImageBitmap(await response.blob()).catch(() => null);
      return bitmap ? `${bitmap.width}x${bitmap.height}` : '';
    };
    return Promise.all((await catalog()).backgrounds.map(async (b) =>
      [b.id, await size(b.landscape), await size(b.portrait), await size(b.thumbLandscape), await size(b.thumbPortrait)].join(' ')));
  });
  const wrong = files.filter((f) => !/ 1920x1080 1080x1920 384x216 216x384$/.test(f));
  check(files.length === 18 && !wrong.length, 'har fonning ikki rasmi va ikki kichik rasmi bor', wrong.join('; '));
  full.length = 0; // yuqoridagi tekshiruv o‘zi so‘ragan

  section('Personajni ajratish');
  await card(BG);
  const studio = await frame();
  check(full.join() === `/backgrounds/9x16/${BG}.jpg`, 'tanlanganda faqat o‘sha formatdagi katta rasm yuklandi', full.join());
  const border = await page.locator('.backdrop-card.on').evaluate((c) => getComputedStyle(c).borderTopColor);
  check(await page.locator('.backdrop-card.on').count() === 1 && border === 'rgb(255, 212, 59)', 'tanlangan fon sariq ramkada', border);
  const cut = await page.evaluate(() => {
    const { store, media } = window.rico;
    const found = media.get(store.project.clips[0].assetId).cut;
    return found && { box: found.box, width: found.bitmap.width, height: found.bitmap.height };
  });
  check(cut && cut.box.w > cut.width * 0.5 && cut.box.h > cut.height * 0.6, 'personaj rasmdan ajratildi', JSON.stringify(cut?.box));
  check(await diff(plain, studio, [0, 0, 1, 0.2]) > 8, 'personaj ortidagi fon almashdi');
  await shot(page, 'fon-bolimi');

  section('18 ta fon, ikki format');
  const names = CATALOG.backgrounds.map((b) => [b.id, b.name]);
  for (const [aspect, folder, size, width, height] of [['9:16', '9x16', '1080x1920', 180, 320], ['16:9', '16x9', '1920x1080', 320, 180]]) {
    await format(aspect);
    const frames = [];
    const bad = [];
    for (const [id, name] of names) {
      await card(id);
      frames.push([name, await frame()]);
      const drawn = await plate();
      if (!drawn.file.endsWith(`/backgrounds/${folder}/${id}.jpg`) || drawn.size !== size) bad.push(`${id}: ${drawn.file} ${drawn.size}`);
    }
    const canvas = await page.evaluate(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
    check(canvas[0] * height === canvas[1] * width, `${aspect}: kadr nisbati`, canvas.join('×'));
    check(!bad.length, `${aspect}: hamma fon ${folder} faylidan chizildi`, bad.join('; '));
    let smallest = 255;
    for (let i = 1; i < frames.length; i++) smallest = Math.min(smallest, await diff(frames[i - 1][1], frames[i][1], [0, 0, 1, 0.45]));
    check(smallest > 3, `${aspect}: bosilganda fon almashadi`, `eng kichik farq ${smallest.toFixed(1)}`);
    save(`fon-${aspect.replace(':', 'x')}`, await sheet(frames, width, height));
  }

  section('Format almashganda');
  await format('9:16');
  await card(BG);
  for (const [aspect, folder] of [['16:9', '16x9'], ['9:16', '9x16'], ['1:1', '16x9'], ['4:5', '9x16']]) {
    await page.evaluate((a) => window.rico.store.update((p) => (p.aspect = a)), aspect);
    await frame();
    const drawn = await plate();
    check((await project()).backdrop.id === BG && drawn.file.endsWith(`/${folder}/${BG}.jpg`)
      && await page.locator(`.backdrop-card.on[data-backdrop="${BG}"]`).count() === 1, `${aspect}: fon saqlandi, fayli ${folder}`, drawn.file);
  }
  // sahnada personaj harakati kadrni yaqinlashtiradi: kesishni fonni chizuvchi kodning o‘zida o‘lchaymiz
  const [square, cropped, stretched] = await page.evaluate(async (id) => {
    const { BackdropPainter } = await import('/src/backdrop/paint.ts');
    const { plateOf, prepareBackdrop } = await import('/src/backdrop/library.ts');
    const { store, media } = window.rico;
    const backdrop = { id, blur: 0, brightness: 0, temperature: 0, place: {} };
    await prepareBackdrop({ ...store.project, aspect: '1:1', backdrop }, media);
    const image = await createImageBitmap(await (await fetch(`/backgrounds/16x9/${id}.jpg`)).blob());
    const url = async (canvas) => {
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `data:image/png;base64,${btoa(text)}`;
    };
    const make = (sx, sw) => {
      const canvas = new OffscreenCanvas(1080, 1080);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, sx, 0, sw, image.height, 0, 0, 1080, 1080);
      return canvas;
    };
    const drawn = new BackdropPainter().compose(0, backdrop, '1:1', 1080, 1080, plateOf(backdrop, '1:1', media), null);
    return [await url(drawn), await url(make((image.width - image.height) / 2, image.height)), await url(make(0, image.width))];
  }, BG);
  const [near, far] = [await diff(square, cropped), await diff(square, stretched)];
  check(near < 1 && far > 10, '1:1: rasm cho‘zilmaydi, markazdan kesiladi', `kesilgan ${near.toFixed(1)}, cho‘zilgan ${far.toFixed(1)}`);

  section('Surish va kattalashtirish');
  await format('9:16');
  await card(BG);
  await frame();
  const drag = async (dx, dy) => {
    await page.locator('#preview').scrollIntoViewIfNeeded();
    const box = await page.locator('#preview').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.6];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * dx, y + box.height * dy, { steps: 6 });
    await page.mouse.up();
  };
  await drag(0.15, -0.05);
  let place = (await project()).backdrop.place;
  check(Math.abs(place['9:16']?.x - 0.15) < 0.02 && Math.abs(place['9:16']?.y + 0.05) < 0.02 && !place['16:9'],
    'sichqoncha bilan surildi', JSON.stringify(place));
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(500);
  place = (await project()).backdrop.place;
  check(place['9:16'].scale > 1.2 && place['9:16'].scale < 1.5, 'g‘ildirak bilan kattalashdi', String(place['9:16'].scale));
  const moved = await frame();
  check(await diff(studio, moved) > 4, 'surilgani kadrda ko‘rinadi');
  await format('16:9');
  await frame();
  await drag(-0.2, 0);
  place = (await project()).backdrop.place;
  check(place['16:9']?.x < -0.15 && Math.abs(place['9:16'].x - 0.15) < 0.02, 'har format uchun alohida saqlanadi', JSON.stringify(place));
  await set('Kattaligi', 0.8);
  check((await project()).backdrop.place['16:9'].scale === 0.8, 'slayder bilan kattalik');
  await format('9:16');
  await page.click('#backdropReset');
  place = (await project()).backdrop.place;
  check(!place['9:16'] && place['16:9'], 'tiklash faqat joriy formatga ta’sir qiladi');
  await page.click('#undo');
  check((await project()).backdrop.place['9:16']?.scale > 1.2, 'bekor qilish joylashuvni qaytaradi');
  await page.click('#backdropReset');

  section('Sozlamalar');
  const clean = await frame();
  const background = [0, 0, 1, 0.22];
  await set('Fon xiraligi', 20);
  const blurred = await frame();
  check((await project()).backdrop.blur === 20 && await diff(clean, blurred, background) > 1, 'xiralik');
  await set('Fon xiraligi', 0);
  await set('Fon yorqinligi', 0.4);
  const bright = await frame();
  check(await diff(clean, bright, background) > 8, 'yorqinlik');
  await set('Fon yorqinligi', 0);
  await set('Rang harorati', -1);
  const cold = await frame();
  check(await diff(clean, cold, background) > 5, 'rang harorati', (await diff(clean, cold, background)).toFixed(1));
  await set('Rang harorati', 0);
  check(await diff(clean, await frame()) < 1, 'asl qiymatda avvalgi kadr');

  section('O‘z fonim');
  const clips = (await project()).clips.length;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#backdropUpload')]);
  await chooser.setFiles([fixture('rasm1.png')]);
  await page.waitForFunction(() => window.rico.store.project.backdrop?.id.startsWith('asset:'), null, { timeout: 30_000 });
  let p = await project();
  const own = p.assets.find((a) => `asset:${a.id}` === p.backdrop.id);
  check(own?.backdrop === true && p.clips.length === clips, 'yuklangan rasm fon bo‘ldi, vaqt chizig‘iga qo‘shilmadi');
  check(await page.locator('.backdrop-card.on[data-backdrop^="asset:"]').count() === 1, 'galereyada belgilangan');
  check(await page.locator('[data-category=":own"]').count() === 1, '«Mening» toifasi paydo bo‘ldi');
  check(await diff(clean, await frame(), background) > 8, 'kadrda ko‘rinadi');

  section('Fonsiz');
  await card('none');
  check((await project()).backdrop === null && await diff(plain, await frame()) < 1, 'avvalgi ko‘rinish qaytdi');
  check(await page.locator('[data-backdrop="none"].on').count() === 1, '«Fonsiz» belgilangan');
  await card(BG);

  section('Shaffof PNG');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(300, 250, 130, 0, 7);
    ctx.fill();
    ctx.fillRect(130, 370, 340, 530);
    return canvas.toDataURL('image/png');
  });
  await openPanel(page, 'media');
  const [mediaChooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#addMedia')]);
  await mediaChooser.setFiles([{ name: 'shakl.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') }]);
  await page.waitForFunction(() => window.rico.store.project.assets.some((a) => a.name === 'shakl.png'), null, { timeout: 30_000 });
  const see = await page.evaluate(async () => {
    const { store, media, player } = window.rico;
    const asset = store.project.assets.find((a) => a.name === 'shakl.png');
    if (!store.project.clips.some((c) => c.assetId === asset.id)) window.rico.addToTimeline(asset.id);
    const { place } = await import('/src/core/timeline.ts');
    const at = place(store.project.clips).find((x) => x.clip.assetId === asset.id);
    player.seek(at.start + 1);
    const found = await media.cutout(asset);
    return { transparent: media.get(asset.id).transparent, box: found?.box };
  });
  check(see.transparent && Math.abs(see.box.x - 130) <= 2 && Math.abs(see.box.w - 340) <= 4 && Math.abs(see.box.y - 120) <= 2,
    'shaffof joyli rasm ajratilmasdan ishlatildi', JSON.stringify(see));
  save('fon-shaffof', await frame());

  await page.evaluate((id) => window.rico.store.update((p) => {
    p.cues = [];
    p.backdrop.id = id;
  }), BG);

  section('Eksport');
  await openPanel(page, 'backdrop');
  for (const [aspect, width, height] of [['9:16', 1080, 1920], ['16:9', 1920, 1080]]) {
    await format(aspect);
    await page.evaluate(() => window.rico.player.seek(1));
    const preview = await frame();
    const result = await page.evaluate(async () => {
      const { store, media } = window.rico;
      const { exportVideo } = await import('/src/export/export.ts');
      const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
      const blob = await exportVideo({ project: store.project, media, short: 1080, signal: new AbortController().signal, onProgress: () => {} });
      // kadr dekodlab olinadi: <video> yuklama ostida seeked paytida bo‘sh kadr berishi mumkin
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      const duration = await input.computeDuration();
      const { canvas } = await new CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(1.001);
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      copy.getContext('2d').drawImage(canvas, 0, 0);
      return { width: copy.width, height: copy.height, duration, bytes: blob.size, frame: copy.toDataURL('image/png') };
    });
    save(`fon-eksport-${aspect.replace(':', 'x')}`, result.frame);
    check(result.width === width && result.height === height, `${aspect}: ${width}×${height} MP4`,
      `${result.width}×${result.height}, ${result.duration.toFixed(1)} s, ${Math.round(result.bytes / 1024)} KB`);
    const gap = await diff(preview, result.frame);
    check(gap < 10, `${aspect}: videoda tanlangan fon va personaj joyi ko‘rish oynasidagidek`, `farq ${gap.toFixed(1)}`);
  }

  section('Eski loyihadagi fon');
  await page.evaluate(() => window.rico.store.update((p) => (p.backdrop.id = 'shifokor')));
  await frame();
  const legacy = await plate();
  check(legacy.file.endsWith('/assets/backgrounds/shifokor.jpg') && !!legacy.size, 'eski fon o‘z rasmi bilan ochiladi', legacy.file);
  await page.waitForSelector('.backdrop-card.on[data-backdrop="shifokor"]', { timeout: 5000 }).catch(() => {});
  check(await page.locator('.backdrop-card.on[data-backdrop="shifokor"]').count() === 1, 'galereyada belgilangan holda ko‘rinadi');
  await card(BG);

  section('Konsol');
  const bad = errors.filter((e) => !NOISE.test(e));
  check(!bad.length, 'xato va ogohlantirish yo‘q', bad.slice(0, 5).join(' | '));

  section('Rasm topilmasa');
  const saved = (await project()).backdrop;
  await page.waitForTimeout(1000); // avto saqlash
  await page.route('**/backgrounds/**/*.jpg', (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await page.evaluate(() => window.rico.ready);
  check(JSON.stringify((await project()).backdrop) === JSON.stringify(saved), 'sahifa qayta ochilganda fon va joylashuv saqlanadi', JSON.stringify(saved));
  await openPanel(page, 'backdrop');
  await card('kok-fon');
  await page.evaluate(() => window.rico.player.seek(1));
  const fallback = await frame();
  check(!(await plate()).size, 'rasm yuklanmadi');
  await page.waitForSelector('[data-panel="backdrop"] .warn:has-text("yuklanmadi")', { timeout: 5000 }).catch(() => {});
  check(await page.locator('[data-panel="backdrop"] .warn:has-text("yuklanmadi")').isVisible(), 'yuklanmagani panelda aytiladi');
  const pixel = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const at = (y) => [...ctx.getImageData(4, y, 1, 1).data.slice(0, 3)];
    return { top: at(4), bottom: at(bitmap.height - 4) };
  }, fallback);
  check(Math.max(...pixel.top) > 30 && pixel.top.join() !== pixel.bottom.join(), 'o‘rniga gradient fon', JSON.stringify(pixel));
  save('fon-gradient', fallback);
  await settle(page);
} catch (e) {
  check(false, 'sinov to‘xtadi', e.stack);
} finally {
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi joyida');
process.exit(failures ? 1 : 0);
