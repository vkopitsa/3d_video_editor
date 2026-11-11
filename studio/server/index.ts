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
import { makeAuth } from './auth';
import { RenderManager, resolveStillFile, stillRelPath, type RenderMsg } from './render';

const here = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(here, '..');
const projectDir = path.resolve(studioDir, process.env.STUDIO_PROJECT ?? '../projects/escalator');
const PORT = Number(process.env.STUDIO_PORT ?? 5179);
const HOST = process.env.HOST || '127.0.0.1';

async function main() {
  const auth = makeAuth(PORT);
  const app = express();
  app.use((req, res, next) => {
    auth.setCookieIfTokenGiven(req, res);
    if (req.path.startsWith('/api/') && !auth.checkApi(req)) { res.status(401).json({ error: 'unauthorized' }); return; }
    next();
  });
  const server = http.createServer(app);
  const broadcast = (m: unknown) => { const data = JSON.stringify(m); for (const c of wss.clients) if (c.readyState === 1) c.send(data); };
  let session: Session;
  const render = new RenderManager({
    projectDir,
    send: (m: RenderMsg) => broadcast(m),
    externalBusy: () => (session.busy ? 'Claude is still working on a request.' : null),
  });

  app.post('/api/render', express.json(), async (req, res) => {
    try {
      const frames = typeof req.body?.frames === 'string' ? req.body.frames : undefined;
      const r = await render.startRender({ frames });
      if (!r.ok) { broadcast({ type: 'busy', message: r.busy, working: session.busy }); res.status(409).json({ error: r.busy }); return; }
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.post('/api/still', express.json(), async (req, res) => {
    const frame = req.body?.frame;
    if (!Number.isInteger(frame) || frame < 0) { res.status(400).json({ error: 'Invalid frame.' }); return; }
    const r = await render.runStill(frame);
    if (r.ok) res.json({ url: `/api/still-file?path=${encodeURIComponent(stillRelPath(frame))}&t=${Date.now()}` });
    else if (r.busy) res.status(409).json({ error: r.busy });
    else res.status(500).json({ error: r.error });
  });
  app.get('/api/still-file', (req, res) => {
    const file = resolveStillFile(projectDir, req.query.path);
    if (!file) { res.status(404).end(); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });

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
    if (!req.url?.startsWith('/ws')) return; // Vite HMR upgrades are handled by Vite itself
    if (!auth.checkUpgrade(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  const repoDir = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: projectDir, encoding: 'utf8' }).trim();
  // One session for all browser tabs: only one agent turn may run at a time.
  session = new Session({
    repoDir,
    projectDir,
    runAgent,
    send: broadcast,
    externalBusy: () => render.busyReason(),
  });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'hello' }));
    ws.send(JSON.stringify(session.state()));
    ws.send(JSON.stringify(render.state()));
    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if ((msg as { type?: string })?.type === 'cancel-render') { render.cancel(); return; }
      session.handle(msg, (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }).catch((e) => console.error(e));
    });
  });

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    session.handle({ type: 'cancel' }).catch(() => {});
    await render.dispose();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', () => render.killNow());

  server.listen(PORT, HOST, () => console.log(`Studio on ${auth.url} (project: ${projectDir})`));
}

main().catch((e) => { console.error(e); process.exit(1); });
