import express from 'express';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { createServer as createVite } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(here, '..');
const projectDir = path.resolve(studioDir, process.env.STUDIO_PROJECT ?? '../projects/escalator');
const PORT = Number(process.env.STUDIO_PORT ?? 5179);

async function main() {
  const app = express();
  const server = http.createServer(app);

  // Vite HMR shares this server; our own websocket lives on /ws.
  const vite = await createVite({
    configFile: path.join(studioDir, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });

  app.get('/api/manifest', async (_req, res) => {
    try {
      const mod = await vite.ssrLoadModule('@project');
      res.json(mod.manifest);
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  app.use(vite.middlewares);

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/ws')) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'hello' })));

  server.listen(PORT, () => console.log(`Studio on http://localhost:${PORT} (project: ${projectDir})`));
}

main().catch((e) => { console.error(e); process.exit(1); });
