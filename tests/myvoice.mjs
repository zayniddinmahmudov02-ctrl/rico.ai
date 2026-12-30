/**
 * «O‘z ovozim» — haqiqiy Chrome/Edge’da: npm run e2e:voice
 * Mikrofon o‘rniga WAV fayl eshittiriladi. VOICE_WAV=yozuv.wav — haqiqiy odam ovozi bilan
 * (berilmasa, personaj ovozidan yasaladi). Birinchi marta ~490 MB model yuklanadi.
 * Natija: tests/out/ovoz-*.wav — quloq bilan solishtirish uchun.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check, failures, fixture, out, shot, start, NOISE } from './browser.mjs';

const own = process.env.VOICE_WAV;
const mic = own ? resolve(own) : fixture('mikrofon.wav');
const { page, base, errors, close } = await start({
  profile: process.env.PROFILE || 'myvoice', port: Number(process.env.PORT || 5331),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`],
});
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);
const LONG = { timeout: 900_000 };
/** sahifadagi blob → fayl */
const saveBlob = async (name, read, arg) => writeFileSync(join(out, name), Buffer.from(await rico(read, arg), 'base64'));
const status = () => page.locator('.voice-status').innerText();
const toggleRecord = async (seconds) => {
  await page.click('#recordVoice');
  await page.waitForFunction(() => document.querySelector('#recordVoice').textContent.includes('To‘xtatish'));
  await page.waitForTimeout(seconds * 1000);
  const level = await rico(() => document.querySelector('dialog.voice meter').value);
  await page.click('#recordVoice');
  await page.waitForFunction(() => /[✓⚠]|soniya|eshitilmayapti/.test(document.querySelector('.voice-status').textContent));
  return level;
};

