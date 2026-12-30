/** «O‘z ovozim»: matnni o‘qib yozish, ovozni o‘rganish, saqlangan ovozlar. */
import { VOICE_RATE } from '../features/script';
import { encodeWav } from '../media/decode';
import type { Ctx } from '../ui/context';
import { modal } from '../ui/dialogs';
import { button, checkbox, clock, field, h, pickFiles } from '../ui/dom';
import { learnVoice, readRecording, speak } from './apply';
import { checkRecording } from './audio';
import { deleteVoice, listVoices, type MyVoice } from './profiles';
import { startRecording, type Recording } from './record';
import { READING } from './text';
import './voice.css';

const SAMPLE = 'Salom! Endi men sizning ovozingizda gapiraman. Videolaringizni shu ovozda o‘qib beraman.';

export function voiceDialog(ctx: Ctx, changed: () => Promise<void>) {
  let live: Recording | null = null;
  let audio: Float32Array | null = null;
  let consent = false;
  let closed = false;
  const urls: string[] = [];

  const saved = h('div', { class: 'my-voices' });
  const record = button('● Yozishni boshlash', () => void toggle(), { class: 'primary', id: 'recordVoice' });
  const upload = button('Tayyor yozuvni yuklash', () => void choose(), { id: 'uploadVoice' });
  const time = h('output', { class: 'voice-time' }, clock(0));
  const meter = h('meter', { min: 0, max: 1, value: 0, 'aria-label': 'Mikrofon balandligi' });
  const player = h('audio', { controls: true, hidden: true, id: 'voicePlayer' });
  const status = h('div', { class: 'voice-status', role: 'status' });
  const name = h('input', { type: 'text', id: 'voiceName', maxLength: 40, value: 'Mening ovozim' });
  const learn = button('Ovozimni o‘rganish', () => void save(), { class: 'primary', id: 'learnVoice', disabled: true });

  const dialog = modal('O‘z ovozim bilan',
    saved,
    h('p', { class: 'hint' }, 'Tinch joyda quyidagi matnni odatdagi ohangingizda, oxirigacha o‘qing. Bu bir daqiqacha vaqt oladi.'),
    h('div', { class: 'voice-text', lang: 'uz', tabIndex: 0 }, READING.map((line) => h('p', {}, line))),
    h('div', { class: 'row' }, record, meter, time, upload),
    status,
    player,
    field('Ovoz nomi', name),
    checkbox('Bu mening ovozim yoki egasi ruxsat bergan', false, (v) => {
      consent = v;
      refresh();
    }),
    h('p', { class: 'hint' }, 'Yozuv shu kompyuterda tahlil qilinadi va hech qayerga yuborilmaydi. Birinchi safar ≈193 MB model yuklanadi.'),
    h('div', { class: 'row end' }, button('Yopish', () => dialog.close(), { id: 'closeVoice' }), learn));
  dialog.classList.add('voice');
  dialog.addEventListener('close', () => {
    closed = true;
    live?.cancel();
    urls.forEach((url) => URL.revokeObjectURL(url));
  });
  void renderSaved();

  function refresh() {
    learn.disabled = !audio || !consent || !!live;
    upload.disabled = !!live;
    record.textContent = live ? '■ To‘xtatish' : audio ? '● Qayta yozish' : '● Yozishni boshlash';
    record.classList.toggle('danger', !!live);
    record.classList.toggle('primary', !live);
  }

  function say(lines: string[], kind: 'ok' | 'warn' | 'error') {
    status.replaceChildren(...lines.map((line) => h('p', { class: kind === 'ok' ? 'hint' : 'warn' }, line)));
  }

  function play(blob: Blob, now = false) {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    player.src = url;
    player.hidden = false;
    if (now) void player.play().catch(() => {});
  }

  async function toggle() {
    if (live) return live.stop();
    ctx.player.pause();
    player.pause();
    record.disabled = true;
    try {
      const started = await startRecording((seconds, level) => {
        time.textContent = clock(seconds);
        meter.value = level;
      });
      if (closed) return started.cancel();
      live = started;
      audio = null;
      player.hidden = true;
      status.replaceChildren();
      record.disabled = false;
      refresh();
      const blob = await started.done;
      if (blob && !closed) await accept(blob);
    } catch (e) {
      say([e instanceof Error ? e.message : String(e)], 'error');
    } finally {
      live = null;
      record.disabled = false;
      meter.value = 0;
      refresh();
    }
  }

  async function choose() {
    const [file] = await pickFiles('audio/*,video/*');
    if (file) await accept(file);
  }

  /** Yozuv yaroqliligini darhol aytadi — o‘rganish boshlangach emas. */
  async function accept(blob: Blob) {
    audio = null;
    refresh();
    say(['Yozuv tekshirilmoqda…'], 'ok');
    try {
      const read = await readRecording(blob);
      const quality = checkRecording(read);
      play(blob);
      if (quality.error) return say([quality.error], 'error');
      audio = read;
      if (quality.warnings.length) say(quality.warnings.map((w) => `⚠ ${w}`), 'warn');
      else say([`✓ Yozuv yaxshi: ${Math.floor(quality.speech)} soniya nutq.`], 'ok');
    } catch (e) {
      say([e instanceof Error ? e.message : String(e)], 'error');
    } finally {
      refresh();
    }
  }

  async function save() {
    const source = audio;
    if (!source) return;
    player.pause();
    const voice = await ctx.job('Ovozni o‘rganish', (report, signal) =>
      learnVoice(name.value.trim() || 'Mening ovozim', source, report, signal));
    if (!voice) return;
    ctx.store.update((p) => (p.script.voice = voice.id));
    audio = null;
    refresh();
    await Promise.all([renderSaved(), changed()]);
    say([`✓ «${voice.name}» saqlandi va tanlandi. Endi «Qahramonlar» bo‘limida video yaratsangiz, shu ovoz o‘qiydi.`], 'ok');
    await listen(voice);
  }

  async function listen(voice: MyVoice) {
    const result = await ctx.job('Ovozni sinash', (report, signal) =>
      speak([{ text: SAMPLE, role: 'assistant', manner: 'warm' }], voice.id, report, signal));
    if (result && !closed) play(encodeWav(result[0], VOICE_RATE), true);
  }

  async function remove(voice: MyVoice) {
    if (!confirm(`«${voice.name}» o‘chirilsinmi? Qaytarib bo‘lmaydi. Tayyor videolardagi ovoz qoladi.`)) return;
    await deleteVoice(voice.id);
    if (ctx.store.project.script.voice === voice.id) ctx.store.update((p) => (p.script.voice = voice.base));
    await Promise.all([renderSaved(), changed()]);
  }

  async function renderSaved() {
    const voices = await listVoices();
    saved.hidden = !voices.length;
    saved.replaceChildren(...voices.map((voice) => h('div', { class: 'my-voice', 'data-voice': voice.id },
      h('b', {}, voice.name),
      button('▶ Eshitish', () => void listen(voice)),
      button('O‘chirish', () => void remove(voice), { class: 'danger', 'aria-label': `«${voice.name}» ovozini o‘chirish` }))));
  }
}
