import express from 'express';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { createServer as createVite, type ViteDevServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { runAgent } from './agent';
import { setProjectFormat } from './format';
import { setProjectCamera } from './camera';
import { setSceneStory } from './story';
import { watchProject } from './projectWatcher';
import { addLanguage, getCaptions, readCaption, removeLanguage, setCaptionSettings, writeCaption, MAX_CAPTION_BYTES } from './captions';
import { AttachmentStore, attachmentUpload } from './attachments';
import { Session, type ClientMsg } from './session';
import { makeAuth } from './auth';
import { makePreviewSecret, previewGuard, previewPathOk } from './previewGuard';
import { readManifestFile, readSubtitlesFile } from './projectFiles';
import { RenderManager, resolveStillFile, stillRelPath, type RenderMsg } from './render';
import { createProject, listProjects } from './projects';
import { ProjectHost, type ProjectContext } from './projectHost';
import { MAX_ASSET_BYTES, tooLargeMessage, addAsset, deleteAsset, listAssets, renameAsset, resolveAsset } from './assets';
import { readAudioTracks, saveAudioTracks, AUDIO_TRACKS_FILE } from './audioTracks';
import { listAllSkills, readSkill, addSkill, deleteSkill, setEnabled, skillPaths, type SkillScope } from './skills';
import { addServer, adoptProjectServers, deleteServer, listMasked, loadServers, setServerFlags, updateServer } from './mcp';
import { randomBytes } from 'node:crypto';
import { adoptProjectAuth, authStatus, handleCallback, signOut, startAuth } from './mcpOAuth';
import { lfsReady } from './lfs';
import { getSettings, getSettingsView, listLocalVoices, previewVoice, updateSettings } from './tts';
import { clearVoice, generateVoice, importVoice } from './voice';
import { ExportManager, exportInfo, type ExportMsg, type ExportOptions } from './export';
import { isLangCode } from '@studio/contract/src/captions';
import { commitPaths } from './git';
import { previewConfig } from '../vite.preview.config';

const here = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(here, '..');
const startProjectDir = path.resolve(studioDir, process.env.STUDIO_PROJECT ?? '../projects/escalator');
const NO_PROJECT = 'No project is open.';
const WS_UNAUTHORIZED = 4401;
const PORT = Number(process.env.STUDIO_PORT ?? 5179);
const PREVIEW_PORT = Number(process.env.STUDIO_PREVIEW_PORT ?? PORT + 1);
const HOST = process.env.STUDIO_HOST || '127.0.0.1';

async function main() {
  const previewSecret = makePreviewSecret();
  const auth = makeAuth(PORT);
  const attachments = new AttachmentStore();
  const app = express();
  app.use((req, res, next) => {
    auth.setCookieIfTokenGiven(req, res);
    if (req.path.startsWith('/api/') && !auth.checkApi(req)) { res.status(401).json({ error: 'unauthorized' }); return; }
    next();
  });
  const server = http.createServer(app);
  const broadcast = (m: unknown) => { const data = JSON.stringify(m); for (const c of wss.clients) if (c.readyState === 1) c.send(data); };
  const repoDir = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: studioDir, encoding: 'utf8' }).trim();
  const projectsDir = path.join(repoDir, 'projects');

  // The sandboxed preview: project code is bundled and run ONLY here, on its own origin (port). This server has
  // no auth, API or WebSocket of Studio; the shell frames it with sandbox="allow-scripts" (opaque origin).
  // Its Vite is recreated per open project on the same port and secret path.
  const previewApp = express();
  const previewServer = http.createServer(previewApp);
  let previewVite: ViteDevServer | null = null;
  let previewUpgradeBaseline: Function[] = [];
  const stopPreview = async () => {
    const v = previewVite;
    previewVite = null;
    if (!v) return; // nothing started: never touch the baseline listeners (incl. the secret-path upgrade filter)
    // Close the plugin container first: on a cold dependency cache, pending pre-transform requests otherwise wait
    // on the (already closed) dependency optimizer and v.close() never returns.
    await v.pluginContainer.close().catch(() => {});
    const closed = await Promise.race([v.close().then(() => true), new Promise<false>((r) => setTimeout(() => r(false), 10_000).unref())]);
    if (!closed) console.warn('Preview: Vite did not close within 10 s; continuing.');
    // Vite removes its HMR upgrade listener on close; make sure nothing of the old project's Vite stays attached.
    for (const l of previewServer.listeners('upgrade')) if (!previewUpgradeBaseline.includes(l)) previewServer.removeListener('upgrade', l as (...a: unknown[]) => void);
    if (previewServer.listenerCount('upgrade') !== previewUpgradeBaseline.length) console.warn('Preview: upgrade listeners did not return to their baseline.');
  };
  const startPreview = async (dir: string) => {
    await stopPreview();
    previewUpgradeBaseline = previewServer.listeners('upgrade');
    const c = previewConfig(dir, previewSecret);
    previewVite = await createVite({
      ...c,
      configFile: false,
      server: { ...c.server, middlewareMode: true, hmr: { server: previewServer } },
      appType: 'spa',
    });
  };

  const host: ProjectHost = new ProjectHost({
    repoDir,
    projectsDir,
    startPreview,
    stopPreview,
    broadcast,
    async makeContext(dir): Promise<ProjectContext> {
      let session: Session;
      const render = new RenderManager({
        projectDir: dir,
        send: (m: RenderMsg) => broadcast(m),
        externalBusy: () => (session.busy ? 'Claude is still working on a request.' : exporter.busyReason() ?? host.externalBusy()),
      });
      const exporter: ExportManager = new ExportManager({
        projectDir: dir,
        render,
        send: (m: ExportMsg) => broadcast(m),
        externalBusy: () => (session.busy ? 'Claude is still working on a request.' : host.externalBusy()),
      });
      // MCP servers live at the repo root now; fold in any older per-project config once.
      await adoptProjectServers(dir, repoDir).catch(() => {});
      await adoptProjectAuth(dir, repoDir).catch(() => {});
      // One session for all browser tabs: only one agent turn may run at a time.
      session = new Session({
        repoDir,
        projectDir: dir,
        runAgent,
        attachments,
        send: broadcast,
        viewFrame: async (frame, quality, scale) => {
          const r = await host.current()?.render.runAgentStill(frame, { quality, scale });
          if (!r) return { ok: false, error: 'No project is open.' };
          return r.ok ? r : { ok: false, error: r.busy ?? r.error ?? 'The still failed.' };
        },
        externalBusy: () => render.busyReason() ?? exporter.busyReason() ?? host.externalBusy(),
      });
      const watcher = watchProject({ dir, onChange: (paths) => broadcast({ type: 'files-changed', paths }) });
      return { name: path.basename(dir), dir, session, render, export: exporter, watcher };
    },
    async disposeContext(c) {
      c.watcher?.close();
      await c.session.handle({ type: 'cancel' }).catch(() => {});
      c.export?.cancel();
      await c.render.dispose();
    },
  });
  /** The open project, or null after answering 409 "No project is open.". */
  const needProject = (res: express.Response): ProjectContext | null => {
    const c = host.current();
    if (!c) res.status(409).json({ error: NO_PROJECT });
    return c;
  };

  app.get('/api/projects', async (_req, res) => res.json(await listProjects(projectsDir, host.current()?.name ?? null)));
  app.post('/api/project/open', express.json(), async (req, res) => {
    const r = await host.open(req.body?.name);
    if (r.ok) res.json(r); else res.status(409).json({ error: r.error });
  });
  app.post('/api/project/new', express.json(), async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    // Held as busy from create to open: no turn, undo, render, switch or asset change may run during npm install.
    const held = await host.hold('Studio is creating a project. Try again in a moment.', async (h) => {
      const made = await createProject({
        repoDir, projectsDir, templateDir: path.join(studioDir, 'templates/empty'), name, title,
        install: (cwd) => new Promise((resolve, reject) => {
          execFile('npm', ['install', '--no-audit', '--no-fund'], { cwd, maxBuffer: 64 * 1024 * 1024 }, (err, _out, stderr) =>
            err ? reject(new Error(String(stderr || err.message).trim().split('\n').slice(-5).join('\n'))) : resolve());
        }),
      });
      return made.ok ? h.open(name) : made;
    });
    const r = held.ok ? held.value : held;
    if (r.ok) res.json({ ok: true }); else res.status(409).json({ error: r.error });
  });
  app.post('/api/project/close', async (_req, res) => {
    const r = await host.close();
    if (r.ok) res.json(r); else res.status(409).json({ error: r.error });
  });

  // Assets live in <project>/public. Changes are refused while busy and committed only when Git LFS is set up
  // (binary installed AND `git lfs install` run; see lfsReady).
  const LFS_WARNING = 'Git LFS is not set up, so this change was saved but not committed. Install it with: sudo apt install git-lfs && git lfs install';
  /** Commits `paths`; a failure is returned as a warning string (the change itself is already saved). */
  const tryCommit = async (paths: string[], message: string): Promise<string | undefined> => {
    try { await commitPaths(repoDir, paths, message); }
    catch (e) { return `Saved, but the commit failed: ${e instanceof Error ? e.message : e}`; }
    return undefined;
  };
  const afterAssetChange = async (ctx: ProjectContext, message: string, path: string) => {
    broadcast({ type: 'assets-changed' });
    if (!(await lfsReady(repoDir))) return { ok: true, path, warning: LFS_WARNING };
    const warning = await tryCommit([`${ctx.dir}/public`], message);
    return { ok: true, path, ...(warning ? { warning } : {}) };
  };
  const assetError = (res: express.Response, e: unknown) => res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  /**
   * Runs an asset change of `ctx` held as busy (ProjectHost.hold) until it is saved and committed: no turn, undo,
   * render, switch or other asset change runs meanwhile. Answers 409 when busy or the open project changed.
   */
  const assetChange = async (res: express.Response, ctx: ProjectContext, fn: () => Promise<void>) => {
    try {
      const held = await host.hold('Studio is saving an asset change. Try again in a moment.', async () => {
        if (host.current() !== ctx) { res.status(409).json({ error: 'The open project changed. Try again.' }); return; }
        await fn();
      });
      if (!held.ok) res.status(409).json({ error: held.error });
    } catch (e) { if (!res.headersSent) assetError(res, e); }
  };
  app.get('/api/assets', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try { res.json(await listAssets(ctx.dir)); } catch (e) { assetError(res, e); }
  });
  app.get('/api/assets/file', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const file = await resolveAsset(ctx.dir, req.query.path);
    if (!file) { res.status(404).end(); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });
  app.post('/api/attachments', ...attachmentUpload(attachments));
  app.post('/api/assets', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const len = Number(req.headers['content-length']);
    if (Number.isFinite(len) && len > MAX_ASSET_BYTES) { res.setHeader('Connection', 'close'); res.status(413).json({ error: tooLargeMessage(MAX_ASSET_BYTES) }); return; }
    await assetChange(res, ctx, async () => {
      const r = await addAsset(ctx.dir, typeof req.query.name === 'string' ? req.query.name : '', req);
      if (!r.ok) {
        if (r.tooLarge) res.setHeader('Connection', 'close');
        res.status(r.tooLarge ? 413 : 400).json({ error: r.error });
        return;
      }
      res.json(await afterAssetChange(ctx, `studio: add asset ${r.path}`, r.path));
    });
  });
  app.post('/api/assets/rename', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await renameAsset(ctx.dir, String(req.body?.path ?? ''), String(req.body?.newName ?? ''));
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      res.json(await afterAssetChange(ctx, `studio: rename asset ${req.body.path} to ${r.path}`, r.path));
    });
  });
  // Video format: width/height in studio.json. Same held change + commit as assets (no Studio-Turn trailer).
  app.post('/api/format', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await setProjectFormat(ctx.dir, req.body?.width, req.body?.height);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      broadcast({ type: 'format-changed', width: r.width, height: r.height });
      const warning = await tryCommit([`${ctx.dir}/studio.json`], `studio: set video format to ${r.width}x${r.height}`);
      res.json({ ok: true, width: r.width, height: r.height, ...(warning ? { warning } : {}) });
    });
  });
  // Camera framing: `camera` in studio.json (null/{} resets). Same held change + commit as format (no Studio-Turn trailer).
  app.post('/api/camera', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await setProjectCamera(ctx.dir, req.body?.camera ?? null);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      const d = r.camera;
      const desc = d ? [d.distance !== undefined && `distance ${d.distance}`, d.fov !== undefined && `fov ${d.fov}`, d.heightOffset !== undefined && `height ${d.heightOffset}`, d.keys?.length && `${d.keys.length} keyframes`].filter(Boolean).join(', ') : 'reset to default';
      const warning = await tryCommit([`${ctx.dir}/studio.json`], `studio: set camera ${desc || 'reset to default'}`);
      res.json({ ok: true, camera: r.camera, ...(warning ? { warning } : {}) });
    });
  });
  // Story skeleton: role, purpose and energy of scenes in studio.json (never timing). Same held change + commit as camera.
  app.post('/api/story', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await setSceneStory(ctx.dir, req.body?.scenes);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      const warning = await tryCommit([`${ctx.dir}/studio.json`], 'studio: update story structure');
      res.json({ ok: true, scenes: r.scenes, warnings: r.warnings, ...(warning ? { warning } : {}) });
    });
  });
  // Captions: public/captions/<lang>.srt + studio.json `captions`. Same held change + commit as assets (no Studio-Turn trailer).
  app.get('/api/captions', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const r = await getCaptions(ctx.dir);
    if (r.ok) res.json(r.info); else res.status(500).json({ error: r.error });
  });
  app.get('/api/captions/:lang', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const format = req.query.format === 'vtt' ? 'vtt' : 'srt';
    const r = await readCaption(ctx.dir, req.params.lang, format);
    if (!r.ok) { res.status(r.status ?? 400).json({ error: r.error }); return; }
    if (req.query.download === '1') res.attachment(`${req.params.lang}.${format}`);
    res.type(format === 'vtt' ? 'text/vtt' : 'text/plain').send(r.text);
  });
  const captionChange = async (res: express.Response, ctx: ProjectContext, message: string, fn: () => Promise<{ ok: true; files: string[]; info: unknown } | { ok: false; error: string; status?: number }>) => {
    await assetChange(res, ctx, async () => {
      const r = await fn();
      if (!r.ok) { res.status(r.status ?? 400).json({ error: r.error }); return; }
      broadcast({ type: 'captions-changed' });
      const warning = await tryCommit(r.files, message);
      res.json({ ok: true, ...(r.info as object), ...(warning ? { warning } : {}) });
    });
  };
  app.put('/api/captions/:lang', express.json({ limit: MAX_CAPTION_BYTES + 4096 }), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const b = req.body ?? {};
    const text = typeof b.srt === 'string' ? b.srt : b.text;
    const format = b.format === 'vtt' ? 'vtt' : 'srt';
    await captionChange(res, ctx, `studio: update ${req.params.lang} captions`, () => writeCaption(ctx.dir, req.params.lang, text as string, format));
  });
  app.post('/api/captions/settings', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await captionChange(res, ctx, 'studio: update caption settings', () => setCaptionSettings(ctx.dir, { active: req.body?.active, burnIn: req.body?.burnIn }));
  });
  app.post('/api/captions', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const lang = String(req.body?.lang ?? '');
    const copyFrom = typeof req.body?.copyFrom === 'string' && req.body.copyFrom ? req.body.copyFrom : undefined;
    await captionChange(res, ctx, `studio: add ${lang} captions`, () => addLanguage(ctx.dir, lang, copyFrom));
  });
  app.delete('/api/captions/:lang', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await captionChange(res, ctx, `studio: remove ${req.params.lang} captions`, () => removeLanguage(ctx.dir, req.params.lang));
  });
  // MCP servers: one config for the whole repo (root), stored outside it (see mcp.ts). Held like asset changes; secrets are masked.
  app.get('/api/mcp', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try { res.json({ servers: await listWithAuth(repoDir) }); } catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  /** Masked servers; http/sse ones carry their OAuth sign-in status (never the tokens). */
  const listWithAuth = async (dir: string) => {
    const masked = await listMasked(dir);
    const real = await loadServers(dir);
    return Promise.all(masked.map(async (s) => {
      const r = real.find((x) => x.name === s.name);
      return r && r.type !== 'stdio' ? { ...s, auth: await authStatus(dir, r) } : s;
    }));
  };
  const mcpChange = async (res: express.Response, ctx: ProjectContext, fn: () => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>) => {
    await assetChange(res, ctx, async () => {
      const r = await fn();
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      res.json({ ok: true, server: r.value, servers: await listWithAuth(repoDir) });
    });
  };
  app.post('/api/mcp', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await mcpChange(res, ctx, () => addServer(repoDir, req.body));
  });
  app.put('/api/mcp/:name', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await mcpChange(res, ctx, () => updateServer(repoDir, req.params.name, req.body));
  });
  app.post('/api/mcp/:name/flags', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await mcpChange(res, ctx, () => setServerFlags(repoDir, req.params.name, { enabled: req.body?.enabled, trusted: req.body?.trusted }));
  });
  // OAuth sign-in for http/sse servers. Tokens stay on the server (mcpOAuth.ts).
  const remoteServer = async (dir: string, name: string) => {
    const s = (await loadServers(dir)).find((x) => x.name === name);
    return s && s.type !== 'stdio' ? s : null;
  };
  app.post('/api/mcp/:name/auth', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try {
      const s = await remoteServer(repoDir, req.params.name);
      if (!s) { res.status(400).json({ error: 'Sign-in only applies to http and sse servers.' }); return; }
      // checkApi already limited Host to localhost/127.0.0.1 on our port, so the callback returns to the same origin.
      res.json(await startAuth(repoDir, s, `http://${req.headers.host}/mcp/oauth/callback`));
    } catch (e) { res.status(502).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.delete('/api/mcp/:name/auth', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try {
      await signOut(repoDir, req.params.name);
      res.json({ ok: true, servers: await listWithAuth(repoDir) });
    } catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.delete('/api/mcp/:name', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await mcpChange(res, ctx, () => deleteServer(repoDir, req.params.name));
  });
  // OAuth redirect target: a top-level navigation from the provider, so it carries no Studio token/origin and is
  // deliberately outside /api. It is authenticated solely by the single-use, unguessable, expiring `state`.
  app.get('/mcp/oauth/callback', async (req, res) => {
    const nonce = randomBytes(16).toString('base64');
    const r = await handleCallback(req.query, nonce);
    res.status(r.status)
      .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'` })
      .type('html').send(r.html);
  });
  app.post('/api/assets/delete', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await deleteAsset(ctx.dir, String(req.body?.path ?? ''));
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      res.json(await afterAssetChange(ctx, `studio: delete asset ${r.path}`, r.path));
    });
  });

  // audio-tracks.json: read/written as data. Saved as a held (busy) change and committed without a Studio-Turn
  // trailer (it is not media, so LFS is not needed). The preview picks the file up through its own Vite HMR.
  app.get('/api/audio-tracks', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try { res.json(await readAudioTracks(ctx.dir)); } catch (e) { assetError(res, e); }
  });
  app.put('/api/audio-tracks', express.json({ limit: '2mb' }), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    await assetChange(res, ctx, async () => {
      const r = await saveAudioTracks(ctx.dir, req.body);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      let warning: string | undefined;
      try { await commitPaths(repoDir, [`${ctx.dir}/${AUDIO_TRACKS_FILE}`], 'studio: update audio tracks'); }
      catch (e) { warning = `Saved, but the commit failed: ${e instanceof Error ? e.message : e}`; }
      res.json({ ok: true, ...(warning ? { warning } : {}) });
    });
  });

  // Generated caption voice-over: TTS settings are per user (secrets masked); generation/import are one held change that
  // writes public/audio/voice-*, updates audio-tracks.json and commits both (no Studio-Turn trailer).
  app.get('/api/tts/settings', async (_req, res) => {
    try { res.json(await getSettingsView()); } catch (e) { assetError(res, e); }
  });
  app.put('/api/tts/settings', express.json(), async (req, res) => {
    try {
      const r = await updateSettings(req.body);
      if (r.ok) res.json(r.settings); else res.status(400).json({ error: r.error });
    } catch (e) { assetError(res, e); }
  });
  // Sample playback for the settings dialog: synthesized in memory and streamed back, never written to the project.
  app.post('/api/tts/preview', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const r = await previewVoice(req.body);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      res.set('content-type', r.synth.ext === 'mp3' ? 'audio/mpeg' : 'audio/wav').set('cache-control', 'no-store').send(r.synth.data);
    } catch (e) { assetError(res, e); }
  });
  app.get('/api/tts/voices', async (_req, res) => {
    try { res.json({ platform: process.platform, voices: await listLocalVoices() }); } catch (e) { assetError(res, e); }
  });
  const commitVoice = async (ctx: ProjectContext, lang: string, action = 'generate'): Promise<string | undefined> => {
    broadcast({ type: 'assets-changed' });
    broadcast({ type: 'audio-tracks-changed' });
    if (!(await lfsReady(repoDir))) return LFS_WARNING;
    try { await commitPaths(repoDir, [`${ctx.dir}/public`, `${ctx.dir}/${AUDIO_TRACKS_FILE}`], `studio: ${action} caption voice (${lang})`); }
    catch (e) { return `Saved, but the commit failed: ${e instanceof Error ? e.message : e}`; }
    return undefined;
  };
  app.post('/api/captions/:lang/voice', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const lang = req.params.lang;
    if (!isLangCode(lang)) { res.status(400).json({ error: 'Invalid language code.' }); return; }
    const c = req.body?.cues;
    if (c !== 'missing' && c !== 'all' && !(Array.isArray(c) && c.length > 0 && c.length <= 5000 && c.every((n: unknown) => Number.isInteger(n)))) {
      res.status(400).json({ error: 'cues must be "missing", "all" or a list of cue numbers.' }); return;
    }
    await assetChange(res, ctx, async () => {
      const r = await generateVoice(ctx.dir, lang, c, await getSettings());
      if (!r.ok) { res.status(r.status ?? 400).json({ error: r.error }); return; }
      const warning = r.generated ? await commitVoice(ctx, lang) : undefined;
      res.json({ ok: true, generated: r.generated, ...(r.error ? { error: r.error } : {}), ...(warning ? { warning } : {}) });
    });
  });
  // Removes every voice clip of the language and deletes the generated files; the voice track itself stays.
  app.delete('/api/captions/:lang/voice', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const lang = req.params.lang;
    if (!isLangCode(lang)) { res.status(400).json({ error: 'Invalid language code.' }); return; }
    await assetChange(res, ctx, async () => {
      const r = await clearVoice(ctx.dir, lang);
      if (!r.ok) { res.status(r.status ?? 400).json({ error: r.error }); return; }
      const warning = r.removed ? await commitVoice(ctx, lang, 'clear') : undefined;
      res.json({ ok: true, removed: r.removed, ...(warning ? { warning } : {}) });
    });
  });
  app.post('/api/captions/:lang/voice/import', async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const lang = req.params.lang;
    if (!isLangCode(lang)) { res.status(400).json({ error: 'Invalid language code.' }); return; }
    const len = Number(req.headers['content-length']);
    if (Number.isFinite(len) && len > MAX_ASSET_BYTES) { res.setHeader('Connection', 'close'); res.status(413).json({ error: tooLargeMessage(MAX_ASSET_BYTES) }); return; }
    if (typeof req.query.cue !== 'string' || req.query.cue.trim() === '') { res.status(400).json({ error: 'The caption cue is missing.' }); return; }
    await assetChange(res, ctx, async () => {
      const r = await importVoice(ctx.dir, lang, Number(req.query.cue), typeof req.query.name === 'string' ? req.query.name : '', Number(req.query.seconds), req);
      if (!r.ok) {
        if (r.tooLarge) res.setHeader('Connection', 'close');
        res.status(r.status ?? 400).json({ error: r.error });
        return;
      }
      const warning = await commitVoice(ctx, lang, 'import');
      res.json({ ok: true, path: r.path, ...(warning ? { warning } : {}) });
    });
  });

  // Skills: project skills in <project>/.studio/skills/<name>/SKILL.md (+ .studio/skills.json), global skills (shared by
  // every project) in <repo>/.studio/skills. `?scope=global` picks the global set. Same held change + commit as assets.
  const skillScope = (req: express.Request): SkillScope => (req.query.scope === 'global' ? 'global' : 'project');
  const skillChange = async (req: express.Request, res: express.Response, action: string, name: string, fn: (dir: string) => Promise<{ ok: true } | { ok: false; error: string }>) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const scope = skillScope(req);
    const dir = scope === 'global' ? repoDir : ctx.dir;
    await assetChange(res, ctx, async () => {
      const r = await fn(dir);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      broadcast({ type: 'skills-changed' });
      let warning: string | undefined;
      try { await commitPaths(repoDir, skillPaths(dir), `studio: ${scope === 'global' ? 'global ' : ''}skill ${action} ${name}`); }
      catch (e) { warning = `Saved, but the commit failed: ${e instanceof Error ? e.message : e}`; }
      res.json({ ok: true, ...(warning ? { warning } : {}) });
    });
  };
  app.get('/api/skills', async (_req, res) => {
    try { res.json(await listAllSkills(host.current()?.dir ?? null, repoDir)); } catch (e) { assetError(res, e); }
  });
  app.get('/api/skills/:name', async (req, res) => {
    let dir = repoDir;
    if (skillScope(req) === 'project') {
      const ctx = needProject(res);
      if (!ctx) return;
      dir = ctx.dir;
    }
    try {
      const content = await readSkill(dir, req.params.name);
      if (content === null) res.status(404).json({ error: 'Skill not found.' }); else res.json({ name: req.params.name, content });
    } catch (e) { assetError(res, e); }
  });
  app.post('/api/skills', express.json({ limit: '256kb' }), async (req, res) => {
    const name = req.body?.name;
    await skillChange(req, res, 'add', String(name), (dir) => addSkill(dir, name, req.body?.content, req.body?.overwrite === true));
  });
  app.post('/api/skills/:name/enabled', express.json(), async (req, res) => {
    const on = req.body?.enabled === true;
    await skillChange(req, res, on ? 'enable' : 'disable', req.params.name, (dir) => setEnabled(dir, req.params.name, on));
  });
  app.post('/api/skills/:name/delete', async (req, res) => {
    await skillChange(req, res, 'delete', req.params.name, (dir) => deleteSkill(dir, req.params.name));
  });

  app.post('/api/render', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try {
      const frames = typeof req.body?.frames === 'string' ? req.body.frames : undefined;
      const r = await ctx.render.startRender({ frames });
      if (!r.ok) { broadcast({ type: 'busy', message: r.busy, working: ctx.session.busy }); res.status(409).json({ error: r.busy }); return; }
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.get('/api/export/info', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    res.json(await exportInfo(ctx.dir));
  });
  app.post('/api/export', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx?.export) return;
    const b = req.body ?? {};
    const opts: ExportOptions = { captions: b.captions === true, voice: b.voice === true, video: b.video === true, includeAudio: b.includeAudio === true, rerender: b.rerender === true };
    const r = await ctx.export.start(opts);
    if (!r.ok) { res.status(409).json({ error: r.busy }); return; }
    res.json({ ok: true });
  });
  app.post('/api/still', express.json(), async (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const frame = req.body?.frame;
    if (!Number.isInteger(frame) || frame < 0) { res.status(400).json({ error: 'Invalid frame.' }); return; }
    const r = await ctx.render.runStill(frame);
    if (r.ok) res.json({ url: `/api/still-file?path=${encodeURIComponent(stillRelPath(frame))}&t=${Date.now()}` });
    else if (r.busy) res.status(409).json({ error: r.busy });
    else res.status(500).json({ error: r.error });
  });
  app.get('/api/still-file', (req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const file = resolveStillFile(ctx.dir, req.query.path);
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

  // studio.json and the SRT are read as files: project modules are never evaluated in this process.
  app.get('/api/manifest', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    try { res.json(await readManifestFile(ctx.dir)); }
    catch (e) { res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.get('/api/subtitles', async (_req, res) => {
    const ctx = needProject(res);
    if (!ctx) return;
    const info = await getCaptions(ctx.dir);
    const lang = info.ok ? (info.info.active ?? info.info.languages[0]) : undefined;
    const cap = lang ? await readCaption(ctx.dir, lang) : null;
    const srt = cap?.ok ? cap.text : await readSubtitlesFile(ctx.dir);
    if (srt === null) { res.status(404).end(); return; }
    res.type('text/plain').send(srt);
  });

  // Versions are read from package.json files as data (never imported); Remotion is resolved like the project would.
  const readVersion = async (file: string): Promise<string | null> => {
    try { const v = JSON.parse(await readFile(file, 'utf8')).version; return typeof v === 'string' ? v : null; } catch { return null; }
  };
  app.get('/api/about', async (_req, res) => {
    const ctx = host.current();
    const studio = await readVersion(path.join(studioDir, 'package.json'));
    let remotion: string | null = null;
    for (const dir of [ctx?.dir, studioDir, repoDir]) {
      if (!dir || remotion) continue;
      remotion = await readVersion(path.join(dir, 'node_modules/remotion/package.json'));
    }
    res.json({ studio, remotion, project: ctx?.name ?? null, projectPath: ctx?.dir ?? null });
  });

  app.get('/api/config', (_req, res) => res.json({ previewOrigin: `http://127.0.0.1:${PREVIEW_PORT}/${previewSecret}/`, project: host.current()?.name ?? null }));

  app.use(vite.middlewares);

  previewApp.use(previewGuard(previewSecret)); // 404 for anything outside /<secret>/ (incl. /@fs, /__open-in-editor)
  // Runs before Vite's own upgrade handler: HMR sockets outside the prefix are dropped.
  previewServer.prependListener('upgrade', (req, socket) => { if (!previewPathOk(req.url ?? '', previewSecret)) socket.destroy(); });
  previewApp.use((req, res, next) => (previewVite ? previewVite.middlewares(req, res, next) : res.status(503).end()));

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/ws')) return; // Vite HMR upgrades are handled by Vite itself
    if (!auth.checkOrigin(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    // Same-origin page with a missing/stale token: accept, then close with 4401 so the UI can say what to do
    // (a plain 403 looks like "Connecting…" forever). Nothing is sent to an unauthenticated socket.
    if (!auth.checkUpgrade(req)) { wss.handleUpgrade(req, socket, head, (ws) => ws.close(WS_UNAUTHORIZED, 'unauthorized')); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    ws.on('error', () => ws.terminate()); // a malformed frame must not become an uncaught 'error' event
    const ctx = host.current();
    ws.send(JSON.stringify({ type: 'hello' }));
    for (const m of ctx?.session.hello() ?? []) ws.send(JSON.stringify(m)); // history before state: state re-adds pending approvals
    ws.send(JSON.stringify(ctx?.session.state() ?? { type: 'state', working: false, pendingApprovals: [] }));
    ws.send(JSON.stringify(ctx?.render.state() ?? { type: 'render-state', running: null, done: 0, total: 0 }));
    if (ctx?.export) ws.send(JSON.stringify(ctx.export.state()));
    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      const reply = (m: unknown) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
      const c = host.current();
      if ((msg as { type?: string })?.type === 'cancel-render') { c?.export?.cancel(); c?.render.cancel(); return; }
      if (!c) { if (msg?.type === 'ask' || msg?.type === 'undo') reply({ type: 'error', message: NO_PROJECT }); return; }
      c.session.handle(msg, reply).catch((e) => console.error(e));
    });
  });

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    host.dispose();
    const ctx = host.current();
    ctx?.session.handle({ type: 'cancel' }).catch(() => {});
    await ctx?.render.dispose();
    await Promise.allSettled([vite.close(), stopPreview()]);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', () => host.current()?.render.killNow());

  // Startup honours STUDIO_PROJECT (default projects/escalator); it must be a folder directly under projects/.
  const first = path.dirname(startProjectDir) === projectsDir
    ? await host.open(path.basename(startProjectDir))
    : { ok: false as const, error: `${startProjectDir} is not a folder directly under ${projectsDir}.` };
  if (!first.ok) console.error(`Could not open the start project: ${first.error}`);

  previewServer.listen(PREVIEW_PORT, HOST);
  server.listen(PORT, HOST, () => console.log(`Studio: open ${auth.url}\nProject: ${host.current()?.dir ?? '(none)'}\nSandboxed preview on http://127.0.0.1:${PREVIEW_PORT} (separate origin, secret path, framed by Studio)`));
}

main().catch((e) => { console.error(e); process.exit(1); });
