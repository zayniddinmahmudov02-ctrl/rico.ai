/**
 * Ilova fayllarini kompyuterda saqlaydi: o‘rnatilgan ilova internetsiz ham ochiladi.
 * Ro‘yxat va versiyani yig‘ish paytida vite.config.ts qo‘yadi. AI modellari alohida keshda
 * (src/ai/models.ts) — bu yerda ularga tegilmaydi.
 */
// loyiha DOM turlari bilan yig‘iladi; service worker uchun keraklisi shu yerda
interface ExtendableEvent extends Event { waitUntil(promise: Promise<unknown>): void }
interface FetchEvent extends ExtendableEvent { request: Request; respondWith(response: Promise<Response>): void }
interface WorkerScope {
  location: Location;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
}
const scope = self as unknown as WorkerScope;
declare const __PRECACHE__: string[];
declare const __VERSION__: string;

const PREFIX = 'rico-ai-app-';
const CACHE = PREFIX + __VERSION__;

scope.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(__PRECACHE__)));
});

scope.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await scope.clients.claim();
  })());
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.location.origin) return;
  if (request.mode === 'navigate') {
    // yangi versiya bo‘lsa — tarmoqdan, internet bo‘lmasa — saqlangan nusxa
    event.respondWith(fetch(request).catch(async () => (await caches.match('/', { cacheName: CACHE, ignoreVary: true })) ?? Response.error()));
    return;
  }
  // katta fon rasmi oldindan yuklanmaydi: bir marta ishlatilgani internetsiz ham ochiladi
  if (/\/backgrounds\/(16x9|9x16)\//.test(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(request, { ignoreVary: true });
      if (hit) return hit;
      const response = await fetch(request);
      // joy tugagan bo‘lsa ham rasm ko‘rsatilsin
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    }));
    return;
  }
  event.respondWith(caches.match(request, { cacheName: CACHE, ignoreVary: true }).then((hit) => hit ?? fetch(request)));
});
