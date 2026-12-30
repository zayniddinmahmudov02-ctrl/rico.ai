/**
 * «Motion» bo‘limi haqiqiy Chrome/Edge’da: npm run e2e:motion
 * 10 ta tur, ko‘rish kadrlari, o‘chirish, ovoz effektlari va MP4 eksport.
 * Kadrlar jadvali: tests/out/motion-kadrlar-*.png
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, fixture, makeFixtures, out, shot, start, NOISE } from './browser.mjs';

const channel = process.env.CHANNEL || 'chrome';
rmSync(join(out, `motion-${channel}`), { recursive: true, force: true });
const { page, base, errors, close } = await start({ profile: 'motion', port: 5340 });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const idle = (ms = 400) => page.waitForTimeout(ms);
const section = (name) => console.log(`\n— ${name}`);
const choose = async (selector, files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
  await chooser.setFiles(files);
};

const STYLES = ['futuristik', 'animatik', 'glitch', 'neon', 'kino', 'dinamik', 'minimal', 'retro', 'komiks', 'bayram'];
/** boshi, klip ichidagi urg‘u, klip almashishi, yozuv */
const TIMES = [0.35, 3.3, 6.12, 8.3];

/** joriy loyihaning shu vaqtlardagi kadrlari; `tiles` — jadval uchun kichik nusxalar */
const frames = (row) => rico(async ({ times, row }) => {
  const { player } = window.rico;
  const canvas = document.querySelector('#preview');
  const result = [];
  for (const [col, t] of times.entries()) {
    player.seek(t);
    const data = player.snapshot();
    result.push(data);
    if (row === null) continue;
    const full = new OffscreenCanvas(canvas.width, canvas.height);
    full.getContext('2d').putImageData(new ImageData(data, canvas.width, canvas.height), 0, 0);
    window.sheet.getContext('2d').drawImage(full, col * 270, row * 480, 270, 480);
  }
  window.lastFrames = result;
  if (!window.baseFrames) return null;
  return result.map((data, i) => {
    let changed = 0;
    for (let p = 0; p < data.length; p += 4) {
      if (Math.abs(data[p] - window.baseFrames[i][p]) + Math.abs(data[p + 1] - window.baseFrames[i][p + 1]) + Math.abs(data[p + 2] - window.baseFrames[i][p + 2]) > 24) changed++;
    }
    return changed / (data.length / 4);
  });
}, { times: TIMES, row });

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await makeFixtures(page);
  await rico(() => import('/tests/fixtures.ts').then(() => {}));
  await rico(() => import('/src/export/export.ts').then(() => {}));
  await idle(1500);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);

  await choose('#addMedia', [fixture('rasm2.png'), fixture('rasm1.png'), fixture('musiqa.wav')]);
  await page.waitForFunction(() => window.rico.store.project.clips.length === 2 && window.rico.store.project.audio.length === 1);
  await rico(() => window.rico.store.update((p) => {
    for (const c of p.clips) { c.motion = 'none'; c.duration = 6; }
    p.clips[1].duration = 5;
    const text = 'Bugun yangi mahsulotimizni ko‘rsatamiz narxi juda qulay chegirma uch kun davom etadi shoshiling'.split(' ');
    p.cues = [0, 1, 2, 3].map((i) => ({
      id: `q${i}`, anchor: null,
      words: text.slice(i * 4, i * 4 + 4).map((w, k) => ({ text: w, start: i * 2.6 + 0.1 + k * 0.55, end: i * 2.6 + 0.6 + k * 0.55 })),
    }));
    p.titles = [{ id: 't', text: '99 000 so‘m', style: 'badge', color: '#ffffff', background: '#d81e3a', x: 0.5, y: 0.3, size: 0.9, start: 8, duration: 2.5 }];
  }));
  await idle(800);
  const original = await project();

  section('Bo‘lim');
  await rico(() => {
    window.sheet = new OffscreenCanvas(1080, 2400);
  });
  await frames(null);
  await rico(() => (window.baseFrames = window.lastFrames));
  await page.click('#left [data-tab="motion"]');
  check((await page.locator('.motion-card').count()) === 10, '10 ta tur kartochkasi');
  const fits = await rico(() => [...document.querySelectorAll('#left > .tabs button')].every((b) => b.getBoundingClientRect().right <= b.parentElement.getBoundingClientRect().right + 1));
  check(fits, 'bo‘limlar qatori sig‘adi');
  await shot(page, 'motion-1-bolim');
  await page.locator('[data-motion="neon"]').hover();
  await idle(700);
  await page.mouse.move(700, 100);

  section('10 ta tur');
  const seen = new Set();
  for (const [i, id] of STYLES.entries()) {
    await page.click(`[data-motion="${id}"]`);
    await page.waitForFunction(() => window.rico.player.playing);
    if (i === 0) {
      await idle(900);
      check(await rico(() => window.rico.player.time > 0.3), 'tanlanganda o‘zi ijro etiladi');
    }
    await rico(() => window.rico.player.pause());
    const p = await project();
    const changed = await frames(i % 5);
    const audio = await rico(async () => {
      const { buildMix } = await import('/src/audio/plan.ts');
      const { store, media } = window.rico;
      return buildMix(store.project, media).items.filter((x) => x.sfx).length;
    });
    const summary = await page.locator('#motionSummary').textContent();
    seen.add(await rico(() => window.lastFrames[1].reduce((s, v, k) => (k % 997 ? s : (s * 31 + v) % 1e9), 0)));
    check(p.motionEdit?.style === id && p.subtitle.preset === `m-${id}` && changed.every((c) => c > 0.005) && audio > 0,
      id, `kadr o‘zgarishi ${changed.map((c) => Math.round(c * 100) + '%').join(' ')}, ${audio} ta effekt — ${summary.trim()}`);
    check(JSON.stringify([p.clips, p.audio, p.cues, p.titles]) === JSON.stringify([original.clips, original.audio, original.cues, original.titles]), `${id}: kliplar va subtitr matni o‘zgarmaydi`);
    if (i % 5 === 4) {
      const png = await rico(async () => {
        const blob = await window.sheet.convertToBlob({ type: 'image/png' });
        const reader = new FileReader();
        return new Promise((resolve) => {
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(blob);
        });
      });
      writeFileSync(join(out, `motion-kadrlar-${Math.floor(i / 5) + 1}.png`), Buffer.from(png, 'base64'));
    }
  }
  check(seen.size === 10, 'har bir tur boshqacha ko‘rinadi', `${seen.size} xil kadr`);

  section('Subtitr bo‘limi, o‘chirish, qaytarish');
  await page.click('#left [data-tab="subtitles"]');
  check(await page.locator('[data-preset="m-bayram"].on').count() === 1, '«✦ Motion» uslubi tanlangan ko‘rinadi');
  await page.click('[data-preset="quti"]');
  await page.click('[data-preset="m-bayram"]');
  check((await project()).subtitle.preset === 'm-bayram', 'oddiy uslubdan motion uslubiga qaytish mumkin');
  await page.click('#left [data-tab="motion"]');
  await page.click('#motionOff');
  const off = await frames(null);
  check(off.every((c) => c === 0), 'o‘chirilganda kadrlar asl holiga aynan qaytadi', off.join());
  check((await project()).subtitle.preset === original.subtitle.preset, 'subtitr uslubi qaytadi');
  await page.click('#undo');
  check((await project()).motionEdit?.style === 'bayram', '«Bekor qilish» motion’ni qaytaradi');

  section('Sahifa yangilanganda');
  await idle(900);
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  check((await project()).motionEdit?.style === 'bayram', 'tanlangan tur saqlanadi');

  section('Yotiq kadr');
  await page.click('#left [data-tab="motion"]');
  await page.selectOption('#aspectQuick', '16:9');
  await page.click('[data-motion="komiks"]');
  await rico(() => window.rico.player.pause());
  await rico(() => window.rico.player.seek(3.3));
  await idle(600);
  await shot(page, 'motion-2-yotiq');
  await page.selectOption('#aspectQuick', '9:16');

  section('Eksport: animatsiya va ovoz effektlari faylda bor');
  await page.click('[data-motion="dinamik"]');
  await rico(() => window.rico.player.pause());
  // musiqani o‘chiramiz: fayldagi ovoz faqat effektlar bo‘ladi
  await rico(() => window.rico.store.update((p) => (p.audio[0].volume = 0)));
  // aynan 183-kadr: klip almashgan zahoti harakat tez, ozgina vaqt farqi ham ko‘rinadi
  await rico(() => window.rico.player.seek(183 / 30));
  await idle(300);
  const result = await rico(async () => {
    const { exportVideo } = await import('/src/export/export.ts');
    const { decodeAudio } = await import('/src/media/decode.ts');
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const { store, media, player } = window.rico;
    const preview = player.snapshot();
    const view = document.querySelector('#preview');
    const blob = await exportVideo({ project: store.project, media, short: 720, signal: new AbortController().signal, onProgress: () => {} });
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const { canvas } = await new CanvasSink(await input.getPrimaryVideoTrack()).getCanvas(183 / 30 + 0.001);
    // ikkalasini bir xil kichik o‘lchamga keltirib solishtiramiz
    const small = (source) => {
      const c = new OffscreenCanvas(45, 80).getContext('2d');
      c.drawImage(source, 0, 0, 45, 80);
      return c.getImageData(0, 0, 45, 80).data;
    };
    const full = new OffscreenCanvas(view.width, view.height);
    full.getContext('2d').putImageData(new ImageData(preview, view.width, view.height), 0, 0);
    const [a, b] = [small(full), small(canvas)];
    let difference = 0;
    for (let i = 0; i < a.length; i += 4) difference += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    const pcm = await decodeAudio(blob);
    const peak = (from, to) => pcm.left.slice(from * 48000, to * 48000).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return { size: blob.size, difference: difference / (a.length / 4) / 3, cut: peak(5.8, 6.4), quiet: peak(5.0, 5.3) };
  });
  check(result.size > 100_000 && result.difference < 8, 'eksport kadri ko‘rish oynasidagidek', `o‘rtacha farq ${result.difference.toFixed(1)}`);
  check(result.cut > 0.1 && result.quiet < 0.02, 'klip almashgan joyda effekt eshitiladi', `cho‘qqi ${result.cut.toFixed(2)}, sokin joyda ${result.quiet.toFixed(3)}`);
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'motion-xato').catch(() => {});
} finally {
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida xato yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
