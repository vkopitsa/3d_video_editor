import type { UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vite config of the sandboxed preview server (second port) for one project. It is the ONLY place the project's
 * code is bundled for the browser; the Studio shell (vite.config.ts) never sees it. server/index.ts recreates the
 * preview Vite from this whenever the open project changes; port and secret path stay the same.
 */
export function previewConfig(projectDir: string, secret: string): UserConfig {
  return {
    // Everything is served under /<secret>/; assets and HMR follow the base.
    base: `/${secret}/`,
    root: path.join(here, 'preview'),
    // Remotion staticFile() resolves against the project's public/ folder (may not exist yet).
    publicDir: path.join(projectDir, 'public'),
    plugins: [react()],
    resolve: {
      alias: { '@project': path.join(projectDir, 'src/studio-entry.ts') },
      // One copy of each, even if the project has its own node_modules.
      dedupe: ['react', 'react-dom', 'three', 'remotion', '@react-three/fiber', '@remotion/three'],
    },
    // One dependency cache per project: projects may resolve different dependency versions.
    cacheDir: path.join(here, 'node_modules/.vite-preview', path.basename(projectDir)),
    // The sandboxed iframe has the opaque origin "null": module scripts and fetches need ACAO: null.
    server: { fs: { allow: [path.resolve(here, '..'), projectDir] }, cors: { origin: 'null' } },
    optimizeDeps: { exclude: ['@project'] },
  };
}
