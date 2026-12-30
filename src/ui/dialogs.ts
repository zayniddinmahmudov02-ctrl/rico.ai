/** Modal oynalar: uzoq ish (progress), eksport, «Haqida». */
import { duration } from '../core/timeline';
import { bitrateFor, exportVideo, type Fps, type Quality, type Short } from '../export/export';
import { outputSize } from '../render/scene';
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

  let short: Short = 1080;
  let fps: Fps = 30;
  let level: Quality = 'orta';
  const size = () => {
    const s = outputSize(project.aspect, short);
    const bits = bitrateFor(short, fps, level) + 192_000;
    return `${s.width}×${s.height} · ${fps} kadr/s · H.264 + AAC · ${clock(total)} · taxminan ${Math.ceil((total * bits) / 8e6)} MB`;
  };
  const info = h('p', { class: 'hint' }, size());
  const view = progressView();
  view.element.hidden = true;
  const result = h('div', { class: 'result' });
  let abort: AbortController | null = null;

  const refresh = () => (info.textContent = size());
  const quality = select([['1080', '1080p (yuqori sifat)'], ['720', '720p (tezroq, kichikroq)'], ['2160', '4K (kuchli kompyuter uchun)']], String(short), (v) => {
    short = Number(v) as Short;
    refresh();
  }, { id: 'quality' });
  const rate = select([['30', '30 kadr/s'], ['60', '60 kadr/s (silliqroq)']], String(fps), (v) => {
    fps = Number(v) as Fps;
    refresh();
  }, { id: 'fps' });
  const bitrate = select([['past', 'Kichik fayl'], ['orta', 'O‘rtacha'], ['yuqori', 'Eng yuqori']], level, (v) => {
    level = v;
    refresh();
  }, { id: 'bitrate' });

  const start = button('Eksport qilish', () => void run(), { class: 'primary', id: 'startExport' });
  const stop = button('Bekor qilish', () => abort?.abort(), { id: 'cancelExport', hidden: true });
  const close = button('Yopish', () => dialog.close(), { id: 'closeExport' });

  const dialog = modal('Eksport', field('O‘lcham', quality), field('Kadr tezligi', rate), field('Sifat', bitrate), info,
    h('p', { class: 'hint' }, 'Suv belgisi qo‘yilmaydi; AI ovoz yoki taqdimotchi bo‘lsa, kadrda «AI taqdimotchi» yozuvi turadi.'), view.element, result, h('div', { class: 'row end' }, close, stop, start));
  dialog.addEventListener('cancel', (e) => {
    if (abort) e.preventDefault();
  });

  async function run() {
    abort = new AbortController();
    start.hidden = close.hidden = true;
    stop.hidden = false;
    quality.disabled = rate.disabled = bitrate.disabled = true;
    view.element.hidden = false;
    result.replaceChildren();
    const started = performance.now();
    try {
      const blob = await exportVideo({
        project: ctx.store.project, media: ctx.media, short, fps, quality: level, signal: abort.signal,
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
      quality.disabled = rate.disabled = bitrate.disabled = false;
    }
  }
}

/** «?» tugmasi: asosiy harakatlar */
export function helpDialog() {
  const item = (name: string, text: string) => h('li', {}, h('b', {}, `${name}: `), text);
  const dialog = modal('Yordam',
    h('ul', {},
      item('Fayl qo‘shish', '«Media» tugmasi → «Import», yoki bo‘sh ekrandagi «Fayl qo‘shish».'),
      item('Vaqt chizig‘i', 'barmoq bilan suring — o‘rtadagi oq chiziq turgan joy ko‘rinadi.'),
      item('Kattalashtirish', 'vaqt chizig‘ida ikki barmoqni oching yoki yoping.'),
      item('Tanlash', 'klipni bir marta bosing; tanlangan klip sariq ramkada turadi.'),
      item('Ko‘chirish', 'klipni bosib turib torting.'),
      item('Qisqartirish', 'tanlangan klip chetidan torting.'),
      item('Asboblar', 'pastdagi qatorni yonga suring; tugma bosilsa sozlamalar pastdan ochiladi.'),
      item('To‘liq ekran', 'video ostidagi tugma; telefonning «orqaga» tugmasi uni yopadi.')),
    h('div', { class: 'row end' }, button('Tushunarli', () => dialog.close(), { class: 'primary' })));
  dialog.classList.add('about');
}

export function aboutDialog() {
  const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  const cc = () => link('https://creativecommons.org/licenses/by/4.0/deed.uz', 'CC BY 4.0');
  const dialog = modal('rico ai haqida',
    h('p', {}, 'Montaj, subtitr, ovoz va eksport shu brauzerda ishlaydi. AI modellari bir marta Hugging Face’dan yuklab olinadi va brauzer keshida saqlanadi.'),
    h('p', {}, 'Bitta istisno — «AI taqdimotchi»: bulut modeli ulansa, gapiradigan rasm va ovoz bo‘lagi siz ulagan serverga (o‘z Modal hisobingizga) yuboriladi. Lokal model tanlansa, ular kompyuterdan chiqmaydi.'),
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
        link('https://huggingface.co/Failing9617/knn-vc-wavlm6-onnx', 'knn-vc-wavlm6-onnx'), '.'),
      h('li', {}, h('b', {}, 'AI taqdimotchi (bulut): '), link('https://github.com/antgroup/echomimic_v3', 'EchoMimicV3-Flash'), ' (Ant Group) — Apache-2.0; asosi ',
        link('https://huggingface.co/alibaba-pai/Wan2.1-Fun-V1.1-1.3B-InP', 'Wan2.1-Fun-V1.1-1.3B-InP'), ' — Apache-2.0; chinese-wav2vec2-base — MIT'),
      h('li', {}, h('b', {}, 'Soch chetlarini ajratish (bulut): '), link('https://huggingface.co/ZhengPeng7/BiRefNet-portrait', 'BiRefNet-portrait'), ' — MIT'),
      h('li', {}, h('b', {}, 'AI taqdimotchi (lokal zaxira): '), link('https://github.com/Ampixa/talkinghead', 'ampixa talkinghead'),
        ' — Apache-2.0 (Ditto va LivePortrait asosida). O‘qitishda ishlatilgan portretlarning litsenziyasini muallif sanab o‘tmagan')),
    h('h3', {}, 'Kutubxonalar'),
    h('ul', {},
      h('li', {}, link('https://mediabunny.dev', 'Mediabunny'), ' va @mediabunny/aac-encoder — MPL-2.0 (AAC kodlovchi ichida FFmpeg, LGPL)'),
      h('li', {}, link('https://onnxruntime.ai', 'ONNX Runtime Web'), ' — MIT'),
      h('li', {}, 'Shovqinni tozalash: ', link('https://github.com/xiph/rnnoise', 'RNNoise'), ' (Xiph.Org) — BSD-3-Clause; WASM o‘rami: ',
        link('https://github.com/shiguredo/rnnoise-wasm', '@shiguredo/rnnoise-wasm'), ' — Apache-2.0'),
      h('li', {}, 'Shriftlar: Sora, Montserrat, Oswald, Playfair Display, Caveat, Russo One — SIL OFL 1.1'),
      h('li', {}, 'Tayyor musiqa, tovush effektlari, shablonlar va stikerlar — ilovaning o‘ziniki'),
      h('li', {}, link('/licenses.txt', 'RNNoise va shriftlar litsenziyalarining to‘liq matni')),
      h('li', {}, 'Yuzni topish: ', link('https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker', 'MediaPipe Face Landmarker'), ' (Google) — Apache-2.0; model ilova ichida'),
      h('li', {}, 'Fondan ajratish: ', link('https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter', 'MediaPipe Image Segmenter'), ' (selfie multiclass, Google) — Apache-2.0; model ilova ichida'),
      h('li', {}, 'Fon rasmlari: render qilingan va sun’iy intellekt yordamida yaratilgan, real joylarning surati emas'),
      h('li', {}, 'Og‘iz rasmlari (public/assets/mouth): ', link('https://github.com/USC-ICT/ICT-FaceKit', 'USC ICT-FaceKit'), ' — MIT'),
      h('li', {}, 'Ikonkalar: ', link('https://lucide.dev', 'Lucide'), ' — ISC (bir qismi Feather asosida, MIT)')),
    h('div', { class: 'row end' }, button('Yopish', () => dialog.close(), { class: 'primary' })));
  dialog.classList.add('about');
}
