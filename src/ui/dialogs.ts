/** Modal oynalar: uzoq ish (progress), eksport, «Haqida». */
import { duration } from '../core/timeline';
import { exportVideo } from '../export/export';
import { outputSize } from '../render/scene';
import { hasFace } from '../face/face';
import type { Ctx, Report } from './context';
import { button, clock, field, h, select } from './dom';

export function modal(title: string, ...children: (Node | string)[]): HTMLDialogElement {
  const dialog = h('dialog', {}, h('h2', {}, title), ...children);
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    // oyna ustida chiqqan xabar u bilan birga yo‘qolmasin (masalan, ish xato bilan tugaganda)
    const toast = dialog.querySelector('#toast');
    if (toast) (document.querySelector('dialog[open]') ?? document.body).append(toast);
    dialog.remove();
  });
  dialog.showModal();
  return dialog;
}

export function progressView() {
  const bar = h('progress', { max: 1 });
  const text = h('p', { class: 'hint' });
  const element = h('div', { class: 'progress' }, bar, text);
  const report: Report = (ratio, message) => {
    if (ratio === null) bar.removeAttribute('value');
    else bar.value = ratio;
    text.textContent = message;
  };
  return { element, report };
}

export async function runJob<T>(ctx: Ctx, title: string, work: (report: Report, signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const abort = new AbortController();
  const view = progressView();
  const cancel = button('Bekor qilish', () => abort.abort(), { class: 'wide' });
  const dialog = modal(title, view.element, cancel);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    abort.abort();
  });
  ctx.player.pause();
  view.report(null, 'Tayyorlanmoqda…');
  try {
    return await work(view.report, abort.signal);
  } catch (e) {
    if (abort.signal.aborted) ctx.toast('Bekor qilindi.');
    else {
      console.error(e);
      ctx.toast(e instanceof Error ? e.message : String(e), true);
    }
    return undefined;
  } finally {
    dialog.close();
  }
}

export function exportDialog(ctx: Ctx) {
  const { project } = ctx.store;
  const total = duration(project);
  if (!total) return ctx.toast('Vaqt chizig‘i bo‘sh — avval video yoki rasm qo‘shing.', true);
  ctx.player.pause();

  let short: '1080' | '720' = '1080';
  const size = () => {
    const s = outputSize(project.aspect, Number(short));
    return `${s.width}×${s.height} · 30 kadr/s · H.264 + AAC · ${clock(total)} · taxminan ${Math.ceil((total * (short === '1080' ? 8.2 : 5.2)) / 8)} MB`;
  };
  const info = h('p', { class: 'hint' }, size());
  const unmarked = project.clips.some((c) => c.talk && !hasFace(project.assets.find((a) => a.id === c.assetId)?.face));
  const view = progressView();
  view.element.hidden = true;
  const result = h('div', { class: 'result' });
  let abort: AbortController | null = null;

  const quality = select([['1080', '1080p (yuqori sifat)'], ['720', '720p (tezroq, kichikroq)']], short, (v) => {
    short = v;
    info.textContent = size();
  }, { id: 'quality' });

  const start = button('Eksport qilish', () => void run(), { class: 'primary', id: 'startExport' });
  const stop = button('Bekor qilish', () => abort?.abort(), { id: 'cancelExport', hidden: true });
  const close = button('Yopish', () => dialog.close(), { id: 'closeExport' });

  const warning = unmarked ? h('p', { class: 'warn', role: 'alert' }, '⚠ «Gapirtirish» yoqilgan klipda yuz topilmadi — u qimirlamaydi.') : '';
  const dialog = modal('Eksport', field('Sifat', quality), info, warning, view.element, result, h('div', { class: 'row end' }, close, stop, start));
  dialog.addEventListener('cancel', (e) => {
    if (abort) e.preventDefault();
  });

  async function run() {
    abort = new AbortController();
    start.hidden = close.hidden = true;
    stop.hidden = false;
    quality.disabled = true;
    view.element.hidden = false;
    result.replaceChildren();
    const started = performance.now();
    try {
      const blob = await exportVideo({
        project: ctx.store.project, media: ctx.media, short: Number(short) as 1080 | 720, signal: abort.signal,
        onProgress: (done, frames, stage) => view.report(done / frames, `${stage} ${done} / ${frames} kadr (${Math.round((100 * done) / frames)}%)`),
      });
      const url = URL.createObjectURL(blob);
      dialog.addEventListener('close', () => URL.revokeObjectURL(url));
      result.replaceChildren(
        h('video', { src: url, controls: true, playsInline: true }),
        h('p', { class: 'hint' }, `Tayyor: ${(blob.size / 1e6).toFixed(1)} MB, ${((performance.now() - started) / 1000).toFixed(0)} s ichida.`),
        h('a', { class: 'button primary', href: url, download: 'rico-ai.mp4', id: 'downloadLink' }, '⬇ MP4 faylni yuklab olish'),
      );
      view.element.hidden = true;
    } catch (e) {
      const aborted = abort.signal.aborted;
      if (!aborted) console.error(e);
      view.report(0, aborted ? 'Eksport bekor qilindi.' : `Xato: ${e instanceof Error ? e.message : e}`);
    } finally {
      abort = null;
      start.hidden = close.hidden = false;
      stop.hidden = true;
      quality.disabled = false;
    }
  }
}

