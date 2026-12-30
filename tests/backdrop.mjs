/**
 * «Fon» bo‘limi: 10 ta fon ikkala formatda, personajni ajratish, surish va kattalashtirish,
 * sozlamalar, o‘z foni, shaffof PNG, topilmagan rasm va tanlangan fon bilan eksport.
 *   node tests/backdrop.mjs
 * SOFTWARE=1 — videokartasiz chiziladi (videokarta boshqa ish bilan band bo‘lsa).
 * Natija: tests/out/fon-9x16.png va fon-16x9.png — hamma fonning umumiy ko‘rinishi.
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, settle, shot, start, NOISE } from './browser.mjs';

const IDS = ['studio', 'shifokor', 'palata', 'sinf', 'kutubxona', 'majlis', 'mehmonxona', 'oshxona', 'kafe', 'podkast'];

rmSync(join(out, `backdrop-${process.env.CHANNEL || 'chrome'}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({
  profile: 'backdrop', port: 5362, args: process.env.SOFTWARE ? ['--use-angle=swiftshader'] : [],
});
const project = () => page.evaluate(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const save = (name, url) => writeFileSync(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
const card = (id) => page.click(`.backdrop-card[data-backdrop="${id}"]`);
const format = (aspect) => page.click(`[data-format="${aspect}"]`);
const set = (label, value) => page.locator(`#right input[aria-label="${label}"]`).fill(String(value));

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
  const columns = 5;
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

const plateLoaded = () => page.evaluate(async () => {
  const { store, media } = window.rico;
  const { plateOf, prepareBackdrop } = await import('/src/backdrop/library.ts');
  await prepareBackdrop(store.project, media);
  return plateOf(store.project.backdrop, media).image !== null;
});

try {
  page.on('dialog', (d) => d.accept());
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
  await page.click('#left [data-tab="script"]');
  await page.click('.character[data-character="nigora"]');
  await page.fill('#script', 'Salom, bugun yangi fonni sinab ko‘ramiz.\n\nPersonaj tanlangan xonada gapiradi.');
  await page.click('#createVideo');
  await page.waitForSelector('#toast:has-text("Video tayyor")', { timeout: 90_000 });
  check((await project()).clips.length === 2, 'ikki sahnali video tayyor');
  await page.evaluate(() => window.rico.player.seek(1));
  const plain = await frame();

  section('Bo‘lim');
  await page.click('#right [data-tab="backdrop"]');
  await page.waitForFunction(() => document.querySelectorAll('.backdrop-card').length === 11, null, { timeout: 10_000 }).catch(() => {});
  const list = await page.evaluate(async () => (await (await import('/src/backdrop/library.ts')).backgrounds()).map((b) => [b.id, b.name]));
  check(list.map(([id]) => id).join() === IDS.join(), 'backgrounds.json: 10 ta fon', list.map(([, name]) => name).join(', '));
  check(await page.locator('.backdrop-card').count() === 11, 'galereyada «Fonsiz» va 10 ta kichik rasm');
  const files = await page.evaluate(async () => {
    const { backgrounds, thumbUrl } = await import('/src/backdrop/library.ts');
    const size = async (url) => {
      const response = await fetch(url);
      if (!response.ok) return null;
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob).catch(() => null);
      return bitmap && { width: bitmap.width, height: bitmap.height, bytes: blob.size };
    };
    return Promise.all((await backgrounds()).map(async (b) => ({
      id: b.id, full: await size(`/assets/backgrounds/${b.file}`), thumb: await size(thumbUrl(b)),
    })));
  });
  check(files.length === 10 && files.every((f) => f.full && f.full.width === f.full.height && f.full.width >= 2048),
    'har bir rasm kvadrat, kamida 2048 px', files.map((f) => `${f.id} ${f.full?.width}px ${Math.round((f.full?.bytes ?? 0) / 1024)}KB`).join(', '));
  check(files.every((f) => f.thumb && f.thumb.width <= 320), 'kichik rasmlar bor');

  section('Personajni ajratish');
  await card('studio');
  const studio = await frame();
  const cut = await page.evaluate(() => {
    const { store, media } = window.rico;
    const found = media.get(store.project.clips[0].assetId).cut;
    return found && { box: found.box, width: found.bitmap.width, height: found.bitmap.height };
  });
  check(cut && cut.box.w > cut.width * 0.5 && cut.box.h > cut.height * 0.6, 'personaj rasmdan ajratildi', JSON.stringify(cut?.box));
  check(await diff(plain, studio, [0, 0, 1, 0.2]) > 8, 'personaj ortidagi fon almashdi');
  await shot(page, 'fon-bolimi');

  section('10 ta fon, ikki format');
  for (const [aspect, width, height] of [['9:16', 270, 480], ['16:9', 384, 216]]) {
    await format(aspect);
    const frames = [];
    let loaded = 0;
    for (const [id, name] of list) {
      await card(id);
      frames.push([name, await frame()]);
      if (await plateLoaded()) loaded++;
    }
    const size = await page.evaluate(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
    check(size[0] * height === size[1] * width, `${aspect}: kadr nisbati`, size.join('×'));
    check(frames.length === 10 && loaded === 10, `${aspect}: 10 ta rasm yuklandi`, `${loaded}/10`);
    let smallest = 255;
    for (let i = 1; i < frames.length; i++) smallest = Math.min(smallest, await diff(frames[i - 1][1], frames[i][1], [0, 0, 1, 0.3]));
    check(smallest > 5, `${aspect}: bosilganda fon almashadi`, `eng kichik farq ${smallest.toFixed(1)}`);
    if (frames.length) save(`fon-${aspect.replace(':', 'x')}`, await sheet(frames, width, height));
  }

  section('Surish va kattalashtirish');
  await format('9:16');
  await card('studio');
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
  await set('Xiralik', 20);
  const blurred = await frame();
  check((await project()).backdrop.blur === 20 && await diff(clean, blurred, background) > 1, 'xiralik');
  await set('Xiralik', 0);
  await set('Yorqinlik', 0.4);
  const bright = await frame();
  check(await diff(clean, bright, background) > 8, 'yorqinlik');
  await set('Yorqinlik', 0);
  await set('Rang harorati', 1);
  const warm = await frame();
  check(await diff(clean, warm, background) > 5, 'rang harorati');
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
  check(await diff(clean, await frame(), background) > 8, 'kadrda ko‘rinadi');

  section('Fonsiz');
  await card('none');
  check((await project()).backdrop === null && await diff(plain, await frame()) < 1, 'avvalgi ko‘rinish qaytdi');
  await card('studio');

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
  await page.click('#left [data-tab="media"]');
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

  section('Gapirish animatsiyasi');
  await page.evaluate(() => window.rico.store.update((p) => {
    p.cues = [];
    p.backdrop.id = 'studio';
  }));
  const talking = [];
  for (const t of [0.35, 0.5, 0.65, 0.8]) {
    await page.evaluate((t) => window.rico.player.seek(t), t);
    talking.push(await frame());
  }
  let most = 0;
  for (const next of talking.slice(1)) most = Math.max(most, await diff(talking[0], next, [0.3, 0.25, 0.4, 0.35]));
  const still = await diff(talking[0], talking[1], [0, 0, 1, 0.15]);
  check(most > 0.4 && still < 0.3, 'fon qimirlamaydi, yuz qimirlaydi', `yuz ${most.toFixed(2)}, fon ${still.toFixed(2)}`);

  section('Eksport');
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

  section('Konsol');
  const bad = errors.filter((e) => !NOISE.test(e));
  check(!bad.length, 'xato va ogohlantirish yo‘q', bad.slice(0, 5).join(' | '));

  section('Rasm topilmasa');
  const saved = (await project()).backdrop;
  await page.waitForTimeout(1000); // avto saqlash
  await page.route('**/assets/backgrounds/**/*.jpg', (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await page.evaluate(() => window.rico.ready);
  check(JSON.stringify((await project()).backdrop) === JSON.stringify(saved), 'sahifa qayta ochilganda fon va joylashuv saqlanadi', JSON.stringify(saved));
  await page.click('#right [data-tab="backdrop"]');
  await card('kafe');
  await page.evaluate(() => window.rico.player.seek(1));
  const fallback = await frame();
  check(!(await plateLoaded()), 'rasm yuklanmadi');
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
