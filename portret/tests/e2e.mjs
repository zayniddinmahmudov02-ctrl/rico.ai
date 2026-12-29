/**
 * Haqiqiy Chrome’da to‘liq sinov (tizimdagi Chrome yoki Edge ishlatiladi):
 *   npm run e2e
 * Skrinshotlar va eksport qilingan fayllar tests/out/ ichiga yoziladi.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'out');
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (ok, name, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : 'XATO '} ${name}${detail ? ` — ${detail}` : ''}`);
};

const server = await createServer({ root, server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const BASE = 'http://localhost:5199/';
const args = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ channel: 'chrome', args }).catch(() => chromium.launch({ channel: 'msedge', args }));
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const external = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('request', (r) => {
  const url = r.url();
  if (!url.startsWith(BASE) && !/^(data|blob):/.test(url)) external.push(url);
});

const rico = (fn, arg) => page.evaluate(fn, arg);
const state = () => rico(() => structuredClone({ ...window.rico.store.state, image: null, audio: null }));
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = async (name) => {
  await settle();
  await page.screenshot({ path: join(out, `${name}.png`) });
};
/** rasm pikselidan ekran koordinatasiga */
const screenOf = (p) => rico((q) => {
  const stage = window.rico.stage;
  const r = document.getElementById('overlay').getBoundingClientRect();
  return { x: r.left + stage['view'].x + q.x * stage['view'].scale, y: r.top + stage['view'].y + q.y * stage['view'].scale };
}, p);
const pointId = (name) => rico(async (n) => (await import('/src/face/template.ts')).IDX[n], name);
const drag = async (from, dx, dy, modifiers) => {
  if (modifiers) await page.keyboard.down(modifiers);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
  if (modifiers) await page.keyboard.up(modifiers);
  await settle();
};
const download = async (click, name) => {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  const path = join(out, name);
  await file.saveAs(path);
  return path;
};

