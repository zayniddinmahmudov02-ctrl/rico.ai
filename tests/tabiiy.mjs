/**
 * Tabiiy yuz va avtomatik emotsiya: 30 soniyalik reklama haqiqiy AI ovoz va forced alignment bilan.
 *   node tests/tabiiy.mjs
 * Birinchi safar ≈290 MB model yuklanadi. Natija tests/out/natija/ da: tabiiy-30s.mp4 va kadrlar.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, failures, out, shot, start, NOISE } from './browser.mjs';

const SCREEN = [
  'Nemis tilini tez va oson o‘rganmoqchimisiz?',
  'VIZU-Deutsch markazida A1 dan C1 gacha barcha darajalar bor.',
  'Darslarni tajribali ustozlar olib boradi, mashg‘ulotlar esa jonli va qiziqarli o‘tadi.',
  'Haftada uch marta, ertalab yoki kechqurun, o‘zingizga qulay vaqtda o‘qiysiz.',
  'Bir oylik kurs narxi atigi 200 000 so‘m!',
  'Kurs yakunida bilimingizni tasdiqlovchi sertifikat olasiz.',
  'Guruhlarda joylar soni cheklangan.',
  'Bugunoq vizu-deutsch.com saytida ro‘yxatdan o‘ting, sizni kutib qolamiz!',
];
const VOICE = [
  SCREEN[0],
  'Vizu Doych markazida A birdan Se birgacha barcha darajalar bor.',
  SCREEN[2],
  SCREEN[3],
  'Bir oylik kurs narxi atigi ikki yuz ming so‘m!',
  SCREEN[5],
  SCREEN[6],
  'Bugunoq vizu doych nuqta kom saytida ro‘yxatdan o‘ting, sizni kutib qolamiz!',
];
/** kutilayotgan avtomatik tanlov */
const EXPECTED = ['qiziqish', 'neytral', 'ishonch', 'neytral', 'hayrat', 'ishonch', 'jiddiy', 'tabassum'];

const result = join(out, 'natija');
mkdirSync(result, { recursive: true });
const save = (name, base64) => writeFileSync(join(result, name), Buffer.from(base64, 'base64'));

const { page, base, errors, close } = await start({ profile: 'tabiiy', port: 5391 });
const rico = (fn, arg) => page.evaluate(fn, arg);
const project = () => rico(() => structuredClone(window.rico.store.project));
const section = (name) => console.log(`\n— ${name}`);

