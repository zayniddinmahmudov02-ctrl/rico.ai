/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/** Ko‘p oqimli WASM (SharedArrayBuffer) uchun kerak. */
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** Cloudflare’dagi bilan bir xil CSP preview’da ham sinaladi (manba: public/_headers). */
const csp = /Content-Security-Policy: (.+)/.exec(readFileSync(new URL('./public/_headers', import.meta.url), 'utf8'))![1].trim();

/**
 * src/sw.ts dan dist/sw.js yasaydi va unga yig‘ilgan fayllar ro‘yxatini yozadi:
 * o‘rnatilgan ilova internetsiz ham ochiladi.
 */
function serviceWorker(): Plugin {
  let id = '';
  return {
    name: 'rico-service-worker',
    apply: 'build',
    buildStart() {
      id = this.emitFile({ type: 'chunk', id: '/src/sw.ts', fileName: 'sw.js' });
    },
    generateBundle(_, bundle) {
      const sw = bundle[this.getFileName(id)];
      if (sw?.type !== 'chunk') throw new Error('sw.js yig‘ilmadi');
      // ichki papkalar ham (assets/mouth): papka nomi ro‘yxatga tushsa, o‘rnatish to‘xtaydi
      const publicFiles = readdirSync(new URL('./public', import.meta.url), { recursive: true, encoding: 'utf8' })
        .filter((f) => statSync(new URL(`./public/${f.replaceAll('\\', '/')}`, import.meta.url)).isFile() && f !== '_headers')
        .map((f) => f.replaceAll('\\', '/'));
      // katta fon rasmlari tanlanganda yuklanadi (src/sw.ts o‘sha paytda saqlaydi)
      const precached = publicFiles.filter((f) => !/^backgrounds\/(16x9|9x16)\//.test(f));
      const files = ['/', ...precached.map((f) => `/${f}`), ...Object.keys(bundle).filter((f) => f !== sw.fileName && f !== 'index.html').map((f) => `/${f}`)];
      const hash = createHash('sha256').update(files.join()).update(readFileSync(new URL('./index.html', import.meta.url)));
      // public/ fayli shu nom bilan almashtirilsa ham (masalan personaj rasmi) kesh yangilansin
      for (const f of publicFiles) hash.update(readFileSync(new URL('./public/' + f, import.meta.url)));
      const version = hash.digest('hex').slice(0, 12);
      sw.code = sw.code.replaceAll('__PRECACHE__', JSON.stringify(files)).replaceAll('__VERSION__', JSON.stringify(version));
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  resolve: {
    // onnxruntime-web: WASM yordamchi fayli alohida qoladi, aks holda oqimlar ishga tushmaydi
    conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
  },
  // portret/ — alohida ilova: uning sahifalari skanerlanmasin va kuzatilmasin
  optimizeDeps: { exclude: ['onnxruntime-web'], entries: ['index.html'] },
  server: { port: 5273, headers: isolation, watch: { ignored: ['**/tests/out/**', '**/portret/**', '**/local/**'] } },
  preview: { port: 5274, headers: { ...isolation, 'Content-Security-Policy': csp } },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.check.ts'] },
});
