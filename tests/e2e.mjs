/**
 * Haqiqiy Chrome/Edge’da to‘liq sinov:
 *   npm run e2e                 # montaj, eksport, rang, avtomatik montaj
 *   npm run e2e -- ai           # + AI modellari (birinchi marta ~300 MB yuklaydi)
 *   CHANNEL=msedge npm run e2e  # Edge’da
 * Skrinshotlar va eksport qilingan fayllar tests/out/ ichida.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';
import { check, failures, fixture, makeFixtures, out, shot, start } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
rmSync(join(out, `e2e-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'e2e' });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const idle = (ms = 500) => page.waitForTimeout(ms);
const seek = async (t) => {
  await rico((v) => window.rico.player.seek(v), t);
  await idle(600);
};
/** ko‘rish oynasidagi nuqta rangi (0…1 koordinatada) */
const pixel = (x = 0.5, y = 0.5) => rico(([px, py]) => {
  const data = window.rico.player.snapshot();
  const canvas = document.querySelector('#preview');
  const at = (Math.floor(py * canvas.height) * canvas.width + Math.floor(px * canvas.width)) * 4;
  return [data[at], data[at + 1], data[at + 2]];
}, [x, y]);
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};
const dragBy = async (locator, dx, edge = 'center') => {
  const box = await locator.boundingBox();
  const x = edge === 'end' ? box.x + box.width - 3 : edge === 'start' ? box.x + 3 : box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
  await idle(200);
};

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

