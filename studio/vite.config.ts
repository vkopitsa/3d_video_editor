import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path of the project being edited (STUDIO_PROJECT, default ../projects/escalator). */
export const projectDir = path.resolve(here, process.env.STUDIO_PROJECT ?? '../projects/escalator');

export default defineConfig({
  root: here,
  // Remotion staticFile() resolves against the project's public/ folder (may not exist yet).
  publicDir: path.join(projectDir, 'public'),
  plugins: [react()],
  resolve: {
    alias: { '@project': path.join(projectDir, 'src/studio-entry.ts') },
    // One copy of each, even if the project has its own node_modules.
    dedupe: ['react', 'react-dom', 'three', 'remotion', '@react-three/fiber', '@remotion/three'],
  },
  server: { fs: { allow: [path.resolve(here, '..'), projectDir] } },
  optimizeDeps: { exclude: ['@project'] },
});
