import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, watch: { ignored: ['**/tests/out/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
