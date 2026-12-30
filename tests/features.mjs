/**
 * Nutq turi, ovozni bo‘lish, shaffof logo, yozuv/narx, subtitr balandligi, xavfsiz
 * zona, nisbatlar va loyiha fayli — haqiqiy Chrome/Edge’da: npm run e2e:features
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
rmSync(join(out, `features-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'features', port: 5301 });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const idle = (ms = 400) => page.waitForTimeout(ms);
const section = (name) => console.log(`\n— ${name}`);
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};
const seek = async (t) => {
  await rico((v) => window.rico.player.seek(v), t);
  await idle(500);
};
/** ko‘rish oynasidagi shartga mos piksellar to‘rtburchagi (kadr ulushida) yoki null */
const find = (kind) => rico((kind) => {
  const test = {
    red: (r, g, b) => r > 180 && g < 70 && b < 90,
    cyan: (r, g, b) => r < 80 && g > 200 && b > 200,
    yellow: (r, g, b) => r > 200 && g > 190 && b < 80,
  }[kind];
  const data = window.rico.player.snapshot();
  const { width, height } = document.querySelector('#preview');
  let [x0, y0, x1, y1, n] = [width, height, -1, -1, 0];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (!test(data[i], data[i + 1], data[i + 2])) continue;
    n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return n ? { x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height, n } : null;
}, kind);
const fmt = (b) => (b ? `${[b.x0, b.y0, b.x1, b.y1].map((v) => v.toFixed(2)).join(' ')} (${b.n})` : 'yo‘q');
const inside = (b) => !!b && b.x0 > 0 && b.y0 > 0 && b.x1 < 1 && b.y1 < 1;

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await makeFixtures(page);
  await rico(() => import('/tests/fixtures.ts').then(() => {}));
  await idle(1500);
  await page.waitForFunction(() => window.rico);

  // bir xil kulrang rasm: ustidagi qatlamlarni rangidan ajratish oson
  const gray = await rico(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1600;
    const g = c.getContext('2d'); g.fillStyle = '#666666'; g.fillRect(0, 0, 900, 1600);
    return c.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(fixture('kulrang.png'), Buffer.from(gray, 'base64'));
  // shaffof fonli, juda baland logo: o‘rtasida sariq doira
  const tall = await rico(() => {
    const c = document.createElement('canvas'); c.width = 200; c.height = 1200;
    const g = c.getContext('2d'); g.fillStyle = '#ffee00';
    g.fillRect(0, 0, 200, 60); g.fillRect(0, 1140, 200, 60);
    g.beginPath(); g.arc(100, 600, 90, 0, 7); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(fixture('baland-logo.png'), Buffer.from(tall, 'base64'));
  writeFileSync(fixture('logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="20" y="20" width="60" height="60" fill="#00ffff"/></svg>');

  await choose('#addMedia', [fixture('kulrang.png'), fixture('musiqa.wav')]);
  await page.waitForFunction(() => window.rico.store.project.audio.length === 1);
  await rico(() => window.rico.store.update((p) => { p.clips[0].motion = 'none'; p.clips[0].duration = 6; }));

  section('Ovoz: nutq turi va bo‘lish');
  await page.locator('.tl-item.audio').click();
  await page.selectOption('#audioRole', 'voice');
  let p = await project();
  check(p.audio[0].role === 'voice' && !p.audio[0].loop && p.audio[0].anchor === p.clips[0].id && p.audio[0].duration <= 12,
    'musiqa «Nutq» ga o‘tdi va klipga bog‘landi', JSON.stringify({ role: p.audio[0].role, loop: p.audio[0].loop }));
  check((await page.locator('.tl-track.voice .tl-item').count()) === 1, 'nutq yo‘lagida ko‘rinadi');
  await seek(3);
  await page.keyboard.press('s');
  p = await project();
  check(p.audio.length === 2 && Math.abs(p.audio[0].duration - 3) < 0.05 && Math.abs(p.audio[1].in - 3) < 0.05, 'S ovoz klipini kursorda bo‘ladi',
    p.audio.map((a) => `${a.in.toFixed(2)}+${a.duration.toFixed(2)}`).join(' | '));
  await page.keyboard.press('Control+z');
  check((await project()).audio.length === 1, 'Ctrl+Z bo‘lishni qaytaradi');
  await page.locator('.tl-item.audio').click();
  await page.selectOption('#audioRole', 'music');
  check((await project()).audio[0].anchor === null, '«Musiqa» ga qaytadi');

  section('Logo');
  await page.click('#right [data-tab="project"]');
  await choose('.panel-body[data-panel="project"] button:has-text("Logo rasmini yuklash")', [fixture('logo.svg')]);
  await page.waitForFunction(() => window.rico.store.project.logo);
  await seek(1);
  let box = await find('cyan');
  check(inside(box) && box.y1 < 0.2 && box.x0 > 0.6, 'SVG logo o‘ng yuqorida chiziladi', fmt(box));
  // shaffof joyda ostidagi kulrang ko‘rinadi (qora to‘rtburchak emas)
  const around = await rico(() => {
    const d = window.rico.player.snapshot();
    const { width, height } = document.querySelector('#preview');
    const i = (Math.round(height * 0.03) * width + Math.round(width * 0.95)) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  });
  check(around.every((v) => Math.abs(v - 0x66) < 6), 'shaffof fon saqlanadi', around.join());

  await choose('.panel-body[data-panel="project"] button:has-text("Logo rasmini yuklash")', [fixture('baland-logo.png')]);
  await page.waitForFunction(() => window.rico.store.project.assets.filter((a) => a.kind === 'image').length === 3);
  await idle(300);
  for (const aspect of ['9:16', '1:1', '16:9']) {
    await page.selectOption('#aspectQuick', aspect);
    await seek(1);
    box = await find('yellow');
    check(inside(box) && box.y1 - box.y0 <= 0.36, `${aspect}: baland logo kadr ichida`, fmt(box));
  }
  await page.selectOption('#aspectQuick', '9:16');
  await rico(() => window.rico.store.update((p) => (p.logo = null)));

  section('Yozuv / narx');
  await page.click('#left [data-tab="titles"]');
  await seek(1);
  await page.click('#addTitle');
  await page.fill('#titleText', 'Juda uzun sinov yozuvi qatorlarga bo‘linishi kerak');
  await page.locator('#titleText').blur();
  await page.selectOption('#titleStyle', 'badge');
  await rico(() => {
    const t = window.rico.store.project.titles[0];
    Object.assign(t, { background: '#ff0030', color: '#ffffff', y: 0.3, x: 0.95, size: 1.4 });
    window.rico.store.commit();
  });
  await seek(1.5);
  p = await project();
  check(p.titles.length === 1 && p.titles[0].style === 'badge' && p.titles[0].text.startsWith('Juda'), 'yozuv qo‘shildi va tahrirlandi');
  check((await page.locator('.tl-track.title .tl-item').count()) === 1, 'vaqt chizig‘ida «Yozuv» yo‘lagi');
  for (const aspect of ['9:16', '1:1', '16:9']) {
    await page.selectOption('#aspectQuick', aspect);
    await seek(1.5);
    box = await find('red');
    check(inside(box), `${aspect}: yozuv chetga surilsa ham kadr ichida`, fmt(box));
  }
  await page.selectOption('#aspectQuick', '9:16');
  await shot(page, 'features-1-yozuv');
  await page.fill('#titleStart', '2');
  await page.fill('#titleDuration', '1.5');
  await page.locator('#titleDuration').blur();
  await seek(1.5);
  const before = await find('red');
  await seek(2.5);
  const during = await find('red');
  await seek(4);
  const after = await find('red');
  check(!before && !!during && !after, 'belgilangan vaqtdagina ko‘rinadi');
  const itemBox = await page.locator('.tl-track.title .tl-item').boundingBox();
  await page.mouse.move(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(itemBox.x + itemBox.width / 2 + 60, itemBox.y + itemBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await idle(200);
  check((await project()).titles[0].start > 2.2, 'vaqt chizig‘ida sudraladi', String((await project()).titles[0].start.toFixed(2)));
  await page.keyboard.press('Control+z');

  section('Subtitr balandligi va xavfsiz zona');
  await page.click('#left [data-tab="subtitles"]');
  await rico(() => window.rico.store.update((p) => {
    p.titles = [];
    p.subtitle.preset = 'klassik';
    p.cues = [{ id: 'q', anchor: null, words: [{ text: 'SINOV', start: 0, end: 5 }] }];
    p.subtitle.preset = 'neon';
    p.subtitle.highlight = '#00ffff';
  }));
  const slider = page.locator('.panel-body[data-panel="subtitles"] input[aria-label="Balandligi (yuqoridan)"]');
  const centers = [];
  for (const value of ['0.2', '0.6', '0.85']) {
    await slider.fill(value);
    await seek(1);
    box = await find('cyan');
    centers.push(box ? (box.y0 + box.y1) / 2 : -1);
  }
  check(centers.every((c, i) => Math.abs(c - [0.2, 0.6, 0.85][i]) < 0.04), 'subtitr surgich qo‘ygan balandlikda', centers.map((c) => c.toFixed(2)).join(', '));
  await page.selectOption('#subPosition', 'middle');
  check((await project()).subtitle.y === undefined, '«Joylashuv» tanlansa surgich qiymati bekor bo‘ladi');
  check(await page.locator('#guides').isVisible(), '9:16 da xavfsiz zona chiziqlari ko‘rinadi');
  await rico(() => window.rico.store.update((p) => (p.cues = [])));
  await seek(1);
  const clean = await rico(() => {
    const d = window.rico.player.snapshot();
    let other = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x66) > 8) other++;
    return other;
  });
  check(clean === 0, 'chiziqlar videoning o‘ziga tushmaydi', `${clean} begona piksel`);
  await page.selectOption('#aspectQuick', '16:9');
  check(await page.locator('#guides').isHidden(), '16:9 da chiziqlar yashirin');
  await page.selectOption('#aspectQuick', '9:16');
  await page.click('#guidesToggle');
  check(await page.locator('#guides').isHidden(), 'tugma chiziqlarni o‘chiradi');
  await page.click('#guidesToggle');

  section('Ko‘rish va eksport: qatorlar bir xil bo‘linadi');
  const wrap = await rico(async (url) => {
    const { drawOverlay } = await import(url);
    const words = 'Bu yerda rasm o‘zi gapiradi,'.split(' ');
    const cue = { cue: { id: 'w' }, start: 0, end: 1, words: words.map((text) => ({ text, start: 0, end: 1 })) };
    let worst = 0;
    // harf o‘lchami mayda qadamda: jumla albatta qator chegarasidan o‘tadi
    for (let size = 0.8; size <= 1.3; size += 0.01) {
      const style = { preset: 'soz', size, position: 'bottom', highlight: '#ffd400' };
      const boxes = [[540, 960], [720, 1280], [1080, 1920]].map(([w, h]) => {
        const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
        drawOverlay(ctx, w, h, 0.5, [cue], style, null, null, []);
        const data = ctx.getImageData(0, 0, w, h).data;
        let [top, bottom] = [h, 0];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 200) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
        return (bottom - top) / h;
      });
      worst = Math.max(worst, Math.max(...boxes) - Math.min(...boxes));
    }
    return worst;
  }, '/src/render/overlay.ts');
  check(wrap < 0.01, 'subtitr 540p, 720p va 1080p da bir xil bo‘linadi', `eng katta balandlik farqi ${wrap.toFixed(3)}`);

  section('Eksport: yozuv va logo faylda ham bor');
  await page.click('#right [data-tab="project"]');
  await rico(() => window.rico.store.update((p) => {
    p.titles = [{ id: 't', text: 'SINOV', style: 'badge', color: '#ffffff', background: '#ff0030', x: 0.5, y: 0.3, size: 1.5, start: 0, duration: 3 }];
    p.logo = { assetId: p.assets.find((a) => a.name === 'logo.svg').id, corner: 'tl', size: 0.3, opacity: 1 };
    p.audio = [];
  }));
  await seek(1);
  const preview = { red: await find('red'), cyan: await find('cyan') };
  const exported = await rico(async () => {
    const { exportVideo } = await import('/src/export/export.ts');
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const { store, media } = window.rico;
    const blob = await exportVideo({ project: store.project, media, short: 720, signal: new AbortController().signal, onProgress: () => {} });
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const { canvas } = await new CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(1);
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const find = (test) => {
      let [x0, y0, x1, y1] = [canvas.width, canvas.height, -1, -1];
      for (let i = 0; i < d.length; i += 4) {
        if (!test(d[i], d[i + 1], d[i + 2])) continue;
        const x = (i / 4) % canvas.width, y = Math.floor(i / 4 / canvas.width);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      return { x0: x0 / canvas.width, y0: y0 / canvas.height, x1: (x1 + 1) / canvas.width, y1: (y1 + 1) / canvas.height };
    };
    return { red: find((r, g, b) => r > 180 && g < 70 && b < 90), cyan: find((r, g, b) => r < 80 && g > 190 && b > 190) };
  });
  for (const key of ['red', 'cyan']) {
    const same = ['x0', 'y0', 'x1', 'y1'].every((k) => Math.abs(preview[key][k] - exported[key][k]) < 0.012);
    check(same, `${key === 'red' ? 'yozuv' : 'logo'}: eksportda ko‘rishdagi joyda`, `${fmt(preview[key])} / ${['x0', 'y0', 'x1', 'y1'].map((k) => exported[key][k].toFixed(2)).join(' ')}`);
  }

  section('Loyiha fayli');
  const saved = await project();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveProject')]);
  const path = fixture('loyiha.rico');
  await download.saveAs(path);
  await page.click('#newProject');
  await idle(600);
  check((await project()).assets.length === 0, '«Yangi loyiha» bo‘shatadi');
  await choose('#openProject', [path]);
  await page.waitForFunction(() => window.rico.store.project.assets.length > 0);
  await idle(600);
  const opened = await project();
  check(JSON.stringify(opened) === JSON.stringify(saved), 'fayldan ochilgan loyiha saqlangani bilan aynan bir xil', Object.keys(saved).filter((k) => JSON.stringify(saved[k]) !== JSON.stringify(opened[k])).map((k) => k + ': ' + JSON.stringify(saved[k]).slice(0, 300) + ' => ' + JSON.stringify(opened[k]).slice(0, 300)).join(' ; '));
  check(await rico(() => window.rico.store.project.assets.every((a) => window.rico.media.get(a.id))), 'hamma fayllar tiklandi');
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  check((await project()).titles.length === 1, 'sahifa yangilansa ham turadi');
  writeFileSync(fixture('buzuq.rico'), 'bu loyiha emas');
  await page.click('#right [data-tab="project"]');
  await choose('#openProject', [fixture('buzuq.rico')]);
  await idle(600);
  check(/loyiha fayli emas/.test(await page.locator('#toast').textContent()) && (await project()).titles.length === 1,
    'buzuq fayl rad etiladi, joriy loyiha joyida');
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'features-xato').catch(() => {});
} finally {
  // buzuq fayl sinovi ataylab bitta xato yozadi
  const real = errors.filter((e) => !NOISE.test(e) && !/loyiha fayli emas/.test(e));
  check(!real.length, 'brauzer konsolida kutilmagan xato yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