try {
  page.on('dialog', (d) => d.accept());
  await page.goto(base);
  await page.waitForFunction(() => window.rico);
  await rico(() => window.rico.ready);
  await rico(() => import('/tests/fixtures.ts').then(() => {}));
  await page.waitForTimeout(1500);
  await page.click('#right [data-tab="project"]');
  await page.click('#newProject');
  await page.waitForTimeout(800);

  section('Ssenariy');
  await page.click('#left [data-tab="script"]');
  if ((await project()).script.voice !== 'dilnoza') await page.click('.character[data-character="dilnoza"]');
  await page.click('.dress [data-dress="rasmiy"]');
  await page.waitForFunction(() => window.rico.store.project.script.dress === 'rasmiy');
  await page.selectOption('#manner', 'operator/persuasive');
  await page.fill('#script', SCREEN.join('\n'));
  await page.fill('#voiceText', VOICE.join('\n'));
  const labels = await page.locator('.scene .line select option:first-child').allTextContents();
  check(labels.length === 8 && /Qiziqish/.test(labels[0]) && /Hayrat/.test(labels[4]) && /tabassum/i.test(labels[7]),
    'har gap yonida avtomatik tanlov ko‘rinadi', labels.join(' | '));
  check((await page.locator('.scene p.said').count()) === 3, 'ovoz matni farq qilgan gaplarda ko‘rsatiladi');
  await shot(page, 'tabiiy-ssenariy');

  section('Video yaratish (AI ovoz + forced alignment)');
  const began = Date.now();
  await page.click('#createVideo');
  await page.waitForSelector('#toast:has-text("Video tayyor"), #toast.error', { timeout: 1_500_000 });
  const toast = await page.locator('#toast').textContent();
  check(/Video tayyor/.test(toast) && !/taxminiy/.test(toast), 'video yaratildi', `${toast} (${Math.round((Date.now() - began) / 1000)} s)`);
  const p = await project();
  check(p.clips.every((c) => c.talk && c.motion === 'none'), 'personaj gapiradi, klip zoomlari o‘chiq');
  const shown = p.cues.flatMap((c) => c.words.map((w) => w.text)).join(' ');
  check(shown === SCREEN.join(' '), 'subtitrda faqat ekran matni', shown);
  const voices = p.assets.filter((a) => /^ai-ovoz-/.test(a.name));
  check(voices.length === 8 && voices.every((a) => a.align?.length > 10), 'har ovozda harf vaqtlari bor', voices.map((a) => a.align?.length).join(', '));

  section('Tahlil: emotsiya, zoom, og‘iz');
  const report = await rico(async () => {
    const { store, media, player } = window.rico;
    const { buildSpeech, talkFrame } = await import('/src/talk/speech.ts');
    const { Scene } = await import('/src/render/scene.ts');
    const { analyzeVoice, voicedRanges } = await import('/src/talk/track.ts');
    const { LEAD } = await import('/src/talk/visemes.ts');
    const project = store.project;

    // moslashtirish aniqligi: pauzadan keyingi birinchi harf ↔ ovoz boshlanishi
    const offsets = [];
    for (const asset of project.assets.filter((a) => a.align)) {
      const pcm = await media.pcm(asset.id);
      const voiced = voicedRanges(analyzeVoice(pcm.left, 48000), 0, asset.duration);
      const letters = asset.align.filter(([c]) => c !== ' ');
      for (const [from] of voiced) {
        const near = letters.reduce((best, l) => (Math.abs(l[1] - from) < Math.abs(best - from) ? l[1] : best), Infinity);
        if (Math.abs(near - from) < 0.3) offsets.push(near - from);
      }
    }

    const speech = buildSpeech(project, (id) => media.get(id)?.decoded);
    const scene = new Scene(project, media, player.talker);
    const frames = [];
    let plan;
    const compositor = { canvas: { width: 720, height: 1280 }, render: (next) => (plan = next) };
    const total = Math.round(speech.duration * 30);
    const at = (rig, i) => [rig.positions[i * 2], rig.positions[i * 2 + 1]];
    const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (let i = 0; i < total; i++) {
      const t = i / 30;
      scene.draw(compositor, t, () => null);
      // oxirgi chizilgan to‘r (avvalgi loyihadan qolgani ham bo‘lishi mumkin)
      const { rig } = [...player.talker.autos.values()].at(-1);
      const rest = [61, 291].map((k) => [rig.warp.rest[k * 2], rig.warp.rest[k * 2 + 1]]);
      const frame = talkFrame(speech, t);
      const middle = (a, b) => (at(rig, a)[1] + at(rig, b)[1]) / 2;
      frames.push({
        t, zoom: plan.from.zoom, to: plan.to?.zoom ?? null, sound: frame.sound, shut: frame.shut,
        // qosh bilan ko‘z orasi; og‘iz burchaklari lab o‘rtasidan qancha baland (tabassum)
        brow: (span(at(rig, 105), at(rig, 159)) + span(at(rig, 334), at(rig, 386))) / 2 / rig.warp.eyeDistance,
        smile: (middle(13, 14) - middle(61, 291)) / rig.warp.mouthWidth,
        gap: span(at(rig, 13), at(rig, 14)) / rig.warp.mouthWidth,
        width: span(at(rig, 61), at(rig, 291)) / span(...rest),
      });
    }

    const inside = (s) => frames.filter((f) => Math.abs(f.t + LEAD - (s.start + s.end) / 2) <= Math.max((s.end - s.start) / 2, 0.022));
    const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const of = (...kinds) => speech.track.filter((s) => kinds.includes(s.v));
    const lips = of('bmp').map((s) => ({ t: (s.start + s.end) / 2 - LEAD, gap: Math.min(...inside(s).map((f) => f.gap)) }));
    const mouth = (kinds) => {
      const list = of(...kinds).map((s) => inside(s)[Math.floor(inside(s).length / 2)]).filter(Boolean);
      return { count: list.length, width: median(list.map((f) => f.width)), gap: median(list.map((f) => f.gap)) };
    };
    const rounded = of('o', 'oo', 'u').map((s) => ({ t: (s.start + s.end) / 2 - LEAD, v: s.v, end: s.end - s.start }))
      .sort((a, b) => b.end - a.end);
    const end = speech.track.at(-1).end;
    const moment = (from, to, key) => median(frames.filter((f) => f.t >= from && f.t <= to).map((f) => f[key]));
    const [first, second] = [speech.moods[0].t, speech.moods[1].t];
    const price = speech.moods.find((m) => m.emotion === 'hayrat').t;
    /** xotirjam gap: ikkinchisi */
    const calm = (key) => moment(second + 0.8, speech.moods[2].t - 0.4, key);
    return {
      duration: speech.duration,
      end,
      brow: { calm: calm('brow'), question: moment(first + 0.3, first + 0.8, 'brow'), price: moment(price + 0.2, price + 0.7, 'brow') },
      smile: { calm: calm('smile'), end: moment(end + 0.15, speech.duration, 'smile') },
      offsets: { count: offsets.length, median: median([...offsets]), worst: Math.max(...offsets.map(Math.abs)) },
      moods: speech.moods.map((m) => ({ t: m.t, emotion: m.emotion, strength: m.strength, nod: !!m.nod, text: m.text })),
      lips, rounded: rounded.slice(0, 40),
      shapes: { closed: mouth(['bmp']), round: mouth(['o', 'oo', 'u']), spread: mouth(['i', 'e']), open: mouth(['a']), pout: mouth(['sh']) },
      zoom: {
        first: frames[0].zoom, last: frames.at(-1).zoom,
        step: Math.max(...frames.slice(1).map((f, i) => Math.abs(f.zoom - frames[i].zoom))),
        back: frames.slice(1).filter((f, i) => f.zoom < frames[i].zoom - 1e-9).length,
        layers: Math.max(...frames.map((f) => (f.to === null ? 0 : Math.abs(f.to - f.zoom)))),
      },
      plan: {
        blinks: speech.plan.blinks.length,
        brows: speech.plan.brows.map((b) => [+b.t.toFixed(2), +b.left.toFixed(2), +b.right.toFixed(2)]),
        nods: speech.plan.nods.map((n) => +n.t.toFixed(2)),
        gazes: speech.plan.gazes.map((g) => +g.length.toFixed(2)),
        tilts: speech.plan.tilts.length,
      },
    };
  });
  writeFileSync(join(result, 'tabiiy-hisobot.json'), JSON.stringify(report, null, 2));
  const { moods, zoom, shapes, lips, plan, offsets } = report;
  console.log(`  davomiylik ${report.duration.toFixed(2)} s; alignment: ${offsets.count} ta boshlanish, mediana ${(offsets.median * 1000).toFixed(0)} ms, eng katta ${(offsets.worst * 1000).toFixed(0)} ms`);
  console.log(`  emotsiyalar: ${moods.map((m) => `${m.t.toFixed(1)}s ${m.emotion} ${m.strength}${m.nod ? ' +irg‘ash' : ''}`).join(' | ')}`);
  console.log(`  og‘iz: ${JSON.stringify(shapes)}`);
  console.log(`  reja: ${JSON.stringify(plan)}`);
  check(moods.map((m) => m.emotion).join() === EXPECTED.join() && moods.at(-1).nod, 'savolda qiziqish, narxda hayrat, oxirida tabassum va irg‘ash');
  const { brow, smile } = report;
  check(brow.question > brow.calm * 1.04 && brow.price > brow.calm * 1.08, 'yuzda ko‘rinadi: savolda va narxda qosh ko‘tariladi', JSON.stringify(brow));
  check(smile.end > smile.calm + 0.02, 'yuzda ko‘rinadi: oxirida tabassum', JSON.stringify(smile));
  check(report.duration > 27 && report.duration < 34, 'video ≈30 soniya', `${report.duration.toFixed(1)} s`);
  check(zoom.first === 1 && Math.abs(zoom.last - 1.05) < 0.001 && !zoom.back && zoom.step < 0.0002 && zoom.layers < 1e-9,
    'zoom bitta, sakramaydi', JSON.stringify(zoom));
  const open = lips.filter((l) => !(l.gap < 0.03));
  check(lips.length > 10 && !open.length, 'm, b, p da lablar yopiladi', `${lips.length} ta, ochiq qolgani ${open.length}, eng kattasi ${Math.max(...lips.map((l) => l.gap)).toFixed(3)}`);
  check(shapes.round.width < 0.93 && shapes.round.width < shapes.spread.width - 0.1, 'o, u da dumaloqlanadi', `kenglik: o/u ${shapes.round.width.toFixed(3)}, i/e ${shapes.spread.width.toFixed(3)}`);
  check(shapes.open.gap > shapes.closed.gap + 0.08, '«a» da og‘iz ochiq', `${shapes.open.gap.toFixed(3)} / ${shapes.closed.gap.toFixed(3)}`);
  check(plan.brows.every((b, i) => !i || b[0] - plan.brows[i - 1][0] >= 3.5), 'qosh 3,5 s da ko‘pi bilan bir marta');

  section('MP4 eksport va kadrlar');
  await page.click('#export');
  await page.selectOption('#quality', '720');
  await page.click('#startExport');
  await page.waitForSelector('#downloadLink', { timeout: 900_000 });
  const video = await rico(async () => {
    const blob = await (await fetch(document.querySelector('#downloadLink').href)).blob();
    const url = await new Promise((r) => {
      const reader = new FileReader();
      reader.onload = () => r(reader.result);
      reader.readAsDataURL(blob);
    });
    return url.slice(url.indexOf(',') + 1);
  });
  save('tabiiy-30s.mp4', video);
  check(video.length > 1_000_000, 'MP4 saqlandi', `${(video.length * 0.75 / 1e6).toFixed(1)} MB`);

  const price = moods[4].t;
  const sheets = await rico(async ({ moments, mouths }) => {
    const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('/tests/fixtures.ts');
    const { faceBox } = await import('/src/face/face.ts');
    const project = window.rico.store.project;
    const picture = project.assets.find((a) => a.id === project.clips[0].assetId);
    const box = faceBox(picture.face.found[0]);
    const blob = await (await fetch(document.querySelector('#downloadLink').href)).blob();
    const sink = new CanvasSink(await new Input({ source: new BlobSource(blob), formats: ALL_FORMATS }).getPrimaryVideoTrack());
    const sheet = async (items, columns, width, height, crop) => {
      const canvas = document.createElement('canvas');
      canvas.width = width * columns;
      canvas.height = height * Math.ceil(items.length / columns);
      const g = canvas.getContext('2d');
      g.font = '18px sans-serif';
      for (const [i, item] of items.entries()) {
        const frame = (await sink.getCanvas(item.t + 0.001)).canvas;
        const [x, y] = [(i % columns) * width, Math.floor(i / columns) * height];
        g.drawImage(frame, ...crop(frame), x, y, width, height);
        g.fillStyle = 'rgba(0,0,0,.7)';
        g.fillRect(x, y, width, 26);
        g.fillStyle = '#fff';
        g.fillText(`${item.name} ${item.t.toFixed(2)} s`, x + 6, y + 19);
      }
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    };
    /** yuz atrofidagi kesim, kadr o‘lchamida (cover) */
    const around = (side, dy, ratio) => (frame) => {
      const scale = Math.max(frame.width / picture.width, frame.height / picture.height) * 1.02;
      const w = box.w * scale * side;
      const cx = frame.width / 2 + (box.x + box.w / 2 - picture.width / 2) * scale;
      const cy = frame.height / 2 + (box.y + box.h * dy - picture.height / 2) * scale;
      return [cx - w / 2, cy - (w * ratio) / 2, w, w * ratio];
    };
    return {
      full: await sheet(moments, 5, 360, 640, (f) => [0, 0, f.width, f.height]),
      faces: await sheet(moments, 5, 360, 420, around(1.6, 0.5, 420 / 360)),
      mouth: await sheet(mouths, 4, 360, 240, around(0.75, 0.78, 240 / 360)),
    };
  }, {
    moments: [
      { name: 'savol', t: moods[0].t + 0.6 }, { name: 'xotirjam gap', t: moods[1].t + 1.5 }, { name: 'narx', t: price + 0.45 },
      { name: 'chaqiriq', t: moods.at(-1).t + 0.6 }, { name: 'oxiri', t: Math.min(report.duration - 0.1, report.end + 0.25) },
    ],
    mouths: [
      ...lips.filter((_, i) => i % Math.max(1, Math.floor(lips.length / 4)) === 0).slice(0, 4).map((l) => ({ name: 'm/b/p', t: l.t })),
      ...report.rounded.slice(0, 4).map((r) => ({ name: r.v === 'u' ? 'u' : r.v === 'oo' ? 'o‘' : 'o', t: r.t })),
    ],
  });
  save('kadrlar.jpg', sheets.full);
  save('yuzlar.jpg', sheets.faces);
  save('ogiz.jpg', sheets.mouth);
  await page.click('#closeExport');
} catch (e) {
  check(false, 'sinov to‘xtadi', e.message);
  await shot(page, 'tabiiy-xato').catch(() => {});
} finally {
  const real = errors.filter((e) => !NOISE.test(e));
  check(!real.length, 'brauzer konsolida xato va ogohlantirish yo‘q', real.slice(0, 6).join(' | '));
  await close();
}
console.log(failures ? `\n${failures} ta xato` : '\nHammasi o‘tdi');
process.exit(failures ? 1 : 0);