async function exportMp4(name, quality) {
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

/** bo‘sh loyiha ochib, fayllarni qo‘shadi */
async function freshProject(files) {
  await page.click('#right [data-tab="project"]');
  await page.click('#newProject');
  await page.waitForFunction(() => !window.rico.store.project.assets.length);
  await page.click('#left [data-tab="media"]');
  if (files.length) {
    await choose('#addMedia', files.map(fixture));
    await page.waitForFunction((n) => window.rico.store.project.assets.length === n, files.length);
  }
  await idle(600);
}

/** kutilgan so‘zlarning qanchasi tanilganini hisoblaydi (tinish va tutuq belgilarisiz) */
function recall(expected, got) {
  const words = (s) => s.toLowerCase().replace(/[ʻʼ‘’']/g, '').split(/[^\p{L}]+/u).filter(Boolean);
  const pool = words(got);
  const all = words(expected);
  return all.filter((w) => pool.includes(w) && pool.splice(pool.indexOf(w), 1)).length / all.length;
}

async function aiSections() {
  const script = 'Bugun sizga yangi mahsulotimizni ko‘rsatamiz.\n\nNarxi atigi 25 000 so‘m. Chegirma uch kun davom etadi.';
  const cueText = () => rico(() => window.rico.store.project.cues.map((c) => c.words.map((w) => w.text).join(' ')).join(' '));

  section('Matndan video (AI ovoz)');
  await freshProject(['rasm1.png']);
  await page.click('#left [data-tab="script"]');
  await page.fill('#script', script);
  await page.click('#createVideo');
  await page.waitForFunction(() => window.rico.store.project.audio.length === 2, null, { timeout: 600_000 });
  await idle(800);
  const p = await project();
  check(p.clips.length === 2 && p.audio.every((a) => a.role === 'voice' && a.duration > 1.5), 'har sahnaga klip va AI ovoz',
    p.audio.map((a) => `${a.duration.toFixed(1)} s`).join(', '));
  check(await cueText() === script.replace(/\s+/g, ' '), 'subtitr ssenariy matnidan');
  await shot(page, '07-matndan-video');

  section('Subtitr (AI yozuv)');
  await page.click('#left [data-tab="subtitles"]');
  const oldIds = p.cues.map((c) => c.id).join();
  await page.click('#transcribe');
  await page.waitForFunction((ids) => window.rico.store.project.cues.map((c) => c.id).join() !== ids, oldIds, { timeout: 600_000 });
  const heard = await cueText();
  const score = recall('Bugun sizga yangi mahsulotimizni ko‘rsatamiz. Narxi atigi yigirma besh ming so‘m. Chegirma uch kun davom etadi.', heard);
  check(score > 0.7, 'AI ovoz qayta matnga aylantirilganda mos chiqadi', `${Math.round(score * 100)}% — ${heard}`);

  const first = page.locator('.cue-row textarea').first();
  await first.fill('Tahrirlangan matn');
  await first.press('Enter');
  await idle(300);
  check((await project()).cues[0].words.map((w) => w.text).join(' ') === 'Tahrirlangan matn', 'subtitr tahrirlanadi');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#srtExport')]);
  await saved.saveAs(join(out, 'subtitr.srt'));
  check(/^1\r?\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\r?\nTahrirlangan matn/.test(readFileSync(join(out, 'subtitr.srt'), 'utf8')), 'SRT eksport');
  await seek(1);
  const shots = new Set();
  for (const preset of ['klassik', 'soz', 'quti', 'karaoke', 'katta', 'neon']) {
    await page.click(`[data-preset="${preset}"]`);
    await idle(300);
    shots.add((await page.locator('#preview').screenshot()).toString('base64'));
  }
  check(shots.size === 6, '6 ta subtitr uslubi har xil ko‘rinadi', String(shots.size));
  writeFileSync(fixture('kirim.srt'), '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Salom</i>, dunyo!\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nIkkinchi qator\r\n');
  await choose('#srtImport', [fixture('kirim.srt')]);
  await page.waitForFunction(() => window.rico.store.project.cues.length === 2);
  check(await cueText() === 'Salom, dunyo! Ikkinchi qator', 'SRT import');

  await page.click('[data-preset="soz"]');
  const info = await inspectMp4(await exportMp4('eksport-ai.mp4', '720'));
  check(info.video === 'avc' && info.audio === 'aac' && info.width === 1280 && info.height === 720, 'AI video eksport qilindi',
    `${info.width}×${info.height}, ${info.duration.toFixed(1)} s`);
}

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await makeFixtures(page);

  section('Ishga tushish');
  check(await rico(() => crossOriginIsolated), 'COOP/COEP: sahifa ajratilgan (ko‘p oqimli WASM mumkin)');
  check((await rico(() => [document.body.scrollWidth <= innerWidth, document.body.scrollHeight <= innerHeight])).every(Boolean),
    '1366×657 oynaga sig‘adi (sahifa aylanmaydi)');
  await shot(page, '01-bosh');

  section('Montaj');
  await choose('#addMedia', ['gorizontal.mp4', 'rasm1.png', 'tik.mp4', 'musiqa.wav'].map(fixture));
  await page.waitForFunction(() => window.rico.store.project.clips.length === 3 && window.rico.store.project.audio.length === 1);
  await idle(1000);
  let p = await project();
  check(p.aspect === '16:9', 'birinchi video kadr nisbatini belgiladi', p.aspect);
  check(p.clips[1].motion === 'zoomIn' && p.clips[1].duration === 4, 'rasm: 4 s va sekin yaqinlashish');
  check(p.audio[0].role === 'music' && p.audio[0].loop, 'musiqa alohida yo‘lakda, takrorlanadi');

  await seek(2);
  const blue = await pixel(0.9, 0.9);
  check(blue[2] > blue[0] + 40, 'ko‘rish: 1-video kadri chizildi', String(blue));
  await page.keyboard.press('s');
  p = await project();
  check(p.clips.length === 4 && Math.abs(p.clips[0].duration - 2) < 0.05 && Math.abs(p.clips[1].in - 2) < 0.05,
    'S: klip kursorda ikkiga bo‘lindi', p.clips.map((c) => c.duration.toFixed(2)).join(' + '));
  await page.keyboard.press('Control+z');
  check((await project()).clips.length === 3, 'Ctrl+Z bekor qiladi');
  await page.keyboard.press('Control+y');
  check((await project()).clips.length === 4, 'Ctrl+Y qaytaradi');

  const clip = (i) => page.locator('.tl-item.clip').nth(i);
  const scale = await rico(() => document.querySelector('.tl-item.clip').getBoundingClientRect().width) / 2;
  await clip(1).click();
  await dragBy(clip(1), -scale, 'end');
  p = await project();
  check(Math.abs(p.clips[1].duration - 5) < 0.25, 'chetidan sudrab qisqartirish', `${p.clips[1].duration.toFixed(2)} s`);

  const imageId = p.clips[2].id;
  await dragBy(clip(2), -scale * 8.6);
  p = await project();
  check(p.clips[0].id === imageId, 'sudrab tartibini almashtirish');
  await page.keyboard.press('Control+z');
  check((await project()).clips[2].id === imageId, 'tartib bekor qilindi');

  await clip(2).click();
  await page.selectOption('#transition', 'fade');
  p = await project();
  check(p.clips[2].transition.type === 'fade', 'o‘tish tanlandi');
  const total = p.clips.reduce((s, c) => s + c.duration, 0) - 0.5;
  check(Math.abs((await rico(() => window.rico.player.duration)) - total) < 0.01, 'o‘tish kliplarni 0,5 s ustma-ust qo‘yadi');
  const junction = p.clips[0].duration + p.clips[1].duration - 0.25;
  await seek(junction);
  const mixed = await pixel(0.9, 0.9);
  await seek(junction + 0.6);
  const after = await pixel(0.9, 0.9);
  check(Math.abs(mixed[0] - after[0]) > 20, 'o‘tish o‘rtasida ikki kadr aralashgan', `${mixed} → ${after}`);

  await rico(() => window.rico.player.seek(0));
  await page.click('#play');
  await idle(2200);
  const played = await rico(() => ({ t: window.rico.player.time, playing: window.rico.player.playing }));
  await page.click('#play');
  check(played.playing && played.t > 1.3 && played.t < 2.6, 'ijro: vaqt ovoz soati bilan yuradi', `${played.t.toFixed(2)} s`);
  await shot(page, '02-montaj');

  await page.click('#right [data-tab="project"]');
  await choose('.panel-body[data-panel="project"] button:has-text("Logo rasmini yuklash")', [fixture('logo.png')]);
  await page.waitForFunction(() => window.rico.store.project.logo);
  await seek(2);
  const logo = await pixel(0.9, 0.08);
  check(logo[0] > 180 && logo[1] > 100 && logo[2] < 120, 'logo o‘ng yuqorida chizildi', String(logo));
  await page.selectOption('#aspect', '9:16');
  await seek(2);
  const size = await rico(() => [document.querySelector('#preview').width, document.querySelector('#preview').height]);
  check(size[0] === 540 && size[1] === 960, '9:16 kadr', size.join('×'));
  await shot(page, '03-tik');
  await page.selectOption('#aspect', '1:1');
  check(await rico(() => document.querySelector('#preview').width === document.querySelector('#preview').height), '1:1 kadr');
  await page.selectOption('#aspect', '16:9');

  section('Saqlash');
  await idle(900);
  const before = await project();
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  p = await project();
  check(JSON.stringify(p) === JSON.stringify(before), 'qayta ochilganda loyiha IndexedDB’dan tiklandi');
  await seek(2);
  const restored = await pixel(0.9, 0.9);
  check(restored[2] > restored[0] + 40, 'tiklangan fayllar chiziladi', String(restored));

  section('Eksport');
  await page.click('#export');
  await page.click('#startExport');
  await page.waitForFunction(() => /kadr \(([3-9]|\d\d)%\)/.test(document.querySelector('dialog .progress p')?.textContent ?? ''), null, { timeout: 120_000 });
  await shot(page, '04-eksport-jarayoni');
  await page.click('#cancelExport');
  await page.waitForSelector('dialog .progress p:has-text("bekor qilindi")', { timeout: 30_000 });
  check(true, 'eksportni bekor qilish ishlaydi');
  await page.click('#closeExport');

  const expected = await rico(() => window.rico.player.duration);
  let started = Date.now();
  const path720 = await exportMp4('eksport-720.mp4', '720');
  let info = await inspectMp4(path720);
  check(info.video === 'avc' && info.audio === 'aac', '720p: H.264 + AAC', `${info.video} + ${info.audio}`);
  check(info.width === 1280 && info.height === 720, '720p o‘lchami', `${info.width}×${info.height}`);
  check(Math.abs(info.duration - expected) < 0.1 && Math.abs(info.frames - expected * 30) <= 1,
    'davomiylik va kadrlar soni', `${info.duration.toFixed(2)} s, ${info.frames} kadr, ${((Date.now() - started) / 1000).toFixed(0)} s da`);

  started = Date.now();
  info = await inspectMp4(await exportMp4('eksport-1080.mp4', '1080'));
  check(info.width === 1920 && info.height === 1080 && info.video === 'avc' && info.audio === 'aac',
    '1080p: H.264 + AAC', `${info.width}×${info.height}, ${((Date.now() - started) / 1000).toFixed(0)} s da`);

  // eksport qilingan faylni qayta ochib, kadrlarini tekshiramiz
  await choose('#addMedia', [path720]);
  await page.waitForFunction(() => window.rico.store.project.assets.at(-1).name === 'eksport-720.mp4');
  const frames = await rico(async (times) => {
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const asset = window.rico.store.project.assets.at(-1);
    await window.rico.media.pcm(asset.id);
    const input = new Input({ source: new BlobSource(window.rico.media.get(asset.id).blob), formats: ALL_FORMATS });
    const sink = new CanvasSink(await input.getPrimaryVideoTrack());
    const colors = [];
    for (const t of times) {
      const { canvas } = await sink.getCanvas(t);
      colors.push([...canvas.getContext('2d').getImageData(canvas.width * 0.9, canvas.height * 0.9, 1, 1).data.slice(0, 3)]);
    }
    const pcm = window.rico.media.get(asset.id).decoded;
    const rms = (a, b) => {
      let e = 0;
      for (let i = a * 48000; i < b * 48000; i++) e += pcm.left[i | 0] ** 2;
      return Math.sqrt(e / ((b - a) * 48000));
    };
    return { colors, speech: rms(0.5, 1.8), pause: rms(2.4, 3.3) };
  }, [1, 6.5, 8.5]);
  check(frames.colors[0][2] > frames.colors[0][0] + 40, 'faylda 1-video kadri', String(frames.colors[0]));
  check(Math.abs(frames.colors[0][0] - frames.colors[2][0]) > 20, 'faylda keyingi klip kadri', String(frames.colors[2]));
  check(frames.speech > 0.05 && frames.pause > 0.005 && frames.pause < frames.speech / 2,
    'ovoz: nutq baland, pauzada faqat musiqa', `nutq ${frames.speech.toFixed(3)}, pauza ${frames.pause.toFixed(3)}`);
  await page.keyboard.press('Control+z');

  section('Rang');
  await rico(() => window.rico.select(null));
  await seek(1);
  await page.click('#right [data-tab="color"]');
  const raw = await pixel(0.9, 0.9);
  const firstColor = () => rico(() => window.rico.store.project.clips[0].color);
  await page.locator('#right input[aria-label="Yorug‘lik"]').fill('0.6');
  await idle(400);
  const bright = await pixel(0.9, 0.9);
  check(bright[0] > raw[0] + 20 && bright[2] > raw[2] + 20, 'yorug‘lik slayderi kadrni yoritadi', `${raw} → ${bright}`);
  await page.click('#colorReset');
  await page.click('[data-filter="oqqora"]');
  await idle(400);
  const gray = await pixel(0.9, 0.9);
  check(Math.max(...gray) - Math.min(...gray) < 6, '«Oq-qora» filtri', String(gray));
  await page.click('#colorReset');
  await choose('#loadLut', [fixture('issiq.cube')]);
  await page.waitForFunction(() => window.rico.store.project.clips[0].color.lut);
  await idle(600);
  const warm = await pixel(0.9, 0.9);
  check(Math.abs(warm[0] - Math.min(255, raw[0] * 1.25)) < 8 && Math.abs(warm[2] - raw[2] * 0.6) < 8,
    '.cube LUT aniq qo‘llandi', `${raw} → ${warm}`);
  await page.click('#colorReset');
  await page.click('#autoColor');
  await page.waitForFunction(() => Object.values(window.rico.store.project.clips[0].color).some((v) => typeof v === 'number' && v !== 0 && v !== 1));
  const auto = await firstColor();
  check(auto.temperature > 0, '«Avto rang» ko‘k kadrni iliqlashtiradi', JSON.stringify([auto.brightness, auto.contrast, auto.saturation, auto.temperature, auto.tint]));
  await page.click('#colorAll');
  p = await project();
  check(p.clips.every((c) => c.color.temperature === auto.temperature), 'rang hamma klipga qo‘llandi');
  await shot(page, '05-rang');
  await page.click('#colorReset');

  section('Avtomatik montaj');
  await freshProject(['gorizontal.mp4', 'musiqa.wav']);
  await page.click('#left [data-tab="auto"]');
  await page.click('#cutSilence');
  await page.waitForFunction(() => window.rico.store.project.clips.length > 1);
  await idle(600);
  p = await project();
  const kept = p.clips.reduce((s, c) => s + c.duration, 0);
  check(p.clips.length === 3 && Math.abs(kept - 5.32) < 0.25, 'jimliklar kesildi: 3 ta nutqli bo‘lak qoldi',
    p.clips.map((c) => `${c.in.toFixed(2)}–${(c.in + c.duration).toFixed(2)}`).join(', '));
  await shot(page, '06-avto');
  await page.keyboard.press('Control+z');
  check((await project()).clips.length === 1, 'bitta «Bekor qilish» hammasini qaytaradi');
  const duckAt = (times) => rico(async (list) => {
    const { buildMix, prepareAudio } = await import('/src/audio/plan.ts');
    await prepareAudio(window.rico.store.project, window.rico.media);
    const mix = buildMix(window.rico.store.project, window.rico.media);
    return list.map((t) => (mix.duck ? mix.duck[Math.round(t * 100)] : 1));
  }, times);
  const [talking, silent] = await duckAt([1, 3.1]);
  check(talking < 0.3 && silent > 0.85, 'nutqda musiqa pasayadi, pauzada qaytadi', `${talking.toFixed(2)} / ${silent.toFixed(2)}`);
  await page.getByText('Nutq paytida musiqani pasaytirish').click();
  check((await duckAt([1]))[0] === 1, 'pasaytirishni o‘chirsa bo‘ladi');
  await page.getByText('Nutq paytida musiqani pasaytirish').click();

  if (process.argv.includes('ai')) await aiSections();
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'xato').catch(() => {});
} finally {
  section('Konsol');
  const real = errors.filter((e) => !/GPU stall|Automatic fallback to software WebGL|willReadFrequently/.test(e));
  check(!real.length, 'brauzer konsolida xato va ogohlantirish yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