try {
  page.on('dialog', (d) => d.accept());
  // toza holat: oldingi sinovdan qolgan ovoz va loyiha o‘chiriladi, model keshi qoladi
  // bo‘sh sahifa: belgi so‘rovi ham ketmaydi, konsol toza qoladi
  await page.route(`${base}bosh`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><link rel="icon" href="data:,">' }));
  await page.goto(`${base}bosh`);
  await rico(() => Promise.all(['rico-ai-voices', 'rico-ai-muharrir'].map((name) => new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = resolve;
    request.onerror = request.onblocked = () => reject(new Error(`${name} o‘chmadi`));
  }))));
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await rico(() => {
    window.toBase64 = async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    };
  });
  if (!own && !existsSync(mic)) {
    section('Sinov yozuvini tayyorlash');
    writeFileSync(mic, Buffer.from(await rico(async () => {
      const [{ speak }, { READING }, { encodeWav }] = await Promise.all([
        import('/src/voice/apply.ts'), import('/src/voice/text.ts'), import('/src/media/decode.ts')]);
      const lines = await speak(READING.map((text) => ({ text, role: 'assistant', manner: 'warm' })), 'rustam', () => {}, new AbortController().signal);
      return window.toBase64(encodeWav(Float32Array.from(lines.flatMap((l) => [...l])), 24000));
    }), 'base64'));
  }

  section('Yozish');
  await page.click('#left [data-tab="script"]');
  await page.click('#myVoice');
  check(await page.locator('#learnVoice').isDisabled(), 'yozuvsiz o‘rganib bo‘lmaydi');
  const level = await toggleRecord(4);
  check(level > 0.1, 'mikrofon balandligi ko‘rinadi', level.toFixed(2));
  await page.check('dialog.voice .check input');
  check(/kamida 15 soniya/.test(await status()) && await page.locator('#learnVoice').isDisabled(), 'qisqa yozuv sababi bilan rad etiladi', await status());
  await page.uncheck('dialog.voice .check input');
  await toggleRecord(34);
  check(await page.locator('#learnVoice').isDisabled(), 'ruxsat belgilanmasa o‘rganilmaydi', await status());
  await page.check('dialog.voice .check input');
  check(await page.locator('#learnVoice').isEnabled(), 'yozuv va ruxsat bor — tugma ochiladi');
  await shot(page, 'ovoz-yozish');

  section('O‘rganish');
  await page.fill('#voiceName', 'Sinov ovozi');
  let started = Date.now();
  await page.click('#learnVoice');
  await page.waitForSelector('.my-voice', LONG);
  const id = (await project()).script.voice;
  check(id.startsWith('my-') && await page.locator('#voice').inputValue() === id, 'ovoz saqlandi va tanlandi', `${((Date.now() - started) / 1000).toFixed(0)} s`);
  started = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1 && !document.querySelector('#voicePlayer').hidden
    && document.querySelector('#voicePlayer').duration > 2 && !document.querySelector('#recordVoice').textContent.includes('Qayta'), null, LONG);
  await saveBlob('ovoz-namuna.wav', async () => window.toBase64(await (await fetch(document.querySelector('#voicePlayer').src)).blob()));
  check(true, 'namuna eshittirildi', `${((Date.now() - started) / 1000).toFixed(0)} s`);
  await shot(page, 'ovoz-tayyor');
  await page.click('#closeVoice');

  section('Videoga qo‘yish');
  const text = 'Bugun sizga yangi mahsulotimizni ko‘rsatamiz. U juda qulay va arzon.\n\nQishloqda g‘allani yig‘ish boshlandi, hamma ishga chiqdi. Chegirma uch kun davom etadi!';
  const make = async (voice) => {
    await rico((v) => window.rico.store.update((p) => (p.script.voice = v)), voice);
    await page.fill('#script', text);
    const before = (await project()).audio.map((a) => a.id).join();
    const t = Date.now();
    await page.click('#createVideo');
    await page.waitForFunction((ids) => {
      const now = window.rico.store.project.audio;
      return now.length === 2 && now.map((a) => a.id).join() !== ids;
    }, before, LONG);
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    const p = await project();
    for (const [i, a] of p.audio.entries()) {
      await saveBlob(`ovoz-${voice.startsWith('my-') ? 'meniki' : 'asl'}-${i + 1}.wav`, (asset) => window.toBase64(window.rico.media.get(asset).blob), a.assetId);
    }
    const seconds = (Date.now() - t) / 1000;
    const loud = await rico(async (ids) => {
      const [{ loudness }, { readRecording }] = await Promise.all([import('/src/voice/audio.ts'), import('/src/voice/apply.ts')]);
      const all = await Promise.all(ids.map(async (asset) => loudness(await readRecording(window.rico.media.get(asset).blob))));
      return all.reduce((a, b) => a + b, 0) / all.length;
    }, p.audio.map((a) => a.assetId));
    return { p, seconds, loud, length: p.audio.reduce((s, a) => s + a.duration, 0) };
  };
  const plain = await make((await rico(async (v) => (await import('/src/voice/profiles.ts')).getVoice(v), id)).base);
  const mine = await make(id);
  check(mine.p.clips.length === 2, 'video o‘z ovozida yaratildi', `${mine.length.toFixed(1)} s nutq ${mine.seconds.toFixed(0)} s da (AI ovozning o‘zi ${plain.seconds.toFixed(0)} s)`);
  check(Math.abs(mine.length - plain.length) < 0.5, 'nutq uzunligi saqlangan', `${plain.length.toFixed(2)} → ${mine.length.toFixed(2)} s`);
  check(mine.p.cues.length > 0 && mine.p.cues.length === plain.p.cues.length, 'subtitrlar joyida');
  check(Math.abs(20 * Math.log10(mine.loud / plain.loud)) < 1.5, 'balandlik AI ovozidagidek', `${plain.loud.toFixed(3)} → ${mine.loud.toFixed(3)}`);

  section('So‘zlar tushunarli');
  await page.click('#left [data-tab="subtitles"]');
  const old = (await project()).cues.map((c) => c.id).join();
  await page.click('#transcribe');
  await page.waitForFunction((ids) => window.rico.store.project.cues.map((c) => c.id).join() !== ids, old, LONG);
  const heard = await rico(() => window.rico.store.project.cues.flatMap((c) => c.words.map((w) => w.text)).join(' '));
  const words = (s) => s.toLowerCase().replace(/[ʻʼ‘’']/g, '').split(/[^\p{L}]+/u).filter(Boolean);
  const pool = words(heard);
  const all = words(text);
  const known = all.filter((w) => pool.includes(w) && pool.splice(pool.indexOf(w), 1)).length / all.length;
  check(known > 0.8, 'nutq tanish modeli so‘zlarni taniydi', `${Math.round(known * 100)}% — ${heard}`);

  section('Saqlanish va o‘chirish');
  await rico(() => window.rico.save());
  await page.reload();
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await page.click('#left [data-tab="script"]');
  await page.waitForFunction((v) => document.querySelector('#voice').value === v, id);
  check(await page.locator(`#voice option[value="${id}"]`).innerText() === 'Sinov ovozi', 'sahifa qayta ochilganda ovoz joyida');
  await rico(() => window.rico.store.update((p) => (p.script.voice = 'my-yoq')));
  await page.waitForFunction(() => document.querySelector('#voice').selectedOptions[0]?.textContent.includes('yo‘q'));
  await page.click('#createVideo');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('bu kompyuterda yo‘q'));
  check((await project()).clips.length === 2, 'ovoz topilmasa tushunarli xabar chiqadi, video buzilmaydi');
  await rico((v) => window.rico.store.update((p) => (p.script.voice = v)), id);
  await page.click('#myVoice');
  await page.click('.my-voice .danger');
  await page.waitForFunction(() => !document.querySelector('.my-voice'));
  check(/^[fm]1$/.test((await project()).script.voice) && await page.locator(`#voice option[value="${id}"]`).count() === 0, 'o‘chirilganda oddiy ovozga qaytadi');
  // yozish paytida oyna yopilsa, mikrofon ochiq qolmasin
  await page.click('#recordVoice');
  await page.waitForFunction(() => document.querySelector('#recordVoice').textContent.includes('To‘xtatish'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog'));
  check(true, 'yozish paytida oyna yopiladi');

  const bad = errors.filter((e) => !NOISE.test(e) && !e.includes('bu kompyuterda yo‘q'));
  check(!bad.length, 'konsolda xato yo‘q', bad.slice(0, 5).join(' | '));
} catch (e) {
  await shot(page, 'ovoz-xato').catch(() => {});
  check(false, 'sinov to‘xtadi', e.stack);
} finally {
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi joyida');
process.exit(failures ? 1 : 0);
