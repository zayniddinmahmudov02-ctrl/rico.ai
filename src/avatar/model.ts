/**
 * AI taqdimotchi modeli — alohida, almashtiriladigan modul.
 *
 * Ilova modelni bilmaydi: u faqat quyidagi HTTP protokolni biladi. Modelni almashtirish —
 * shu protokolni beradigan boshqa serverni qo‘yish (cloud/avatar_app.py — bulut,
 * local/avatar_server.py — shu kompyuter).
 *
 *   GET  /v1/ping        → { ok, name, maxSeconds }
 *   POST /v1/jobs        image, audio (WAV 16 kHz mono), prompt, seed, quality, align → { id }
 *   GET  /v1/jobs/{id}   202 — tayyor emas, 200 — MP4 (ovozsiz)
 *   POST /v1/matte       image → PNG alfa niqobi (ixtiyoriy; yo‘q bo‘lsa 404)
 */
import type { LetterTime } from '../core/types';
import { encodeWav } from '../media/decode';

export const AUDIO_RATE = 16000;

export interface PresenterRequest {
  /** 9:16 kadr */
  image: Blob;
  /** 16 kHz mono, klip davomiyligiga teng (boshi va oxiridagi jimlik bilan) */
  audio: Float32Array;
  /** harakat va ifoda tavsifi */
  prompt: string;
  seed: number;
  /** harflar vaqti (`audio` boshidan): b, p, m da lab yopilishi uchun foydali */
  align?: LetterTime[];
}

export interface PresenterModel {
  readonly name: string;
  ping(signal?: AbortSignal): Promise<{ maxSeconds: number }>;
  /** ovozsiz MP4 */
  generate(request: PresenterRequest, signal: AbortSignal): Promise<Blob>;
  /** odam niqobi (PNG, kulrang = alfa); server bilmasa null */
  matte(image: Blob, signal: AbortSignal): Promise<Blob | null>;
}

export interface Link {
  url: string;
  key: string;
}

/** Ulanish kodi: `https://….modal.run#kalit` yoki `http://127.0.0.1:8717#kalit`. */
export function parseLink(code: string): Link | null {
  const [address, key, ...rest] = code.trim().split('#');
  if (!key || rest.length || /\s/.test(key)) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
  if (url.username || url.password || url.search) return null;
  // server 127.0.0.1 da tinglaydi va CSP ham faqat shunga ruxsat beradi
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  return { url: url.href.replace(/\/+$/, ''), key };
}

/** so‘rovlar orasidagi vaqt va bitta kadr bo‘lagining eng uzun hisoblanishi */
const POLL_MS = 4000;
const LIMIT_MS = 20 * 60_000;
const RETRIES = 5;

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => {
    clearTimeout(timer);
    reject(signal.reason);
  };
  const timer = setTimeout(() => {
    signal.removeEventListener('abort', stop);
    resolve();
  }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

const MESSAGES: Record<number, string> = {
  401: 'Ulanish kodi noto‘g‘ri.',
  413: 'Fayl juda katta.',
  429: 'Bugungi chegara tugadi, ertaga urinib ko‘ring.',
};

export class HttpModel implements PresenterModel {
  constructor(readonly name: string, private link: Link, private quality = 'standart', private pollMs = POLL_MS) {}

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(this.link.url + path, { ...init, headers: { authorization: `Bearer ${this.link.key}` } });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      throw new Error(`${this.name}: serverga ulanib bo‘lmadi.`);
    }
    if (response.ok || response.status === 404) return response;
    const detail = await response.json().then((b: { detail?: string; error?: string }) => b.detail ?? b.error, () => undefined);
    throw new Error(`${this.name}: ${MESSAGES[response.status] ?? detail ?? `xato ${response.status}`}`);
  }

  async ping(signal?: AbortSignal) {
    const response = await this.request('/v1/ping', { signal });
    if (!response.ok) throw new Error(`${this.name}: bu manzilda taqdimotchi serveri yo‘q.`);
    return (await response.json()) as { maxSeconds: number };
  }

  async generate({ image, audio, prompt, seed, align }: PresenterRequest, signal: AbortSignal): Promise<Blob> {
    const form = new FormData();
    form.set('image', image, 'kadr.png');
    form.set('audio', encodeWav(audio, AUDIO_RATE), 'ovoz.wav');
    form.set('prompt', prompt);
    form.set('seed', String(seed));
    form.set('quality', this.quality);
    if (align?.length) form.set('align', JSON.stringify(align));
    const video = await this.run('/v1/jobs', form, 'video/mp4', signal);
    if (!video) throw new Error(`${this.name}: bu manzilda taqdimotchi serveri yo‘q.`);
    return video;
  }

  async matte(image: Blob, signal: AbortSignal): Promise<Blob | null> {
    const form = new FormData();
    form.set('image', image, 'rasm.png');
    return this.run('/v1/matte', form, 'image/png', signal);
  }

  /** Vazifa yuboradi va natijasini kutadi; manzil yo‘q bo‘lsa (404) — null. */
  private async run(path: string, form: FormData, type: string, signal: AbortSignal): Promise<Blob | null> {
    const created = await this.request(path, { method: 'POST', body: form, signal });
    if (!created.ok) return null;
    const { id } = (await created.json()) as { id: string };

    const until = Date.now() + LIMIT_MS;
    let failures = 0;
    while (Date.now() < until) {
      await sleep(this.pollMs, signal);
      try {
        const response = await this.request(`/v1/jobs/${encodeURIComponent(id)}`, { signal });
        if (response.status === 200) return new Blob([await response.arrayBuffer()], { type });
        if (response.status !== 202) throw new Error(`${this.name}: natija topilmadi.`);
        failures = 0;
      } catch (e) {
        // tarmoq uzilishi: hisob serverda davom etadi
        if (signal.aborted || !/ulanib/.test(String(e)) || ++failures >= RETRIES) throw e;
      }
    }
    throw new Error(`${this.name}: juda uzoq tayyorlandi.`);
  }
}
