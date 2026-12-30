/**
 * «Gapirtirish» sinovi haqiqiy Chrome/Edge’da: npm run e2e:talk
 * Chizilgan namuna yuz, sun’iy ovoz (bo‘g‘in o‘rnida ton) va tayyor subtitr.
 * Avval qo‘lda belgilash yo‘li (yuz topilmagan holat), keyin avtomatik yuz.
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
rmSync(join(out, `talk-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'talk' });
const rico = (fn, arg) => page.evaluate(fn, arg);
const idle = (ms = 500) => page.waitForTimeout(ms);

try {
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  // sinov moduli oldindan yuklanadi: Vite paketlarni qayta tayyorlasa, sahifa o‘rtada yangilanmasin
  await rico(() => import('/tests/fixtures.ts').then(() => {}));
  await idle(1500);
  await page.waitForFunction(() => window.rico);

  const setup = (manual) => rico(async (manual) => {
    const { drawTestFace } = await import('/portret/src/face/testFace.ts');
    const { encodeWav } = await import('/src/media/decode.ts');
    const { applyScenes } = await import('/src/features/script.ts');
    const canvas = document.createElement('canvas');
    drawTestFace(canvas);
    const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const rate = 24000;
    const samples = new Float32Array(rate * 3.6);
    for (const [a, b] of [[0, 1.3], [2.1, 3.6]]) {
      for (let i = a * rate; i < b * rate; i++) samples[i | 0] = 0.3 * Math.sin((2 * Math.PI * 180 * i) / rate);
    }
    const { media, store } = window.rico;
    const picture = await media.import(new File([png], 'yuz.png', { type: 'image/png' }));
    // qo‘lda belgilash yo‘li: avtomatik qidiruv hech narsa topmagandek
    if (manual) picture.face = { points: [], gender: 'erkak', found: [] };
    const voice = await media.import(new File([encodeWav(samples, rate)], 'ai-ovoz-1.wav', { type: 'audio/wav' }));
    const words = [['Mana', 0, 0.6], ['bobom!', 0.6, 1.3], ['A1', 2.1, 2.5], ['oson', 2.5, 3.6]]
      .map(([text, start, end]) => ({ text, start, end }));
    store.update((p) => {
      applyScenes(p, [{ media: picture, voice, words }], true);
      p.clips[0].motion = 'none';
    });
    await media.pcm(voice.id);
    window.rico.select({ kind: 'clip', id: store.project.clips[0].id });
  }, manual);
  await setup(true);
  await idle(600);

  // «Gapirtirish»ni belgisiz yoqish — ogohlantirish
  await page.getByText('Gapirtirish', { exact: true }).click();
  await idle(200);
  check(/Yuz topilmadi/.test(await page.locator('.panel-body .warn').textContent()), 'belgilanmagan yuz: ogohlantirish chiqadi');

  // 5 bosish
  await page.click('#markFace');
  await idle(400);
  const canvas = page.locator('#faceCanvas');
  const click = async (x, y) => {
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + (x / 900) * box.width, box.y + (y / 1200) * box.height);
  };
  for (const [x, y] of [[340, 499], [560, 499], [353, 731], [547, 731], [450, 872]]) await click(x, y);
  await idle(300);
  await shot(page, 'talk-1-nuqtalar');

  // qosh nuqtasini sudrab tuzatish mumkinligi
  const before = await canvas.evaluate((c) => c.toDataURL());
  const box = await canvas.boundingBox();
  const points = await rico(async () => {
    const { fitTemplate, IDX } = await import('/portret/src/face/template.ts');
    const fitted = fitTemplate({ eyeL: { x: 340, y: 499 }, eyeR: { x: 560, y: 499 }, mouthL: { x: 353, y: 731 }, mouthR: { x: 547, y: 731 }, chin: { x: 450, y: 872 } });
    const used = fitted.filter((_, i) => !IDX['neck.0'] || i < IDX['neck.0']);
    const xs = used.map((p) => p.x);
    const ys = used.map((p) => p.y);
    const pad = (Math.max(...xs) - Math.min(...xs)) * 0.08;
    const x = Math.max(0, Math.min(...xs) - pad);
    const y = Math.max(0, Math.min(...ys) - pad);
    return { brow: fitted[IDX['browL.2']], view: { x, y, w: Math.min(900, Math.max(...xs) + pad) - x, h: Math.min(1200, Math.max(...ys) + pad) - y } };
  });
  const sx = box.x + ((points.brow.x - points.view.x) / points.view.w) * box.width;
  const sy = box.y + ((points.brow.y - points.view.y) / points.view.h) * box.height;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx, sy - 12, { steps: 4 });
  await page.mouse.up();
  check(before !== (await canvas.evaluate((c) => c.toDataURL())), 'nuqta sudraladi');
  await page.click('#faceSave');
  await idle(500);
  const saved = await rico(() => {
    const p = window.rico.store.project;
    return { points: p.assets.find((a) => a.name === 'yuz.png').face?.points.length, talk: p.clips[0].talk };
  });
  check(saved.points > 80 && saved.talk, 'nuqtalar rasm bilan saqlandi, klip gapiradi', JSON.stringify(saved));
  check((await page.locator('.panel-body .warn').count()) === 0, 'ogohlantirish yo‘qoldi');

  // vaqtlar: «a» tovushi, pauza, «b»
  const at = await rico(async () => {
    const { buildSpeech } = await import('/src/talk/speech.ts');
    const s = buildSpeech(window.rico.store.project, (id) => window.rico.media.get(id)?.decoded);
    const frame = (t) => Math.round(t * 30) / 30;
    const mid = (x) => frame((x.start + x.end) / 2 - 0.035);
    return { open: mid(s.track.find((x) => x.v === 'a')), pause: 2.0, lips: mid(s.track.find((x) => x.v === 'bmp')), track: s.track.length };
  });

  /** og‘iz sohasidagi qorong‘i (og‘iz ichi) piksellar; 900×1200 rasm 540×960 kadrda 0.8 marta */
  const dark = (data, w, h) => {
    let n = 0;
    for (let y = Math.round(h * 0.585); y < h * 0.66; y++) {
      for (let x = Math.round(w * 0.4); x < w * 0.6; x++) {
        const i = (y * w + x) * 4;
        if (data[i] < 75 && data[i + 1] < 45) n++;
      }
    }
    return n;
  };
  await page.getByText('Sinov rejimi').click();
  await rico((t) => window.rico.player.seek(t), at.open);
  await idle(600);
  const info = await page.locator('#talkDebug').textContent();
  check(/tovush: a .*og‘iz \d/.test(info), 'sinov rejimi: tovush va og‘iz qiymati', info);
  await shot(page, 'talk-2-ochiq');
  await rico((t) => window.rico.player.seek(t), at.pause);
  await idle(600);
  check(/tovush: sil .*og‘iz 0\.[0-9]%/.test(await page.locator('#talkDebug').textContent()), 'pauzada og‘iz yopiq', await page.locator('#talkDebug').textContent());
  await shot(page, 'talk-3-pauza');
  await page.getByText('Sinov rejimi').click();

  const preview = {};
  for (const key of ['open', 'pause', 'lips']) {
    await rico((t) => window.rico.player.seek(t), at[key]);
    await idle(300);
    const size = await rico(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
    const data = await rico(() => Array.from(window.rico.player.snapshot()));
    preview[key] = dark(data, ...size);
  }
  check(preview.open > preview.pause + 150 && preview.lips < preview.pause + 60,
    'ko‘rish: «a» da ochiq, pauza va m/b/p da yopiq', JSON.stringify(preview));

  // fon qimirlamaydi: harakatlangan rasmning chap yuqori burchagi vaqtga bog‘liq emas
  // (kadrda butun videoning sekin zoomi bor, shuning uchun rasmning o‘zi solishtiriladi)
  const corner = (t) => rico(async (v) => {
    const { Scene } = await import('/src/render/scene.ts');
    const { player, store, media } = window.rico;
    const image = new Scene(store.project, media, player.talker).animatedImage(store.project.clips[0], v);
    const g = new OffscreenCanvas(80, 80).getContext('2d');
    g.drawImage(image, 0, 0);
    return Array.from(g.getImageData(0, 0, 80, 80).data).join();
  }, t);
  check((await corner(at.open)) === (await corner(at.pause)), 'fon qimirlamaydi');

  await page.click('#export');
  await page.selectOption('#quality', '720');
  await page.click('#startExport');
  await page.waitForSelector('#downloadLink', { timeout: 420_000 });
  const exported = await rico(async ([times, count]) => {
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const dark = new Function(`return (${count})`)();
    const blob = await (await fetch(document.querySelector('#downloadLink').href)).blob();
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const sink = new CanvasSink(await input.getPrimaryVideoTrack());
    const frames = {};
    const shots = {};
    for (const [key, t] of Object.entries(times)) {
      const { canvas } = await sink.getCanvas(t + 0.001);
      frames[key] = dark(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      shots[key] = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    }
    return { frames, shots };
  }, [{ open: at.open, pause: at.pause, lips: at.lips }, dark.toString()]);
  const file = exported.frames;
  for (const [key, data] of Object.entries(exported.shots)) writeFileSync(join(out, `talk-mp4-${key}.jpg`), Buffer.from(data, 'base64'));
  check(file.open > file.pause + 250 && file.lips < file.pause + 100, 'MP4: «a» da ochiq, pauza va m/b/p da yopiq', JSON.stringify(file));
  await page.click('#closeExport');

  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  check(await rico(() => window.rico.store.project.clips[0].talk && window.rico.store.project.assets.some((a) => a.face)), 'qayta ochilganda saqlangan');

  // ---------- Avtomatik yuz ----------
  page.on('dialog', (d) => d.accept());
  await page.click('#right [data-tab="project"]');
  await page.click('#newProject');
  await idle(800);
  await rico(() => import('/tests/fixtures.ts').then(() => {}));
  await setup(false);
  await idle(800);
  await page.click('#right [data-tab="clip"]');
  check((await page.locator('#faceFound').count()) === 1 && (await page.locator('#markFace').count()) === 0,
    'yuz o‘zi topildi, qo‘lda belgilash so‘ralmaydi');
  check(await page.getByLabel('Gapirtirish').isChecked() && (await page.locator('.panel-body .warn').count()) === 0,
    'nutq bor klipda «Gapirtirish» yoqilgan, ogohlantirish yo‘q');

  await page.getByText('Sinov rejimi').click();
  await rico((t) => window.rico.player.seek(t), at.open);
  await idle(700);
  check(/tovush: a .*og‘iz [1-9]\d/.test(await page.locator('#talkDebug').textContent()), 'avtomatik yuz: «a» da og‘iz ochiq', await page.locator('#talkDebug').textContent());
  await shot(page, 'talk-4-avto-nuqtalar');
  await page.getByText('Sinov rejimi').click();

  const auto = {};
  for (const key of ['open', 'pause', 'lips']) {
    await rico((t) => window.rico.player.seek(t), at[key]);
    await idle(400);
    const size = await rico(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
    auto[key] = dark(await rico(() => Array.from(window.rico.player.snapshot())), ...size);
    if (key === 'open') await shot(page, 'talk-5-avto-ochiq');
  }
  check(auto.open > auto.pause + 150 && auto.lips < auto.pause + 60, 'avtomatik ko‘rish: «a» da ochiq, pauza va m/b/p da yopiq', JSON.stringify(auto));

  // eksport qilingan kadr ko‘rishdagi bilan bir xil
  const compare = await rico(async (t) => {
    const { exportVideo } = await import('/src/export/export.ts');
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const { player, store, media } = window.rico;
    const blob = await exportVideo({ project: store.project, media, short: 720, signal: new AbortController().signal, onProgress: () => {} });
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const { canvas } = await new CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(t + 0.001);
    player.seek(t);
    await new Promise((r) => setTimeout(r, 500));
    const preview = document.querySelector('#preview');
    const pixels = (source) => {
      const c = new OffscreenCanvas(180, 320).getContext('2d');
      c.drawImage(source, 0, 0, 180, 320);
      return c.getImageData(0, 0, 180, 320).data;
    };
    const shown = player.snapshot();
    const image = new ImageData(new Uint8ClampedArray(shown), preview.width, preview.height);
    const a = pixels(await createImageBitmap(image));
    const b = pixels(canvas);
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  }, at.open);
  check(compare < 4, 'eksport kadri ko‘rish bilan bir xil', `o‘rtacha farq ${compare.toFixed(2)} / 255`);
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'talk-xato').catch(() => {});
} finally {
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida xato va ogohlantirish yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
