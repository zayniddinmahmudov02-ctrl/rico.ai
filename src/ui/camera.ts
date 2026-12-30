/** Kameradan yozish va teleprompter. Yozuv faqat shu kompyuterda qoladi. */
import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Output, WebMOutputFormat,
} from 'mediabunny';
import type { Aspect } from '../core/types';
import type { Ctx } from './context';
import { modal } from './dialogs';
import { button, checkbox, h, slider } from './dom';

/** brauzer MP4 yoza olsa o‘sha, bo‘lmasa WebM */
const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const REASONS: Record<string, string> = {
  NotAllowedError: 'Kamera va mikrofonga ruxsat berilmadi. Brauzer manzil satridagi belgidan ruxsat bering.',
  NotFoundError: 'Kamera yoki mikrofon topilmadi.',
  NotReadableError: 'Kamera boshqa dasturda band.',
};
const TEXT_KEY = 'rico-teleprompter';

/** MediaRecorder WebM faylida davomiylik va qidirish jadvali yo‘q: qayta o‘rab yoziladi */
async function indexed(blob: Blob): Promise<Blob> {
  try {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const target = new BufferTarget();
    const output = new Output({ format: new WebMOutputFormat(), target });
    const conversion = await Conversion.init({ input, output, showWarnings: false });
    if (!conversion.isValid) return blob;
    await conversion.execute();
    input.dispose();
    return new Blob([target.buffer!], { type: 'video/webm' });
  } catch (e) {
    console.warn(e);
    return blob;
  }
}

export function cameraDialog(ctx: Ctx, aspect: Aspect): void {
  ctx.player.pause();
  const video = h('video', { muted: true, autoplay: true, playsInline: true, class: 'mirror' });
  const prompter = h('div', { class: 'prompter', 'aria-hidden': 'true' });
  const timer = h('span', { class: 'camera-timer' });
  const stage = h('div', { class: `camera-stage${aspect === '16:9' ? ' wide-frame' : ''}` }, video, prompter, timer);
  const text = h('textarea', { rows: 3, id: 'prompterText', placeholder: 'Teleprompter matni: yozib olayotganda ekranda suriladi', 'aria-label': 'Teleprompter matni' });
  text.value = localStorage.getItem(TEXT_KEY) ?? '';
  let speed = 30;
  let size = 20;
  const show = () => {
    prompter.textContent = text.value;
    prompter.style.fontSize = `${size}px`;
    prompter.scrollTop = 0;
  };
  text.addEventListener('input', () => {
    localStorage.setItem(TEXT_KEY, text.value);
    show();
  });
  show();

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let tick = 0;
  let countdown = 0;
  let cancelled = false;
  let closed = false;

  const record = button('● Yozishni boshlash', () => start(), { class: 'primary', id: 'camRecord', disabled: true });
  const stop = button('■ To‘xtatish', () => recorder?.stop(), { class: 'primary', id: 'camStop', hidden: true });
  const close = button('Yopish', () => dialog.close(), { id: 'camClose' });
  const note = h('p', { class: 'hint', role: 'status' }, 'Kamera ochilmoqda…');

  const dialog = modal('Kameradan yozish', stage, note, text,
    slider('Matn tezligi', speed, { min: 5, max: 120, step: 5, format: (v) => `${v}`, input: (v) => (speed = v), change: () => {} }),
    slider('Matn o‘lchami', size, { min: 14, max: 36, step: 1, format: (v) => `${v}`, input: (v) => { size = v; show(); }, change: () => {} }),
    checkbox('Ko‘zgu ko‘rinishi (faqat ko‘rishda)', true, (v) => video.classList.toggle('mirror', v)),
    h('div', { class: 'row end' }, close, stop, record));
  dialog.classList.add('camera');
  dialog.addEventListener('close', () => {
    closed = true;
    clearInterval(tick);
    clearTimeout(countdown);
    if (recorder && recorder.state !== 'inactive') {
      cancelled = true;
      recorder.stop();
    }
    for (const track of stream?.getTracks() ?? []) track.stop();
  });

  const portrait = aspect === '9:16' || aspect === '4:5';
  navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: portrait ? 720 : 1280 }, height: { ideal: portrait ? 1280 : 720 }, facingMode: 'user' },
    audio: { echoCancellation: true, noiseSuppression: true },
  }).then((media) => {
    if (closed) return media.getTracks().forEach((t) => t.stop());
    stream = media;
    video.srcObject = media;
    record.disabled = false;
    note.textContent = 'Yozuv faqat shu kompyuterda qoladi. Naushnik shart emas — ovoz mikrofondan olinadi.';
  }).catch((e: DOMException) => {
    note.textContent = REASONS[e.name] ?? `Kamera ishlamadi: ${e.message}`;
    note.className = 'warn';
  });

  function start() {
    if (!stream) return;
    record.hidden = true;
    let left = 3;
    const count = () => {
      if (closed) return;
      if (left > 0) {
        timer.textContent = String(left--);
        countdown = window.setTimeout(count, 700);
        return;
      }
      begin();
    };
    count();
  }

  function begin() {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const parts: Blob[] = [];
    recorder = new MediaRecorder(stream!, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    recorder.addEventListener('dataavailable', (e) => e.data.size && parts.push(e.data));
    recorder.addEventListener('stop', () => void finish(new Blob(parts, { type: recorder!.mimeType })));
    recorder.start(1000);
    stop.hidden = false;
    close.textContent = 'Bekor qilish';
    const started = performance.now();
    let last = started;
    let offset = 0;
    prompter.scrollTop = 0;
    tick = window.setInterval(() => {
      const now = performance.now();
      offset += (speed * (now - last)) / 1000;
      last = now;
      prompter.scrollTop = offset;
      timer.textContent = `⏺ ${((now - started) / 1000).toFixed(0)} s`;
    }, 50);
  }

  async function finish(blob: Blob) {
    clearInterval(tick);
    if (cancelled || !blob.size) return;
    note.textContent = 'Yozuv tayyorlanmoqda…';
    stop.disabled = true;
    const mp4 = blob.type.startsWith('video/mp4');
    const ready = mp4 ? blob : await indexed(blob);
    dialog.close();
    const name = `Kamera ${new Date().toLocaleTimeString('uz').replaceAll(':', '-')}.${mp4 ? 'mp4' : 'webm'}`;
    await ctx.importFiles([new File([ready], name, { type: ready.type })], true, { faces: false });
  }
}
