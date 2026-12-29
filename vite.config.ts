/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { defaultClientConditions, defineConfig } from 'vite';

/** Ko‘p oqimli WASM (SharedArrayBuffer) uchun kerak. */
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** Cloudflare’dagi bilan bir xil CSP preview’da ham sinaladi (manba: public/_headers). */
const csp = /Content-Security-Policy: (.+)/.exec(readFileSync(new URL('./public/_headers', import.meta.url), 'utf8'))![1].trim();

export default defineConfig({
  resolve: {
    // onnxruntime-web: WASM yordamchi fayli alohida qoladi, aks holda oqimlar ishga tushmaydi
    conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
  },
  // portret/ — alohida ilova: uning sahifalari skanerlanmasin va kuzatilmasin
  optimizeDeps: { exclude: ['onnxruntime-web'], entries: ['index.html'] },
  server: { port: 5273, headers: isolation, watch: { ignored: ['**/tests/out/**', '**/portret/**'] } },
  preview: { port: 5274, headers: { ...isolation, 'Content-Security-Policy': csp } },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.check.ts'] },
});