try {
  console.log('\n— Ishga tushish va namuna');
  await page.goto(BASE);
  await page.waitForFunction(() => window.rico);
  await shot('01-bosh');
  await page.click('header [data-cmd="sample"]');
  await page.waitForFunction(() => window.rico.store.state.keyframes.length === 4);
  await settle();
  let s = await state();
  check(s.phones.length > 80 && s.words.length === 15, 'namuna: matn vaqtga taqsimlandi', `${s.words.length} so‘z, ${s.phones.length} tovush`);
  await rico(() => window.rico.seek(1.0));
  await shot('02-korinish');

  console.log('\n— Nuqtalar va to‘r');
  await page.click('#steps [data-step="points"]');
  await shot('03-nuqtalar');
  await page.check('#showMesh');
  await shot('04-tor');
  await page.uncheck('#showMesh');

  const corner = await pointId('mouth.cornerL');
  const before = (await state()).points[corner];
  await drag(await screenOf(before), -12, 6);
  let after = (await state()).points[corner];
  check(Math.hypot(after.x - before.x, after.y - before.y) > 5, 'nuqtani sichqoncha bilan surish');
  await page.click('[data-cmd="undo"]');
  after = (await state()).points[corner];
  check(Math.hypot(after.x - before.x, after.y - before.y) < 0.01, 'bekor qilish nuqtani qaytaradi');
  await page.click('[data-cmd="redo"]');
  after = (await state()).points[corner];
  check(Math.hypot(after.x - before.x, after.y - before.y) > 5, 'qaytarish ishlaydi');
  await page.keyboard.press('Control+z');

  const brow = await pointId('browL.2');
  const browBefore = (await state()).points;
  await drag(await screenOf(browBefore[brow]), 0, -15, 'Shift');
  const browAfter = (await state()).points;
  const moved = browAfter.filter((p, i) => Math.hypot(p.x - browBefore[i].x, p.y - browBefore[i].y) > 1).length;
  check(moved === 5, 'Shift bilan butun guruh suriladi', `${moved} nuqta`);
  await page.keyboard.press('Control+z');

  const stageBox = await page.locator('#overlay').boundingBox();
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height * 0.55);
  await page.mouse.wheel(0, -700);
  await settle();
  const zoom = await rico(() => window.rico.stage['view'].scale);
  check(zoom > 1.2, 'g‘ildirak bilan kattalashtirish', `x${zoom.toFixed(2)}`);
  await shot('05-kattalashtirilgan');
  await page.click('[data-cmd="zoomFit"]');

  console.log('\n— Mimika');
  await page.click('#steps [data-step="animate"]');
  await page.click('#panels [data-panel="face"]');
  for (const preset of ['oddiy', 'tabassum', 'xursand', 'hayron', 'jiddiy']) {
    await rico(() => window.rico.seek(0.5));
    await page.click(`#presets [data-preset="${preset}"]`);
    await rico(() => window.rico.seek(0.5));
    await settle();
    await page.locator('#gl').screenshot({ path: join(out, `06-holat-${preset}.png`) });
  }
  await page.click('[data-cmd="undo"]');
  s = await state();
  check(s.keyframes[0].preset === 'hayron', 'holatni bekor qilish');
  await page.locator('#sliders [data-param="browL"]').fill('0.8');
  s = await state();
  check(s.keyframes[0].values.browL === 0.8, 'slayder joriy holatni o‘zgartiradi');
  await rico(() => window.rico.seek(2.0));
  const keysBefore = (await state()).keyframes.length;
  await page.click('[data-cmd="addKey"]');
  s = await state();
  check(s.keyframes.length === keysBefore + 1, 'vaqt chizig‘iga holat qo‘shish');
  await shot('07-mimika');

  console.log('\n— Vaqt chizig‘i');
  await page.click('[data-cmd="tlIn"]');
  await page.click('[data-cmd="tlIn"]');
  await rico(() => window.rico.seek(0));
  await rico(() => { window.rico.timeline.scroll = 0; window.rico.redraw(); });
  await settle();
  const tl = await page.locator('#timeline').boundingBox();
  const pps = await rico(() => window.rico.timeline.pxPerSec);
  const xOf = (t) => tl.x + t * pps;
  const PHONE_Y = tl.y + 108;
  s = await state();
  const i = s.phones.findIndex((p, k) => k > 2 && p.end - p.start > 0.07 && Math.abs(s.phones[k + 1].start - p.end) < 1e-3);
  const p0 = s.phones[i];
  await drag({ x: xOf(p0.end), y: PHONE_Y }, 0.03 * pps, 0);
  s = await state();
  check(Math.abs(s.phones[i].end - p0.end - 0.03) < 0.006, 'tovush chegarasini surish', `${p0.end.toFixed(3)} → ${s.phones[i].end.toFixed(3)} s`);
  check(Math.abs(s.phones[i + 1].start - s.phones[i].end) < 1e-6, 'qo‘shni tovush bilan chegara umumiy qoladi');
  const count = s.phones.length;
  await page.mouse.click(xOf((s.phones[i].start + s.phones[i].end) / 2), PHONE_Y);
  await settle();
  await shot('08-vaqt-chizigi');
  await page.selectOption('#inspector [data-f="viseme"]', 'MBP');
  s = await state();
  check(s.phones[i].viseme === 'MBP', 'tovush shaklini almashtirish');
  await page.click('#inspector [data-a="delete"]');
  s = await state();
  check(s.phones.length === count - 1, 'tovushni o‘chirish');
  await page.mouse.dblclick(xOf((p0.start + p0.end) / 2), PHONE_Y);
  await settle();
  s = await state();
  check(s.phones.length === count, 'ikki marta bosib tovush qo‘shish');
  const word0 = s.words[0].emphasis;
  await page.mouse.click(xOf(s.phones[0].start + 0.08), tl.y + 138);
  s = await state();
  check(s.words[0].emphasis !== word0, 'so‘z urg‘usini yoqish/o‘chirish');

  console.log('\n— Ijro');
  await rico(() => window.rico.seek(0));
  await page.click('#play');
  await page.waitForTimeout(1500);
  const head = await rico(() => window.rico.playhead);
  await page.click('#play');
  check(head > 0.9 && head < 2.2, 'ovoz bilan ijro', `1.5 s da ${head.toFixed(2)} s`);

  console.log('\n— Interfeys: qadamlar, vaqt chizig‘i, yordam');
  const labelsOf = await page.$$eval('#steps [data-step]', (b) => b.map((x) => x.querySelector('span').textContent));
  check(labelsOf.join(' → ') === 'Rasm → Ovoz → Nuqtalar → Jonlantirish → Eksport', 'qadamlar qatori', labelsOf.join(' → '));
  const leftIn = {};
  for (const step of ['image', 'voice', 'points', 'animate', 'export']) {
    await page.click(`#steps [data-step="${step}"]`);
    await settle();
    leftIn[step] = await page.isVisible('.left');
  }
  check(Object.entries(leftIn).every(([k, v]) => v === (k === 'points')), 'chap panel faqat "Nuqtalar" qadamida', JSON.stringify(leftIn));
  check(await rico(() => window.rico.stage.mode === 'preview'), 'boshqa qadamlarda 9:16 ko‘rinish');
  await page.click('#steps [data-step="animate"]');
  await rico(() => window.rico.seek(3));
  await page.click('[data-cmd="toStart"]');
  check((await rico(() => window.rico.playhead)) === 0, 'boshiga qaytish tugmasi');
  await page.click('#legendBtn');
  const chips = await page.locator('#legend .chip').count();
  check(await page.isVisible('#legend') && chips >= 18, 'tovush ranglari izohi', `${chips} ta rang`);
  await shot('09a-ranglar');
  // sichqoncha bilan bosilgan tugmadan keyin ham Probel ijroni boshqaradi
  await page.click('#legendBtn');
  check(await page.isHidden('#legend'), 'izoh qayta bosilganda yopiladi');
  await page.keyboard.press('Space');
  check(await rico(() => window.rico.playing), 'Probel — ijro (tugma bosilgandan keyin ham)');
  await page.keyboard.press('Space');
  check(!(await rico(() => window.rico.playing)), 'Probel — pauza');
  await page.click('#slowBtn');
  await rico(() => window.rico.seek(0));
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
  const slowHead = await rico(() => window.rico.playhead);
  await page.keyboard.press('Space');
  check(slowHead > 0.4 && slowHead < 0.8 && await page.getAttribute('#slowBtn', 'aria-pressed') === 'true', '0.5× tezlik', `1.2 s da ${slowHead.toFixed(2)} s`);
  await page.click('#slowBtn');
  await page.click('#loopBtn');
  await rico(() => window.rico.seek(window.rico.duration - 0.25));
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const loopHead = await rico(() => ({ t: window.rico.playhead, playing: window.rico.playing }));
  await page.keyboard.press('Space');
  await page.click('#loopBtn');
  check(loopHead.playing && loopHead.t < 1, 'takrorlash: oxiridan boshiga o‘tadi', `${loopHead.t.toFixed(2)} s`);
  await rico(() => { window.rico.timeline.pxPerSec = 40; window.rico.timeline.scroll = 0; window.rico.redraw(); });
  await settle();
  const tlBox = await page.locator('#timeline').boundingBox();
  const first = (await state()).phones.filter((p) => p.word === 0);
  await page.mouse.move(tlBox.x + ((first[0].start + first.at(-1).end) / 2) * 40, tlBox.y + 138);
  const tip = await page.locator('.tl-tip').textContent();
  check(await page.isVisible('.tl-tip') && tip.includes('Assalomu'), 'sig‘magan so‘zda tooltip', tip);
  await shot('09b-tooltip');
  await page.mouse.move(tlBox.x + 5, tlBox.y - 60);
  check(await page.isHidden('.tl-tip'), 'tooltip yo‘qoladi');
  await page.click('[data-cmd="tlFit"]');
  const ui = await rico(() => {
    const rgb = (c) => c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const hint = document.querySelector('.panel:not([hidden]) .hint') ?? document.querySelector('.hint');
    const a = lum(rgb(getComputedStyle(hint).color));
    const b = lum(rgb(getComputedStyle(document.querySelector('aside.right')).backgroundColor));
    const unclear = [...document.querySelectorAll('button')]
      .filter((x) => x.textContent.trim().length <= 3 && !x.title && !x.getAttribute('aria-label'))
      .map((x) => x.textContent.trim() || x.outerHTML.slice(0, 40));
    const logo = document.querySelector('header .logo img');
    return {
      contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), unclear,
      logo: logo.naturalWidth > 0 && logo.src.endsWith('.svg'),
      favicon: [...document.querySelectorAll('link[rel="icon"]')].map((l) => l.getAttribute('href')),
    };
  });
  check(ui.contrast >= 7, 'yordam matni kontrasti (WCAG AAA ≥ 7)', `${ui.contrast.toFixed(1)}:1`);
  check(!ui.unclear.length, 'belgili tugmalarda tooltip bor', ui.unclear.join(', '));
  const svg = await (await page.request.get(`${BASE}app-icon.svg`)).text();
  check(ui.logo && ui.favicon.includes('/app-icon.svg') && svg.includes('<svg'), 'SVG to‘tiqush logotipi va favicon', ui.favicon.join(', '));

  console.log('\n— Saqlash va ochish');
  await page.click('#steps [data-step="points"]');
  await page.click('[data-cmd="rotR"]');
  const saved = await state();
  const jsonPath = await download(() => page.click('header [data-cmd="save"]'), 'loyiha.json');
  const json = readFileSync(jsonPath, 'utf8');
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await page.setInputFiles('#fileProject', jsonPath);
  await page.waitForFunction(() => window.rico.store.state.phones.length > 0 && window.rico.audioBuffer);
  await settle();
  const loaded = await state();
  const same = loaded.phones.length === saved.phones.length
    && loaded.keyframes.length === saved.keyframes.length
    && loaded.points.every((p, k) => Math.hypot(p.x - saved.points[k].x, p.y - saved.points[k].y) < 0.02)
    && loaded.text === saved.text;
  check(same, 'JSON saqlash → ochish bir xil holat beradi', `${(json.length / 1e6).toFixed(2)} MB`);
  writeFileSync(join(out, 'yomon.json'), JSON.stringify({ app: 'rico-ai', version: 1, image: { dataUrl: 'https://example.com/x.png' } }));
  await page.setInputFiles('#fileProject', join(out, 'yomon.json'));
  await settle();
  check(await page.locator('#toast.error').count() === 1, 'tashqi havolali loyiha rad etiladi');
  // yuqoridagi rad etish konsolga kutilgan xato yozadi
  errors.splice(0, errors.length, ...errors.filter((m) => !m.includes('yaroqsiz')));

  console.log('\n— Eksport');
  await page.click('#steps [data-step="export"]');
  check(await page.isDisabled('#exportBtn'), 'ruxsat belgisisiz eksport yopiq');
  await page.check('#consent');
  check(!(await page.isDisabled('#exportBtn')), 'belgi qo‘yilgach eksport ochiladi');
  const t0 = Date.now();
  await page.click('#exportBtn');
  await page.waitForSelector('#result:not([hidden])', { timeout: 240000 });
  const took = (Date.now() - t0) / 1000;
  await shot('09-eksport');
  const view = await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    return { video: box('#result video'), stage: box('#stage'), link: box('#result a'), h: innerHeight };
  });
  check(view.video.height > view.stage.height * 0.75 && view.link.bottom <= view.h && view.link.top > 0,
    'tayyor video markazda katta, yuklab olish tugmasi aylantirmasdan ko‘rinadi', `video ${Math.round(view.video.height)} px, tugma ${Math.round(view.link.bottom)} / ${view.h} px`);
  const mp4Path = await download(() => page.click('#result a'), 'natija.mp4');
  const mp4 = readFileSync(mp4Path);

  const input = new Input({ source: new BufferSource(mp4), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  const duration = await rico(() => window.rico.duration);
  const times = [];
  for await (const packet of new EncodedPacketSink(video).packets()) times.push(packet.timestamp);
  times.sort((a, b) => a - b);
  const vCodec = await video.getCodecParameterString();
  const aCodec = await audio.getCodecParameterString();
  check(vCodec.startsWith('avc1') && aCodec === 'mp4a.40.2', 'kodeklar H.264 + AAC', `${vCodec}, ${aCodec}`);
  check(video.displayWidth === 1080 && video.displayHeight === 1920, '1080×1920');
  check(times.length === Math.ceil(duration * 30 - 1e-6), 'kadrlar soni', `${times.length} kadr, ovoz ${duration.toFixed(2)} s`);
  check(times.every((t, k) => Math.abs(t - k / 30) < 0.001), 'kadr vaqtlari aniq 30 kadr/s');
  check(Math.abs((await audio.computeDuration()) - duration) < 0.08, 'ovoz davomiyligi mos', `${(await audio.computeDuration()).toFixed(3)} s`);
  console.log(`      eksport ${took.toFixed(1)} s davom etdi, fayl ${(mp4.length / 1e6).toFixed(2)} MB`);

  // Videodagi kadr ko‘rish funksiyasi chizgan kadrga mos keladimi
  await page.click('#result [data-cmd="closeResult"]');
  await settle();
  check(await page.isHidden('#result') && await page.isVisible('#openResult'), '"Jonli ko‘rinish" videoni yopadi, qayta ochish tugmasi chiqadi');
  const b64 = mp4.toString('base64');
  const frames = await rico(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const el = document.createElement('video');
    el.muted = true;
    el.src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
    await new Promise((r) => (el.onloadeddata = r));
    const { createScene } = await import('/src/export/scene.ts');
    const app = window.rico;
    const st = app.store.state;
    const scene = createScene(app.source, st, app.motion, app.analysis, app.duration);
    const small = (source) => {
      const c = document.createElement('canvas');
      c.width = 270;
      c.height = 480;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(source, 0, 0, 270, 480);
      return { data: x.getImageData(0, 0, 270, 480).data, url: c.toDataURL() };
    };
    const psnr = (a, b) => {
      let e = 0;
      for (let k = 0; k < a.length; k += 4) for (let c = 0; c < 3; c++) e += (a[k + c] - b[k + c]) ** 2;
      return 10 * Math.log10((255 * 255) / (e / (a.length * 0.75) || 1e-9));
    };
    const results = [];
    for (const n of [15, 75, 150, 240]) {
      el.currentTime = (n + 0.5) / 30;
      await new Promise((r) => (el.onseeked = r));
      const fromVideo = small(el);
      scene.draw(n / 30);
      const expected = small(scene.canvas);
      // ko‘rish oynasi (WebGL + ustki qatlam) ham shu kadrni ko‘rsatishi kerak
      app.seek(n / 30);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const screen = document.createElement('canvas');
      screen.width = 1080;
      screen.height = 1920;
      const sx = screen.getContext('2d');
      sx.drawImage(document.getElementById('gl'), 0, 0, 1080, 1920);
      sx.drawImage(document.getElementById('overlay'), 0, 0, 1080, 1920);
      results.push({ n, db: psnr(fromVideo.data, expected.data), preview: psnr(small(screen).data, expected.data), url: fromVideo.url });
    }
    return results;
  }, b64);
  for (const f of frames) writeFileSync(join(out, `10-video-kadr-${f.n}.png`), Buffer.from(f.url.split(',')[1], 'base64'));
  check(frames.every((f) => f.db > 30), 'video kadrlari eksport sahnasi bilan mos', frames.map((f) => `#${f.n}: ${f.db.toFixed(1)} dB`).join(', '));
  // oyna kichik (≈320×565), shuning uchun chetlar biroz yumshoqroq
  check(frames.every((f) => f.preview > 24), 'ko‘rish oynasi video bilan mos', frames.map((f) => `#${f.n}: ${f.preview.toFixed(1)} dB`).join(', '));
  check(mp4.indexOf('moov') > 0 && mp4.indexOf('moov') < mp4.indexOf('mdat'), 'moov fayl boshida (telefonda darhol ochiladi)');

  console.log('\n— Ovoz va video sinxronligi (chertki sinovi)');
  const rate = 48000;
  const clicks = [1.0, 2.0, 3.0];
  const wav = Buffer.alloc(44 + rate * 4 * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (const t of clicks) {
    for (let k = 0; k < 480; k++) wav.writeInt16LE(Math.round(Math.sin(k * 0.4) * 28000), 44 + (Math.round(t * rate) + k) * 2);
  }
  writeFileSync(join(out, 'chertki.wav'), wav);
  await page.setInputFiles('#fileAudio', join(out, 'chertki.wav'));
  await page.waitForFunction(() => window.rico.audioBuffer && Math.abs(window.rico.audioBuffer.duration - 4) < 0.01);
  const onsets = await rico(async () => {
    const blob = await window.rico.export();
    const buffer = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
    const x = buffer.getChannelData(0);
    const found = [];
    for (let k = 0; k < x.length; k++) {
      if (Math.abs(x[k]) > 0.2) {
        found.push(k / buffer.sampleRate);
        k += buffer.sampleRate / 2;
      }
    }
    return found;
  });
  const offsets = onsets.map((t, k) => (t - clicks[k]) * 1000);
  check(onsets.length === 3 && offsets.every((o) => Math.abs(o) < 34), 'ovoz siljishi bir kadrdan kichik', offsets.map((o) => `${o.toFixed(1)} ms`).join(', '));

  console.log('\n— Reklama qatlami va fon musiqasi');
  await page.click('header [data-cmd="sample"]');
  await page.waitForFunction(() => window.rico.store.state.keyframes.length === 4 && window.rico.analysis);
  await page.click('#steps [data-step="animate"]');
  await page.click('#panels [data-panel="ad"]');
  await page.fill('[data-ad="title.text"]', 'Yangi kolleksiya keldi!');
  await page.fill('[data-ad="badge.text"]', '-30%');
  await page.fill('[data-ad="cta.text"]', 'Hoziroq buyurtma bering');
  await page.fill('[data-ad="title.to"]', '4');
  await page.locator('[data-ad="captions.highlight"]').fill('#00ffcc');
  await page.check('#safeZones');
  s = await state();
  check(s.ad.title.text === 'Yangi kolleksiya keldi!' && s.ad.title.to === 4 && s.ad.captions.highlight === '#00ffcc', 'reklama maydonlari holatga yoziladi');
  // musiqa: 2 soniyalik ohang (qisqa — takrorlanishi kerak)
  const tone = Buffer.alloc(44 + 48000 * 2 * 2);
  tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8);
  tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
  tone.writeUInt32LE(48000, 24); tone.writeUInt32LE(96000, 28); tone.writeUInt16LE(2, 32); tone.writeUInt16LE(16, 34);
  tone.write('data', 36); tone.writeUInt32LE(tone.length - 44, 40);
  for (let k = 0; k < 96000; k++) tone.writeInt16LE(Math.round(Math.sin((k * 2 * Math.PI * 1000) / 48000) * 16000), 44 + k * 2);
  writeFileSync(join(out, 'musiqa.wav'), tone);
  await page.setInputFiles('#fileMusic', join(out, 'musiqa.wav'));
  await page.waitForFunction(() => window.rico.musicBuffer);
  await page.click('#play');
  await page.waitForTimeout(600);
  check(await rico(() => window.rico.playing && !!window.rico['musicPlayer']), 'musiqa bilan ijro');
  await page.click('#play');
  for (const [t, name] of [[1.2, '13-reklama-boshi'], [5.2, '14-subtitr'], [10.4, '15-chaqiriq']]) {
    await rico((x) => window.rico.seek(x), t);
    await shot(name);
  }
  // o‘rtasida uzun pauzali ovoz: musiqa pauzada ko‘tarilishi kerak
  await rico(async () => {
    const { synthesize, encodeWav } = await import('/src/speech/testVoice.ts');
    const a = synthesize('Salom aziz mijozlar, bizning do‘konga keling.');
    const b = synthesize('Bugun hamma mahsulotga chegirma bor.', 3);
    const gap = 2 * a.sampleRate;
    const samples = new Float32Array(a.samples.length + gap + b.samples.length);
    samples.set(a.samples, 0);
    samples.set(b.samples, a.samples.length + gap);
    window.rico.store.state.text = 'Salom aziz mijozlar, bizning do‘konga keling. Bugun hamma mahsulotga chegirma bor.';
    await window.rico.loadAudio(new File([encodeWav(samples, a.sampleRate)], 'pauza.wav', { type: 'audio/wav' }));
  });
  await page.click('#steps [data-step="export"]');
  await page.check('#consent');
  const labels = rico(() => new Promise((resolve) => {
    const seen = [];
    const span = document.querySelector('#progress span');
    new MutationObserver(() => seen.push(span.textContent)).observe(span, { childList: true });
    const box = document.getElementById('result');
    new MutationObserver(() => !box.hidden && resolve(seen)).observe(box, { attributes: true });
  }));
  await page.click('#exportBtn');
  const seen = await labels;
  check(seen.some((l) => /^\d+% · \d+ \/ \d+ kadr$/.test(l)), 'eksport jarayoni foizda ko‘rinadi', seen.at(-1));
  const adPath = await download(() => page.click('#result a'), 'reklama.mp4');
  const levels = await rico(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const buffer = await new AudioContext().decodeAudioData(bytes.buffer);
    const x = buffer.getChannelData(0);
    // 1 kHz musiqa ulushi (Goertzel)
    const music = (from, to) => {
      const a = Math.round(from * buffer.sampleRate);
      const n = Math.round((to - from) * buffer.sampleRate);
      let re = 0;
      let im = 0;
      for (let k = 0; k < n; k++) {
        const w = (2 * Math.PI * 1000 * (a + k)) / buffer.sampleRate;
        re += x[a + k] * Math.cos(w);
        im += x[a + k] * Math.sin(w);
      }
      return (2 * Math.hypot(re, im)) / n;
    };
    const { segments } = window.rico.analysis;
    let gap = [0, 0];
    for (let i = 1; i < segments.length; i++) {
      if (segments[i][0] - segments[i - 1][1] > gap[1] - gap[0]) gap = [segments[i - 1][1], segments[i][0]];
    }
    const mid = (gap[0] + gap[1]) / 2;
    return { speech: music(segments[0][0] + 0.3, segments[0][0] + 1.3), pause: music(mid - 0.3, mid + 0.3) };
  }, readFileSync(adPath).toString('base64'));
  check(levels.pause > levels.speech * 1.8, 'musiqa nutq paytida pasayadi', `pauzada ${levels.pause.toFixed(3)}, nutqda ${levels.speech.toFixed(3)}`);
  const adJson = await download(() => page.click('header [data-cmd="save"]'), 'reklama-loyiha.json');
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await page.setInputFiles('#fileProject', adJson);
  await page.waitForFunction(() => window.rico.musicBuffer && window.rico.store.state.ad.badge.text === '-30%');
  check((await state()).ad.title.to === 4, 'reklama va musiqa loyiha faylida saqlanadi');
  await page.click('#steps [data-step="export"]');
  await page.check('#consent');

  console.log('\n— Eksportni to‘xtatish');
  await page.click('#exportBtn');
  await page.waitForSelector('#progress:not([hidden])');
  await page.click('[data-cmd="cancel"]');
  await page.waitForSelector('#progress', { state: 'hidden' });
  check(!(await page.isDisabled('#exportBtn')) && await page.locator('#result[hidden]').count() === 1, 'to‘xtatish ishlaydi');

  console.log('\n— O‘z rasmini yuklash va tez moslash');
  const custom = await rico(async () => {
    const { drawTestFace, testPoints } = await import('/src/face/testFace.ts');
    const face = document.createElement('canvas');
    drawTestFace(face);
    const c = document.createElement('canvas');
    c.width = 1400;
    c.height = 1100;
    const x = c.getContext('2d');
    x.fillStyle = '#335';
    x.fillRect(0, 0, 1400, 1100);
    // boshqa o‘lcham va qiyalik
    x.translate(700, 520);
    x.rotate(0.12);
    x.scale(0.8, 0.8);
    x.translate(-450, -600);
    x.drawImage(face, 0, 0);
    const m = x.getTransform();
    const truth = testPoints().map((p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f }));
    return { png: c.toDataURL().split(',')[1], truth };
  });
  writeFileSync(join(out, 'qiya-yuz.png'), Buffer.from(custom.png, 'base64'));
  await page.setInputFiles('#fileImage', join(out, 'qiya-yuz.png'));
  await page.waitForSelector('#quickHint:not([hidden])');
  await settle();
  for (const name of ['pupilL', 'pupilR', 'mouth.cornerL', 'mouth.cornerR', 'chin.1']) {
    const at = await screenOf(custom.truth[await pointId(name)]);
    await page.mouse.click(at.x, at.y);
    await settle();
  }
  s = await state();
  const errs = s.points.map((p, k) => Math.hypot(p.x - custom.truth[k].x, p.y - custom.truth[k].y)).sort((a, b) => a - b);
  check(errs[errs.length >> 1] < 8, '5 bosishli moslash (qiya yuzda)', `mediana ${errs[errs.length >> 1].toFixed(1)} px, eng katta ${errs.at(-1).toFixed(1)} px`);
  await shot('11-tez-moslash');
  check(!(await page.isChecked('#consent')), 'yangi rasmda ruxsat belgisi qayta so‘raladi');

  console.log('\n— Rasm yuklashni bekor qilish');
  await page.reload();
  await page.waitForFunction(() => window.rico);
  const errorsBefore = errors.length;
  await page.setInputFiles('#fileImage', join(out, 'qiya-yuz.png'));
  await page.waitForSelector('#quickHint:not([hidden])');
  await page.keyboard.press('Escape');
  await page.click('[data-cmd="undo"]');
  await settle();
  check(await page.isVisible('#empty') && errors.length === errorsBefore, 'bo‘sh holatga qaytish xatosiz');
  await page.click('[data-cmd="redo"]');
  await settle();
  await page.waitForFunction(() => window.rico.stage.mesh);
  check(errors.length === errorsBefore, 'qayta qaytarish xatosiz');

  console.log('\n— Umumiy');
  await page.setViewportSize({ width: 1100, height: 700 });
  await shot('12-kichik-ekran');
  check(external.length === 0, 'tashqi so‘rovlar yo‘q', external.join(', '));
  check(errors.length === 0, 'konsolda xato yo‘q', [...new Set(errors)].slice(0, 5).join(' | '));
} catch (e) {
  failures++;
  console.log('XATO  sinov to‘xtadi:', e.message);
  await page.screenshot({ path: join(out, 'xato.png') }).catch(() => {});
  console.log(errors.slice(0, 5));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `\n${failures} ta tekshiruv o‘tmadi` : '\nHamma tekshiruv o‘tdi');
process.exit(failures ? 1 : 0);
