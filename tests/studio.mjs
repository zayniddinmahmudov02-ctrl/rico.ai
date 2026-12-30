/**
 * 2–7-bosqich sinovi (haqiqiy Chrome/Edge’da): tezlik, keyframe, qatlam, rang,
 * effekt, ovoz, matn, aqlli amallar, shablon, kamera va eksport.
 *   REAL=C:/video.webm node tests/studio.mjs
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';
import { check, failures, fixture, makeFixtures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
const real = process.env.REAL && existsSync(process.env.REAL) ? process.env.REAL : null;
rmSync(join(out, `studio-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({
  port: 5345, profile: 'studio', viewport: { width: 1366, height: 720 },
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
page.setDefaultTimeout(60_000);
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const idle = (ms = 500) => page.waitForTimeout(ms);
const seek = async (t) => {
  await rico((v) => window.rico.player.seek(v), t);
  await idle(700);
};
const frame = () => rico(() => Array.from(window.rico.player.snapshot().filter((_, i) => i % 388 < 3)));
/** ko‘rish oynasidagi video elementining o‘z kadri (kamera zoomisiz) */
const element = () => rico(() => {
  const el = [...window.rico.player.videos.values()].sort((a, b) => b.used - a.used)[0].el;
  const g = new OffscreenCanvas(96, 54).getContext('2d');
  g.drawImage(el, 0, 0, 96, 54);
  return Array.from(g.getImageData(0, 0, 96, 54).data);
});
const differs = (a, b) => (a.length === b.length ? a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 16 ? 1 : 0), 0) / a.length : 1);
const tab = (side, id) => page.click(`#${side} [data-tab="${id}"]`);
const open = async (id) => {
  const el = page.locator(`details[data-section="${id}"]`);
  if (!(await el.getAttribute('open') !== null)) await el.locator('summary').click();
  await idle(150);
};
const set = async (selector, value) => {
  await page.locator(selector).evaluate((el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await idle(300);
};
/** element ichidagi nisbiy nuqtaga bosish (panel o‘zi suriladi) */
const clickAt = async (selector, x, y) => {
  const el = page.locator(selector);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  await el.click({ position: { x: box.width * x, y: box.height * y } });
  await idle(500);
};
const toast = () => rico(() => document.querySelector('#toast').textContent);
const total = () => rico(() => window.rico.player.duration);
const press = async (key) => {
  await page.keyboard.press(key);
  await idle(300);
};
const select = (kind, id) => rico(([k, i]) => window.rico.select({ kind: k, id: i }), [kind, id]);
const clipId = async (i = 0) => (await project()).clips[i].id;
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};
const jobDone = async () => {
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 300_000 });
  await idle(500);
};

async function freshProject(files) {
  await tab('right', 'project');
  await page.click('#newProject');
  await page.waitForFunction(() => !window.rico.store.project.assets.length);
  await tab('left', 'media');
  await page.click('#left [data-view="files"]');
  await choose('#addMedia', files);
  await page.waitForFunction((n) => window.rico.store.project.assets.length === n, files.length, { timeout: 120_000 });
  await idle(1200);
}

