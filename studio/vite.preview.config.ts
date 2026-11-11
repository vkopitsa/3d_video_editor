import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, process.env.STUDIO_PROJECT ?? '../projects/escalator');

/**
 * Vite config of the sandboxed preview server (second port). It is the ONLY place the project's code is
 * bundled for the browser; the Studio shell (vite.config.ts) never sees it.
 */
export default defineConfig({
  // Everything is served under /<secret>/ (set by server/index.ts); assets and HMR follow the base.
  base: `/${process.env.STUDIO_PREVIEW_SECRET ?? 'preview'}/`,
  root: path.join(here, 'preview'),
  // Remotion staticFile() resolves against the project's public/ folder (may not exist yet).
  publicDir: path.join(projectDir, 'public'),
  plugins: [react()],
  resolve: {
    alias: { '@project': path.join(projectDir, 'src/studio-entry.ts') },
    // One copy of each, even if the project has its own node_modules.
    dedupe: ['react', 'react-dom', 'three', 'remotion', '@react-three/fiber', '@remotion/three'],
  },
  cacheDir: path.join(here, 'node_modules/.vite-preview'),
  // The sandboxed iframe has the opaque origin "null": module scripts and fetches need ACAO: null.
  server: { fs: { allow: [path.resolve(here, '..'), projectDir] }, cors: { origin: 'null' } },
  optimizeDeps: { exclude: ['@project'] },
});
