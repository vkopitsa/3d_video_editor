import express from 'express';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { createServer as createVite } from 'vite';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { runAgent } from './agent';
import { Session, type ClientMsg } from './session';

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

  // Subtitle file named by the manifest, for the timeline's subtitle row.
  app.get('/api/subtitles', async (_req, res) => {
    try {
      const mod = await vite.ssrLoadModule('@project');
      const file = path.resolve(projectDir, mod.manifest.subtitles ?? '');
      if (!mod.manifest.subtitles || !file.startsWith(projectDir + path.sep)) { res.status(404).end(); return; }
      res.type('text/plain').send(await fs.readFile(file, 'utf8'));
    } catch { res.status(404).end(); }
  });

  app.use(vite.middlewares);

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/ws')) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  const repoDir = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: projectDir, encoding: 'utf8' }).trim();
  // One session for all browser tabs: only one agent turn may run at a time.
  const session = new Session({
    repoDir,
    projectDir,
    runAgent,
    send: (m) => { const data = JSON.stringify(m); for (const c of wss.clients) if (c.readyState === 1) c.send(data); },
  });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'hello' }));
    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      void session.handle(msg);
    });
  });

  server.listen(PORT, () => console.log(`Studio on http://localhost:${PORT} (project: ${projectDir})`));
}

main().catch((e) => { console.error(e); process.exit(1); });
