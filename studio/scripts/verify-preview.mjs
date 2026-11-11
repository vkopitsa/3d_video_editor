// Headless check (server must be running; URL must carry ?token=...). The Player is in a sandboxed iframe on another port;
// window.__studioPlayer in the shell is a bridge proxy (seekTo/getCurrentFrame). Env: FRAME (default 0), WAIT ms, FPS=1, RELOAD=1, REMOUNT=1, SOFTWARE=1, URL.
import { chromium } from 'playwright-core';
const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const SOFT_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...(process.env.SOFTWARE ? SOFT_ARGS : GPU_ARGS)] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(((u) => (u.searchParams.set('debug', '1'), u.href))(new URL(process.env.URL ?? 'http://localhost:5179')));
await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
const frame = Number(process.env.FRAME ?? 0);
await page.evaluate((f) => window.__studioPlayer.seekTo(f), frame);
await page.waitForTimeout(Number(process.env.WAIT ?? 8000));
await page.screenshot({ path: new URL('../out/s1-preview.png', import.meta.url).pathname });
console.log('stored frame', await page.evaluate(() => sessionStorage.getItem('studio.frame')));
if (process.env.REMOUNT) {
  await page.evaluate(() => window.__studioRemountPreview());
  await page.waitForTimeout(3000);
  const f = await page.evaluate(() => window.__studioPlayer.getCurrentFrame());
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('studio.frame') ?? 'null')?.frame); // { project, frame }
  console.log('after Preview-only remount: frame', f, 'stored', s, f === frame && Number(s) === frame ? 'OK' : 'FAIL');
}
if (process.env.FPS) {
  // The Player lives in the sandboxed iframe: measure inside it.
  const inner = page.frames().find((f) => f !== page.mainFrame());
  const n = await inner.evaluate(() => new Promise((res) => {
    const p = window.__studioPlayer; let c = 0;
    const h = () => c++; p.addEventListener('frameupdate', h); p.play();
    setTimeout(() => { p.pause(); p.removeEventListener('frameupdate', h); res(c); }, 5000);
  }));
  console.log('frameupdates in 5s:', n, 'fps', n / 5);
}
if (process.env.RELOAD) {
  await page.reload();
  await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  console.log('after reload frame', await page.evaluate(() => window.__studioPlayer.getCurrentFrame()));
}
await b.close();
