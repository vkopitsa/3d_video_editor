// C1 proof, headless (server must be running). Env: URL (shell URL WITH ?token=...), FRAME (default 4590).
// Checks:
//   1. a click inside the sandboxed preview iframe produces a part chip in the shell (postMessage bridge works);
//   2. code running INSIDE the iframe cannot read the token/cookie/storage, cannot fetch /api/manifest (even when
//      handed the real token), cannot open the Studio WebSocket, and cannot reach the parent's DOM;
//   3. server side: the same requests made with Origin "null" / the preview origin are refused although the token is valid.
import { chromium } from 'playwright-core';
import WebSocket from 'ws';

const shell = new URL(process.env.URL ?? 'http://localhost:5179/?token=devtok');
const token = shell.searchParams.get('token');
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`); if (!ok) failed++; };

const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...GPU_ARGS] });
try {
  const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
  shell.searchParams.set('debug', '1');
  await page.goto(shell.href);
  await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 90000 });
  await page.evaluate((f) => window.__studioPlayer.seekTo(f), Number(process.env.FRAME ?? 4590));
  await page.waitForTimeout(8000);

  // --- 1. click in the iframe -> chip -------------------------------------------------------------------
  const frameEl = await page.$('iframe.preview-frame');
  check('preview is an iframe with sandbox="allow-scripts" only', (await frameEl.getAttribute('sandbox')) === 'allow-scripts');
  const inner = page.frames().find((f) => f !== page.mainFrame());
  const box = await frameEl.boundingBox();
  const chips = () => page.$$eval('.chat-input .chip', (els) => els.map((e) => e.textContent.replace('×', '').trim()));
  let hit = [];
  for (let fy = 0.3; fy < 0.9 && !hit.length; fy += 0.1) for (let fx = 0.3; fx < 0.9 && !hit.length; fx += 0.1) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(200);
    hit = await chips();
  }
  check('click inside the iframe produced a chip', hit.length > 0, JSON.stringify(hit));

  // --- 2. what iframe code can and cannot do ----------------------------------------------------------------
  const probe = await inner.evaluate(async ({ shellOrigin, token }) => {
    const r = {};
    r.origin = window.origin; // the effective origin ("null" when sandboxed), unlike location.origin
    try { r.cookie = document.cookie; } catch (e) { r.cookie = `throws ${e.name}`; }
    try { r.sessionStorage = sessionStorage.getItem('studio.token'); } catch (e) { r.sessionStorage = `throws ${e.name}`; }
    try { r.parentStorage = window.parent.sessionStorage.getItem('studio.token'); } catch (e) { r.parentStorage = `throws ${e.name}`; }
    try { r.parentDom = window.parent.document.title; } catch (e) { r.parentDom = `throws ${e.name}`; }
    const tryFetch = async (init) => {
      try { const res = await fetch(`${shellOrigin}/api/manifest`, init); return { status: res.status, text: (await res.text()).slice(0, 40) }; }
      catch (e) { return { rejected: e.name }; }
    };
    r.fetchPlain = await tryFetch({});
    r.fetchWithCredsAndToken = await tryFetch({ credentials: 'include', headers: { 'x-studio-token': token } });
    r.fetchNoCors = await tryFetch({ mode: 'no-cors', credentials: 'include', headers: {} });
    r.ws = await new Promise((resolve) => {
      let opened = false;
      const ws = new WebSocket(`${shellOrigin.replace('http', 'ws')}/ws?token=${token}`);
      ws.onopen = () => { opened = true; };
      ws.onclose = (e) => resolve({ opened, code: e.code });
      ws.onerror = () => {};
      setTimeout(() => resolve({ opened, code: 'timeout' }), 5000);
    });
    return r;
  }, { shellOrigin: shell.origin, token });
  console.log('iframe probe:', JSON.stringify(probe));
  check('iframe origin is opaque ("null")', probe.origin === 'null');
  check('iframe cannot read any cookie', probe.cookie === '' || /throws/.test(probe.cookie), probe.cookie);
  check('iframe cannot read sessionStorage / the parent\'s storage or DOM', /throws/.test(probe.sessionStorage) && /throws/.test(probe.parentStorage) && /throws/.test(probe.parentDom));
  check('fetch /api/manifest from the iframe is rejected (CORS)', probe.fetchPlain.rejected && probe.fetchWithCredsAndToken.rejected, JSON.stringify([probe.fetchPlain, probe.fetchWithCredsAndToken]));
  check('no-cors fetch yields an unreadable response, not data', probe.fetchNoCors.rejected || (probe.fetchNoCors.status === 0 && probe.fetchNoCors.text === ''), JSON.stringify(probe.fetchNoCors));
  check('Studio WebSocket cannot be opened from the iframe', probe.ws.opened === false, JSON.stringify(probe.ws));

  // --- 2b. the preview port serves ONLY under its secret prefix (a website must not be able to read the repo) ---
  const secretUrl = new URL(inner.url());
  const noPrefix = ['/main.tsx', '/@fs/etc/hostname', '/__open-in-editor?file=/etc/hostname', '/@vite/client', '/'];
  const fromIframe = await inner.evaluate(async ({ origin, paths }) => {
    const out = {};
    for (const p of paths) { try { out[p] = (await fetch(origin + p)).status; } catch (e) { out[p] = e.name; } }
    return out;
  }, { origin: secretUrl.origin, paths: noPrefix });
  check('iframe fetches on the preview port WITHOUT the secret prefix fail', Object.values(fromIframe).every((v) => v === 'TypeError'), JSON.stringify(fromIframe));
  for (const p of noPrefix) {
    const r = await fetch(secretUrl.origin + p, { headers: { origin: 'null' } });
    check(`preview ${p} without prefix -> 404, no CORS header`, r.status === 404 && r.headers.get('access-control-allow-origin') === null, String(r.status));
  }
  const wsNo = await new Promise((resolve) => {
    const ws = new WebSocket(secretUrl.origin.replace('http', 'ws') + '/', 'vite-hmr', { headers: { origin: 'null' } });
    ws.on('open', () => resolve('open')); ws.on('unexpected-response', (_q, r) => resolve(`http ${r.statusCode}`)); ws.on('error', () => resolve('error'));
  });
  check('preview HMR socket outside the prefix is refused', wsNo !== 'open', wsNo);
  const okFile = await fetch(secretUrl.origin + secretUrl.pathname, { headers: { origin: 'null' } });
  check('control: the prefixed page is served', okFile.status === 200, String(okFile.status));

  // --- 3. server side, with the REAL token and cookie, Origin spoofed as the iframe would send it ---------------
  for (const origin of ['null', 'http://127.0.0.1:' + (Number(shell.port) + 1)]) {
    const res = await fetch(`${shell.origin}/api/manifest`, { headers: { origin, 'x-studio-token': token, cookie: `studio_token=${token}` } });
    check(`/api/manifest with valid token but Origin ${origin} -> 401`, res.status === 401, String(res.status));
    const ok = await new Promise((resolve) => {
      const ws = new WebSocket(`${shell.origin.replace('http', 'ws')}/ws?token=${token}`, { headers: { origin } });
      ws.on('open', () => resolve('open')); ws.on('unexpected-response', (_q, r) => resolve(`http ${r.statusCode}`)); ws.on('error', () => resolve('error'));
    });
    check(`/ws with valid token but Origin ${origin} refused`, ok !== 'open', ok);
  }
  const good = await fetch(`${shell.origin}/api/manifest`, { headers: { 'x-studio-token': token } });
  check('control: the same request from the shell (no foreign Origin) works', good.status === 200, String(good.status));
} finally { await b.close(); }
process.exit(failed ? 1 : 0);