async function inspectMp4(path) {
  const input = new Input({ source: new FilePathSource(path), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  let frames = 0;
  for await (const _ of new EncodedPacketSink(video).packets()) frames++;
  const info = {
    width: await video.getDisplayWidth(), height: await video.getDisplayHeight(),
    video: await video.getCodec(), audio: audio ? await audio.getCodec() : null,
    duration: await input.computeDuration(), videoEnd: await video.computeDuration(),
    audioEnd: audio ? await audio.computeDuration() : 0, frames,
  };
  input.dispose();
  return info;
}

async function exportMp4(name, { quality = '720', fps = '30' } = {}) {
  await page.click('#export');
  await page.selectOption('#quality', quality);
  await page.selectOption('#fps', fps);
  await page.click('#startExport');
  await page.waitForSelector('#downloadLink, dialog .progress p:has-text("Xato")', { timeout: 420_000 });
  const problem = await page.locator('dialog .progress p').textContent();
  if (/Xato/.test(problem ?? '')) throw new Error(problem);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#downloadLink')]);
  const path = join(out, name);
  await file.saveAs(path);
  await page.click('#closeExport');
  return path;
}

/** eksport qilingan fayldagi oq chaqnashlar va signallar vaqti */
async function flashTimes(path) {
  await tab('left', 'media');
  await page.click('#left [data-view="files"]');
  await choose('#addMedia', [path]);
  await page.waitForFunction((name) => window.rico.store.project.assets.at(-1).name === name, basename(path), { timeout: 120_000 });
  const result = await rico(async () => {
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const asset = window.rico.store.project.assets.at(-1);
    const pcm = await window.rico.media.pcm(asset.id);
    const input = new Input({ source: new BlobSource(window.rico.media.get(asset.id).blob), formats: ALL_FORMATS });
    const sink = new CanvasSink(await input.getPrimaryVideoTrack());
    const flashes = [];
    let bright = false;
    for await (const { canvas, timestamp } of sink.canvases()) {
      const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width * 0.5, canvas.height * 0.5, 1, 1).data;
      const on = r > 200 && g > 200 && b > 200;
      if (on && !bright) flashes.push(timestamp);
      bright = on;
    }
    const beeps = [];
    let quiet = 4800;
    for (let i = 0; i < pcm.left.length; i++) {
      if (Math.abs(pcm.left[i]) > 0.08) {
        if (quiet >= 4800) beeps.push(i / 48000);
        quiet = 0;
      } else quiet++;
    }
    return { flashes, beeps };
  });
  await press('Control+z');
  return result;
}
const near = (a, b, tolerance) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
const list = (a) => a.map((v) => v.toFixed(2)).join(' ');

try {
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await makeFixtures(page);
  const make = async (name, fn, arg) => {
    if (existsSync(fixture(name))) return;
    writeFileSync(fixture(name), Buffer.from(await rico(fn, arg), 'base64'));
  };
  await make('chaqnash.mp4', async () => (await import('/tests/fixtures.ts')).flashes(640, 360, 6, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]));
  await make('yuruvchi.mp4', async () => (await import('/tests/fixtures.ts')).walker('/characters/jasur-rasmiy.jpg', 4));
  const source = real ?? fixture('gorizontal.mp4');
  console.log(real ? `Haqiqiy video: ${basename(real)}` : 'REAL berilmagan — o‘zimiz yasagan sinov videosi');

  section('2: tezlik');
  await freshProject([source]);
  const length = await total();
  await select('clip', await clipId());
  await open('speed');
  await set('#speed', Math.log10(2));
  check(Math.abs((await total()) - length / 2) < 0.05, '2x tezlik: davomiylik ikki barobar qisqardi', `${length.toFixed(2)} → ${(await total()).toFixed(2)}`);
  for (const id of ['kirish', 'final', 'orta', 'sakrash', 'zarba', 'puls']) {
    await open('speed');
    await page.click(`[data-speed="${id}"]`);
    await idle(150);
  }
  let p = await project();
  check(!!p.clips[0].speed?.curve, '6 ta tayyor egri chiziq qo‘llandi', `${(await total()).toFixed(2)} s`);
  await open('speed');
  await clickAt('details[data-section="speed"] canvas.curve', 0.3, 0.25);
  check((await project()).clips[0].speed.curve.length > p.clips[0].speed.curve.length, 'egri chiziqqa qo‘lda nuqta qo‘shildi');
  await open('speed');
  await page.click('[data-speed="tekis"]');
  await idle(200);
  check(!(await project()).clips[0].speed && Math.abs((await total()) - length) < 0.02, '1x: asl uzunlik qaytdi');
  await seek(1);
  const forward = await element();
  await open('speed');
  await page.getByLabel('Teskari o‘ynatish').check();
  await seek(length - 1);
  check(differs(await element(), forward) < 0.01, 'teskari: oxirida boshidagi kadr');
  await open('speed');
  await page.getByLabel('Teskari o‘ynatish').uncheck();
  await seek(2);
  await open('speed');
  await page.click('#freeze');
  await idle(600);
  p = await project();
  check(p.clips.length === 3 && p.clips[1].freeze && Math.abs((await total()) - length - 2) < 0.05, 'muzlatilgan kadr', `${p.clips.length} klip`);
  await seek(2.2);
  const still = await frame();
  await seek(3.6);
  check(differs(await frame(), still) < 0.01, 'muzlatilgan kadr qimirlamaydi');
  await press('Control+z');

  section('2: keyframe');
  await select('clip', await clipId());
  await seek(0);
  await press('k');
  await seek(2);
  await rico(() => [...document.querySelectorAll('[data-panel="clip"] details.frame')].forEach((d) => (d.open = true)));
  await set('#scale', 1.8);
  p = await project();
  check(p.clips[0].keys?.length === 2 && p.clips[0].keys[1].scale === 1.8, 'keyframe: o‘zgarish o‘zi yoziladi', String(p.clips[0].keys?.length));
  await seek(0);
  const k0 = await frame();
  await seek(2);
  check(differs(await frame(), k0) > 0.05, 'keyframe harakati ko‘rinadi');
  check((await page.locator('.tl-key').count()) >= 2, 'vaqt chizig‘ida keyframe belgilari');
  await rico(() => window.rico.store.update((q) => delete q.clips[0].keys));

  section('2: ustki qatlam, niqob, aralashtirish, chroma key');
  await tab('left', 'media');
  await choose('#addMedia', [fixture('rasm2.png')]);
  await page.waitForFunction(() => window.rico.store.project.assets.length === 2);
  await rico(() => window.rico.store.update((q) => {
    q.clips = q.clips.filter((c) => c.assetId === q.assets[0].id);
  }));
  await seek(1);
  const bare = await frame();
  await page.locator('.asset').nth(1).locator('.over').click();
  await idle(800);
  p = await project();
  check(p.overlays.length === 1, 'PIP qo‘shildi');
  await seek(1.2);
  const covered = await frame();
  await select('overlay', p.overlays[0].id);
  await open('mask');
  await page.selectOption('#maskType', 'circle');
  await idle(600);
  const masked = await frame();
  check(differs(masked, covered) > 0.01, 'doira niqobi');
  await page.selectOption('#blend', 'screen');
  await idle(600);
  check(differs(await frame(), masked) > 0.01, 'blend: ekran rejimi');
  await page.selectOption('#blend', 'normal');
  await open('chroma');
  await page.getByLabel('Rang bo‘yicha shaffof qilish').check();
  await set('#chromaColor', '#064e3b');
  await set('#chroma-similarity', 0.9);
  await idle(500);
  check(differs(await frame(), masked) > 0.01, 'chroma key rangni olib tashladi');
  await rico(() => window.rico.store.update((q) => (q.overlays = [])));

  section('3: rang');
  await select('clip', await clipId());
  await tab('right', 'color');
  await seek(1.5);
  let before = await frame();
  await set('#exposure', 0.5);
  check(differs(await frame(), before) > 0.2, 'ekspozitsiya');
  for (const id of ['shadows', 'highlights', 'sharpness', 'vignette']) await set(`#${id}`, 0.6);
  await open('hsl');
  await set('#hsl-1', -1);
  await open('curves');
  await clickAt('details[data-section="curves"] canvas.curve', 0.5, 0.25);
  p = await project();
  check(!!p.clips[0].color.curves && p.clips[0].color.hsl?.[0][1] === -1 && p.clips[0].color.vignette === 0.6, 'HSL va egri chiziq saqlandi');
  before = await frame();
  await page.click('[data-filter="sepiya"]').catch(async () => rico(() => window.rico.store.update((q) => (q.clips[0].color.filter = 'sepiya'))));
  await idle(600);
  check(differs(await frame(), before) > 0.05, 'yangi filtr (sepiya)');
  await shot(page, `studio-rang-${channel}`);
  await rico(() => window.rico.store.update((q) => {
    q.clips[0].color = { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, filter: 'none', filterStrength: 1, lut: null };
  }));

  section('3: effektlar va o‘tishlar');
  await rico(() => window.rico.select(null));
  await seek(0);
  await tab('right', 'effects');
  await seek(1);
  const clean = await frame();
  for (const id of ['xira', 'zoom', 'silkinish', 'glitch', 'chaqnash', 'radial', 'vhs', 'piksel', 'kozgu']) {
    await rico(() => window.rico.store.update((q) => (q.effects = [])));
    await seek(0.5);
    await tab('right', 'effects');
    await page.click(`[data-effect="${id}"]`);
    await seek(1.05);
    await rico(() => window.rico.select(null));
    await seek(1.55);
    const hit = await frame();
    await rico(() => window.rico.store.update((q) => (q.effects = [])));
    await seek(1.55);
    check(differs(hit, await frame()) > 0.005, `effekt: ${id}`);
  }
  check(clean.length > 0 && (await page.locator('.tl-track.effect').count()) === 0, 'effekt o‘chirilgach yo‘lak yashirinadi');
  await seek(length / 2);
  await rico(() => window.rico.select(null));
  await press('s');
  await rico(() => window.rico.select(null));
  p = await project();
  const second = await rico(async () => (await import('/src/core/timeline.ts')).place(window.rico.store.project.clips)[1].start);
  for (const type of ['white', 'blur', 'spin']) {
    await tab('right', 'effects');
    await page.click(`[data-transition="${type}"]`);
    await idle(700);
    const inside = await frame();
    await rico(() => window.rico.store.update((q) => (q.clips[1].transition = { type: 'none', duration: 0.5 })));
    await idle(600);
    check(p.clips.length === 2 && second > 0 && differs(inside, await frame()) > 0.005, `o‘tish: ${type}`);
  }

  section('4: ovoz');
  await freshProject([source]);
  await tab('right', 'audio');
  await open('ready');
  await page.click('[data-music="tong"]');
  await page.waitForFunction(() => window.rico.store.project.audio.some((a) => a.role === 'music'));
  await idle(800);
  check(true, 'o‘z musiqamiz qo‘shildi');
  await open('beats');
  await page.click('#detectBeats');
  await jobDone();
  p = await project();
  check(p.markers?.length > 5 && (await page.locator('.tl-marker').count()) === p.markers.length, 'ritm belgilari', `${p.markers?.length} ta`);
  await seek(1);
  await open('sfx');
  await page.click('[data-sfx="whoosh"]');
  await page.waitForFunction(() => window.rico.store.project.audio.some((a) => a.role === 'sfx'));
  await idle(500);
  check((await page.locator('.tl-item.audio.sfx').count()) === 1, 'tovush effekti alohida yo‘lakda');
  await select('clip', await clipId());
  await open('sound');
  await page.click('#extractAudio');
  await idle(800);
  p = await project();
  const voice = p.audio.find((a) => a.role === 'voice');
  check(!!voice && p.clips[0].volume === 0, 'ovoz videodan ajratildi');
  await select('audio', voice.id);
  await page.getByLabel('Shovqinni tozalash').check();
  await jobDone();
  await page.selectOption('#voiceEffect', 'robot');
  await idle(800);
  p = await project();
  check(p.audio.find((a) => a.id === voice.id).denoise === true && p.audio.find((a) => a.id === voice.id).voice === 'robot', 'shovqin tozalash va ovoz effekti', await toast());
  const delay = await rico(async () => {
    const { denoise } = await import('/src/audio/denoise.ts');
    const rate = 48000;
    const data = new Float32Array(rate * 2);
    let seed = 3;
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      const t = i / rate;
      // nutqqa o‘xshash: balandligi o‘zgarib turadigan garmonikalar, bo‘g‘in-bo‘g‘in
      phase += (130 + 40 * Math.sin(2 * Math.PI * 2.3 * t)) / rate;
      let v = 0;
      for (let k = 1; k <= 12; k++) v += Math.sin(2 * Math.PI * k * phase) / k;
      const syllable = t % 0.4 < 0.25 ? Math.sin((Math.PI * (t % 0.4)) / 0.25) : 0;
      data[i] = 0.2 * v * syllable + 0.02 * (seed / 2147483648 - 1);
    }
    const cleaned = (await denoise({ left: data, right: data })).left;
    let best = 0;
    let score = -Infinity;
    for (let lag = -960; lag <= 960; lag++) {
      let sum = 0;
      for (let i = 4800; i < data.length - 4800; i += 2) sum += data[i] * cleaned[i + lag];
      if (sum > score) [best, score] = [lag, sum];
    }
    const energy = (a, from, to) => Math.sqrt(a.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
    // bo‘g‘inlar orasidagi shovqin
    const gap = [Math.round(rate * 1.47), Math.round(rate * 1.57)];
    return { lag: best, noise: energy(cleaned, ...gap) / energy(data, ...gap), speech: energy(cleaned, rate, rate * 1.2) / energy(data, rate, rate * 1.2) };
  });
  check(Math.abs(delay.lag) <= 48, 'tozalangan ovoz kechikmaydi', `${delay.lag} namuna; shovqin ${delay.noise.toFixed(2)}x, nutq ${delay.speech.toFixed(2)}x`);
  await tab('right', 'audio');
  await open('record');
  await page.click('#recStart');
  await idle(2500);
  await page.click('#recStop');
  await page.waitForFunction(() => window.rico.store.project.audio.filter((a) => a.role === 'voice').length === 2);
  check(true, 'mikrofondan yozildi');
  await idle(800);
  let path = await exportMp4(`studio-ovoz-${channel}.mp4`);
  let info = await inspectMp4(path);
  check(info.video === 'avc' && info.audio === 'aac' && Math.abs(info.videoEnd - info.audioEnd) < 0.08,
    'musiqa + effekt + ajratilgan ovoz eksporti', `${info.videoEnd.toFixed(2)} / ${info.audioEnd.toFixed(2)} s`);

  section('5: matn va subtitr');
  await tab('left', 'titles');
  await seek(0.5);
  await page.click('#addTitle');
  await idle(500);
  await page.fill('#titleText', 'RICO SINOV');
  await page.locator('#titleText').dispatchEvent('change');
  await seek(2);
  const plain = await frame();
  await page.selectOption('#titleFont', 'russo');
  await idle(900);
  check(differs(await frame(), plain) > 0.002, 'shrift o‘zgardi');
  const fonted = await frame();
  await set('#title-arc', 0.7);
  check(differs(await frame(), fonted) > 0.002, 'yoy shaklidagi matn');
  await set('#title-outline', 2.5);
  await set('#title-shadow', 2);
  await page.selectOption('#titleIn', 'bounce');
  await idle(1200);
  await rico(() => window.rico.player.pause());
  await page.selectOption('#titleOut', 'fade');
  await idle(1200);
  await rico(() => window.rico.player.pause());
  p = await project();
  check(p.titles[0].animIn === 'bounce' && p.titles[0].animOut === 'fade', 'kirish va chiqish animatsiyasi');
  await rico(() => window.rico.store.update((q) => (q.cues = [{ id: 's1', anchor: null, words: [{ text: 'salom', start: 0.2, end: 1 }, { text: 'eee', start: 1.1, end: 2 }, { text: 'dunyo', start: 2.2, end: 3 }] }])));
  await tab('left', 'subtitles');
  await seek(2.5);
  const sub = await frame();
  await page.selectOption('#subtitleFont', 'caveat');
  await idle(900);
  check(differs(await frame(), sub) > 0.001, 'subtitr shrifti');
  await shot(page, `studio-matn-${channel}`);

  section('6: aqlli funksiyalar');
  await tab('left', 'auto');
  await open('fillers');
  await rico(() => window.rico.store.update((q) => {
    q.audio = [];
    q.clips[0].volume = 1;
  }));
  await tab('left', 'auto');
  await page.click('#findFillers');
  await jobDone();
  const found = await page.locator('details[data-section="fillers"] .pick-list .row').count();
  check(found >= 1, '«eee» topildi', `${found} ta joy`);
  const long = await total();
  await page.click('#cutFillers');
  await idle(800);
  check((await total()) < long - 0.5, '«eee» kesildi', `${long.toFixed(2)} → ${(await total()).toFixed(2)} s`);
  await press('Control+z');
  await rico(() => window.rico.store.update((q) => (q.cues = [])));
  await tab('right', 'audio');
  await open('ready');
  await page.click('[data-music="shiddat"]');
  await page.waitForFunction(() => window.rico.store.project.audio.some((a) => a.role === 'music'));
  await seek(length / 3);
  await press('s');
  await rico(() => window.rico.select(null));
  await tab('left', 'auto');
  await open('beatcut');
  await page.click('#beatCut');
  await jobDone();
  p = await project();
  const beat = p.markers ?? [];
  const first = p.clips[0].duration;
  check(beat.some((t) => Math.abs(t - first) < 0.04), 'klip chegarasi zarbaga tushdi', first.toFixed(2));
  await press('Control+z');
  await press('Control+z');
  await press('Control+z');
  await rico(() => window.rico.store.update((q) => {
    q.clips = [q.clips[0]];
    q.clips[0].duration = q.assets[0].duration;
    q.clips[0].in = 0;
    q.audio = [];
    delete q.markers;
  }));
  await tab('left', 'auto');
  if (length >= 19) {
    await open('shorts');
    await page.selectOption('#shortLength', '15');
    await page.click('#findShorts');
    await jobDone();
    const n = await page.locator('[data-short]').count();
    check(n >= 1, 'Reels bo‘laklari taklif qilindi', `${n} ta`);
    if (n) {
      await page.locator('[data-short="0"]').click();
      await idle(800);
      p = await project();
      check(p.aspect === '9:16' && (await total()) < length, 'tanlangan bo‘lak qoldirildi', `${(await total()).toFixed(1)} s`);
    }
  } else console.log('  (video qisqa: Reels taklifi sinalmadi)');

  await freshProject([source]);
  await select('clip', await clipId());
  await open('smart');
  await page.getByLabel('Videoni barqarorlashtirish').check();
  await jobDone();
  p = await project();
  check(!!p.clips[0].stab && p.clips[0].stab.dx.length > 10, 'barqarorlashtirish', `zoom ${p.clips[0].stab?.zoom?.toFixed(3)}`);

  await freshProject([fixture('yuruvchi.mp4')]);
  await page.selectOption('#aspectQuick', '9:16');
  await select('clip', await clipId());
  await open('smart');
  await page.click('#followFace');
  await jobDone();
  p = await project();
  const xs = (p.clips[0].keys ?? []).map((k) => k.x);
  check(xs.length > 3 && xs[0] > xs.at(-1) + 0.2, 'yuz kuzatildi: kadr yuz ortidan suriladi', `${xs[0]?.toFixed(2)} → ${xs.at(-1)?.toFixed(2)}`);
  await seek(2);
  await shot(page, `studio-kuzatish-${channel}`);
  await rico(() => window.rico.store.update((q) => {
    delete q.clips[0].keys;
    delete q.clips[0].transform;
    q.clips[0].fit = 'contain';
    q.aspect = '16:9';
  }));
  await seek(2);
  const original = await frame();
  await select('clip', await clipId());
  await open('smart');
  await page.selectOption('#cutbg', 'color');
  await set('#cutColor', '#d01030');
  await idle(2500);
  const corner = await rico(() => {
    const data = window.rico.player.snapshot();
    const canvas = document.querySelector('#preview');
    const at = (Math.floor(canvas.height * 0.1) * canvas.width + Math.floor(canvas.width * 0.04)) * 4;
    return [data[at], data[at + 1], data[at + 2]];
  });
  check(differs(await frame(), original) > 0.1 && corner[0] > 150 && corner[1] < 90, 'video foni almashtirildi', String(corner));
  await shot(page, `studio-fon-${channel}`);
  path = await exportMp4(`studio-fon-${channel}.mp4`);
  info = await inspectMp4(path);
  check(info.video === 'avc' && Math.abs(info.duration - 4) < 0.1, 'fon almashtirilgan video eksporti', `${info.duration.toFixed(2)} s`);

  section('7: shablon, muqova, kamera');
  await freshProject([source]);
  await tab('left', 'templates');
  await page.click('[data-template="reklama"]');
  await page.waitForFunction(() => window.rico.store.project.audio.some((a) => a.role === 'music'));
  await idle(1000);
  p = await project();
  check(p.aspect === '4:5' && p.titles.length === 3 && p.overlays.length === 1, 'reklama shabloni', `${p.titles.length} yozuv`);
  await seek(2);
  await shot(page, `studio-shablon-${channel}`);
  for (const id of ['dars', 'reels', 'stories']) {
    await tab('left', 'templates');
    await page.click(`[data-template="${id}"]`);
    await idle(1500);
  }
  p = await project();
  check(p.aspect === '9:16' && p.titles.length === 2, 'shablonlar almashinadi, yozuvlar ikkilanmaydi', `${p.titles.length} yozuv`);
  await tab('left', 'templates');
  await seek(1);
  const [cover] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.click('#makeCover')]);
  const coverPath = join(out, `studio-muqova-${channel}.png`);
  await cover.saveAs(coverPath);
  const png = readFileSync(coverPath);
  check(png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1920 && png.length > 20_000, 'muqova 1080×1920 PNG', `${(png.length / 1024).toFixed(0)} KB`);
  await jobDone();
  await tab('left', 'media');
  const assets = (await project()).assets.length;
  await page.click('#openCamera');
  await page.waitForFunction(() => !document.querySelector('#camRecord').disabled);
  await page.fill('#prompterText', 'Salom! Bu teleprompter sinovi. '.repeat(20));
  await page.click('#camRecord');
  await idle(5500);
  const scrolled = await rico(() => document.querySelector('.prompter').scrollTop);
  await page.click('#camStop');
  await page.waitForFunction((n) => window.rico.store.project.assets.length > n, assets, { timeout: 60_000 });
  p = await project();
  const taken = p.assets.at(-1);
  check(taken.kind === 'video' && taken.duration > 2 && taken.hasAudio && scrolled > 20, 'kameradan yozildi, teleprompter surildi', `${taken.name}, ${taken.duration.toFixed(1)} s`);

  section('Eksport: tezlik va ovoz mosligi');
  await freshProject([fixture('chaqnash.mp4')]);
  await select('clip', await clipId());
  await open('speed');
  await set('#speed', Math.log10(2));
  path = await exportMp4(`studio-2x-${channel}.mp4`, { fps: '60' });
  info = await inspectMp4(path);
  check(info.frames === 180 && Math.abs(info.duration - 3) < 0.08, '60 kadr/s, 2x', `${info.frames} kadr, ${info.duration.toFixed(2)} s`);
  let sync = await flashTimes(path);
  check(near(sync.flashes, [0.25, 0.75, 1.25, 1.75, 2.25, 2.75], 0.06) && near(sync.beeps, sync.flashes, 0.06),
    '2x: ovoz va tasvir mos', `tasvir ${list(sync.flashes)} · ovoz ${list(sync.beeps)}`);
  await rico(() => window.rico.store.update((q) => {
    q.clips[0].speed = { rate: 1, reverse: true };
    q.clips[0].duration = q.assets[0].duration;
  }));
  path = await exportMp4(`studio-teskari-${channel}.mp4`);
  sync = await flashTimes(path);
  // teskari: chaqnash oxiri boshiga aylanadi (har biri 0,1 s)
  check(near(sync.flashes, [0.4, 1.4, 2.4, 3.4, 4.4, 5.4], 0.08) && near(sync.beeps, sync.flashes, 0.08),
    'teskari: ovoz va tasvir mos', `tasvir ${list(sync.flashes)} · ovoz ${list(sync.beeps)}`);
  await rico(() => window.rico.store.update((q) => {
    delete q.clips[0].speed;
    q.clips[0].duration = q.assets[0].duration;
  }));
  await rico(async () => {
    const { setSpeed, SPEED_PRESETS } = await import('/src/core/speed.ts');
    window.rico.store.update((q) => setSpeed(q.clips[0], { rate: 1, curve: SPEED_PRESETS[2].points }));
  });
  path = await exportMp4(`studio-egri-${channel}.mp4`);
  sync = await flashTimes(path);
  check(sync.flashes.length === 6 && near(sync.beeps, sync.flashes, 0.08), 'egri chiziqli tezlik: ovoz va tasvir mos', `tasvir ${list(sync.flashes)} · ovoz ${list(sync.beeps)}`);

  section('Eksport: haqiqiy video, hammasi birga, 1080p');
  await freshProject([source]);
  await select('clip', await clipId());
  await seek(0);
  await press('k');
  await seek(2);
  await rico(() => window.rico.store.update((q) => {
    q.clips[0].keys.push({ ...q.clips[0].keys[0], at: 2, scale: 1.3 });
    q.clips[0].color.filter = 'kino';
    q.clips[0].color.sharpness = 0.3;
    q.effects = [{ id: 'e1', type: 'glitch', start: 1, duration: 1, strength: 0.6 }];
    q.titles = [{ id: 't1', text: 'Rico AI', style: 'text', color: '#ffffff', background: '#000000', x: 0.5, y: 0.2, size: 1, start: 0, duration: 3, font: 'montserrat', animIn: 'pop' }];
  }));
  const full = await total();
  path = await exportMp4(`studio-toliq-${channel}.mp4`, { quality: '1080' });
  info = await inspectMp4(path);
  check(info.video === 'avc' && info.audio === 'aac' && Math.min(info.width, info.height) === 1080 && Math.abs(info.videoEnd - full) < 0.05
    && Math.abs(info.audioEnd - info.videoEnd) < 0.08, '1080p H.264 + AAC', `${info.width}×${info.height}, ${info.videoEnd.toFixed(2)} / ${info.audioEnd.toFixed(2)} s`);
  await shot(page, `studio-yakuniy-${channel}`);
  const bad = errors.filter((e) => !NOISE.test(e));
  check(!bad.length, 'konsolda xato va ogohlantirish yo‘q', bad.slice(0, 6).join(' | '));
} catch (e) {
  check(false, 'sinov to‘xtadi', e.stack?.split('\n').slice(0, 4).join(' | ') ?? String(e));
  await shot(page, `studio-xato-${channel}`).catch(() => {});
  console.log(errors.filter((x) => !NOISE.test(x)).slice(0, 10));
} finally {
  await close();
}
console.log(failures ? `\n${failures} ta XATO` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
