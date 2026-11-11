// Headless check: node studio/scripts/verify-preview.mjs  (server must be running)
import { chromium } from 'playwright-core';
const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const SOFT_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...(process.env.SOFTWARE ? SOFT_ARGS : GPU_ARGS)] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', (m) => console.log('[page]', m.type(), m.text().slice(0, 200)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5179');
await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
const frame = Number(process.env.FRAME ?? 4590);
await page.evaluate((f) => window.__studioPlayer.seekTo(f), frame);
await page.waitForTimeout(Number(process.env.WAIT ?? 8000));
await page.screenshot({ path: new URL('../out/s1-preview.png', import.meta.url).pathname });
console.log('stored frame', await page.evaluate(() => sessionStorage.getItem('studio.frame')));
if (process.env.FPS) {
  const n = await page.evaluate(() => new Promise((res) => {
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