export function aboutDialog() {
  const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  const cc = () => link('https://creativecommons.org/licenses/by/4.0/deed.uz', 'CC BY 4.0');
  const dialog = modal('rico ai haqida',
    h('p', {}, 'Video muharrir to‘liq shu brauzerda ishlaydi. Fayllaringiz hech qayerga yuklanmaydi, pullik API ham, server ham yo‘q. Faqat AI modellari bir marta Hugging Face’dan yuklab olinadi va brauzer keshida saqlanadi.'),
    h('h3', {}, 'AI modellari va mualliflari'),
    h('ul', {},
      h('li', {}, h('b', {}, 'O‘zbekcha subtitr: '), link('https://huggingface.co/mrmuminov/uzbek-fastconformer-ctc-uz', 'uzbek-fastconformer-ctc-uz'),
        ' — muallif: mrmuminov. Litsenziya: ', cc(), '. NVIDIA’ning ',
        link('https://huggingface.co/nvidia/stt_uz_fastconformer_hybrid_large_pc', 'stt_uz_fastconformer_hybrid_large_pc'),
        ' modeli asosida o‘qitilgan (© NVIDIA, ', cc(), ').'),
      h('li', {}, h('b', {}, 'O‘zbekcha ovoz: '), link('https://huggingface.co/islomov/gapi-uz-gapiring-v2', 'Gapiring Edge v2'),
        ' — “Gapiring by Gapi (', link('https://gapi.uz', 'gapi.uz'), '), an adaptation of ',
        link('https://huggingface.co/kyutai/pocket-tts', 'Kyutai Pocket TTS'), ', ', cc(), '”. Brauzer kodi: MIT.'),
      h('li', {}, h('b', {}, 'O‘z ovozingiz: '), link('https://github.com/bshall/knn-vc', 'kNN-VC'),
        ' (Stellenbosch University) va ', link('https://github.com/microsoft/unilm/tree/master/wavlm', 'WavLM'), ' (Microsoft) — MIT. Brauzer uchun: ',
        link('https://huggingface.co/Failing9617/knn-vc-wavlm6-onnx', 'knn-vc-wavlm6-onnx'), '.')),
    h('h3', {}, 'Kutubxonalar'),
    h('ul', {},
      h('li', {}, link('https://mediabunny.dev', 'Mediabunny'), ' va @mediabunny/aac-encoder — MPL-2.0 (AAC kodlovchi ichida FFmpeg, LGPL)'),
      h('li', {}, link('https://onnxruntime.ai', 'ONNX Runtime Web'), ' — MIT'),
      h('li', {}, 'Yuzni topish: ', link('https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker', 'MediaPipe Face Landmarker'), ' (Google) — Apache-2.0; model ilova ichida'),
      h('li', {}, 'Fondan ajratish: ', link('https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter', 'MediaPipe Image Segmenter'), ' (selfie multiclass, Google) — Apache-2.0; model ilova ichida'),
      h('li', {}, 'Fon rasmlari: FLUX.2 [klein] 4B (Apache-2.0) bilan yaratilgan, real joylarning surati emas'),
      h('li', {}, 'Gapirtirishdagi tish va til rasmlari: ', link('https://github.com/USC-ICT/ICT-FaceKit', 'USC ICT-FaceKit'), ' — MIT'),
      h('li', {}, link('https://github.com/mapbox/delaunator', 'Delaunator'), ' va ', link('https://github.com/kninnug/Constrainautor', 'Constrainautor'), ' — ISC')),
    h('div', { class: 'row end' }, button('Yopish', () => dialog.close(), { class: 'primary' })));
  dialog.classList.add('about');
}
