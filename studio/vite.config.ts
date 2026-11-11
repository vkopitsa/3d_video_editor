import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vite config of the Studio shell (token-holding origin). It deliberately has NO `@project` alias: project code
 * only runs in the sandboxed preview served by vite.preview.config.ts on another port.
 */
export default defineConfig({
  root: here,
  publicDir: false,
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { fs: { allow: [path.resolve(here, '..')] } },
});
