/**
 * Modellar Hugging Face’dan bir marta yuklanadi va Cache API’da saqlanadi.
 * Versiyalar qotirilgan: muallif faylni o‘zgartirsa ham ilova buzilmaydi.
 */
const HF = 'https://huggingface.co';

export const ASR_BASE = `${HF}/mrmuminov/uzbek-fastconformer-ctc-uz/resolve/e5dcb9734768d78c863bd5664b7335a20fe5a784/`;
export const TTS_BASE = `${HF}/islomov/gapi-uz-gapiring-v2/resolve/6d66dbee4024c3a04b0ef7c74f035ff06251d758/edge/`;

export interface ModelFile {
  url: string;
  /** progress hisobi uchun taxminiy hajm, bayt */
  size: number;
}

export const ASR_FILES: ModelFile[] = [
  { url: `${ASR_BASE}vocab.json`, size: 314 },
  { url: `${ASR_BASE}onnx/fb.bin`, size: 82_240 },
  { url: `${ASR_BASE}onnx/model_int8.onnx`, size: 173_847_393 },
];

export const TTS_FILES: ModelFile[] = [
  { url: `${TTS_BASE}bundle.json`, size: 10_703 },
  { url: `${TTS_BASE}tokenizer.json`, size: 130_097 },
  { url: `${TTS_BASE}text_conditioner_int8.onnx`, size: 8_274_203 },
  { url: `${TTS_BASE}flow_lm_main_int8.onnx`, size: 76_290_641 },
  { url: `${TTS_BASE}flow_lm_flow_int8.onnx`, size: 10_048_804 },
  { url: `${TTS_BASE}mimi_decoder_int8.onnx`, size: 22_599_552 },
  { url: `${TTS_BASE}voices/f1.bin`, size: 266_240 },
  { url: `${TTS_BASE}voices/m1.bin`, size: 266_240 },
];

const CACHE = 'rico-ai-models-v1';

export type ByteProgress = (loaded: number, total: number) => void;

/** Keshda bo‘lsa — keshdan, aks holda yuklab keshga yozadi. */
export async function cachedFetch(url: string, onBytes?: (loaded: number) => void): Promise<Response> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) return hit;

  const offline = () => new Error('Modelni yuklab bo‘lmadi. Internetni tekshiring (model faqat birinchi safar yuklanadi).');
  const response = await fetch(url).catch(() => {
    throw offline();
  });
  if (!response.ok || !response.body) throw offline();
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw offline();
    });
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    loaded += value.length;
    onBytes?.(loaded);
  }
  const blob = new Blob(parts);
  const headers = { 'content-type': 'application/octet-stream', 'content-length': String(blob.size) };
  // disk joyi yetmasa ham ishlayveradi, faqat keyingi safar qayta yuklanadi
  await cache.put(url, new Response(blob, { headers })).catch((e) => console.warn('Model keshga yozilmadi', e));
  return new Response(blob, { headers });
}

/** Hamma fayllarni keshga tushiradi va umumiy progress beradi. */
export async function download(files: ModelFile[], onProgress: ByteProgress): Promise<void> {
  const cache = await caches.open(CACHE);
  const missing: ModelFile[] = [];
  for (const f of files) if (!(await cache.match(f.url))) missing.push(f);
  const total = missing.reduce((s, f) => s + f.size, 0);
  let before = 0;
  for (const file of missing) {
    await cachedFetch(file.url, (n) => onProgress(Math.min(total, before + n), total));
    before += file.size;
  }
}
