// Usage: URL=<shell url with ?token=> FRAME=<n> node verify-hmr.mjs <file> <search> <replace>
// Seeks to FRAME, edits <file> (search -> replace), expects the frame to survive HMR and reload; reverts the file.
// Set BREAK=1 to replace with a syntax error instead and check the Vite error overlay, then fix and check the frame.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [file, search, replace] = process.argv.slice(2);
const frame = Number(process.env.FRAME ?? 100);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
const cur = () => page.evaluate(() => window.__studioPlayer?.getCurrentFrame());
// The project runs in the sandboxed preview iframe, so HMR and the Vite error overlay live there.
const overlay = () => (page.frames().find((f) => f !== page.mainFrame()))?.evaluate(() => !!document.querySelector('vite-error-overlay'));
const u = new URL(process.env.URL ?? 'http://localhost:5179/'); u.searchParams.set('debug', '1');
await page.goto(u.href);
await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
await page.evaluate((f) => window.__studioPlayer.seekTo(f), frame);
await page.waitForTimeout(3000);
const orig = fs.readFileSync(file, 'utf8');
if (!orig.includes(search)) throw new Error('search string not found in ' + file);
try {
  if (process.env.BREAK) {
    fs.writeFileSync(file, orig.replace(search, replace + ' ((( '));
    await page.waitForTimeout(5000);
    console.log('broken: overlay visible =', await overlay());
    await page.screenshot({ path: new URL('../out/s1-error.png', import.meta.url).pathname });
    fs.writeFileSync(file, orig);
    await page.waitForTimeout(6000);
    console.log('fixed: overlay visible =', await overlay(), 'frame', await cur(), frame === await cur() ? 'OK' : 'FAIL');
  } else {
    fs.writeFileSync(file, orig.replace(search, replace));
    await page.waitForTimeout(6000);
    console.log('after HMR: frame', await cur(), await cur() === frame ? 'OK' : 'FAIL');
    fs.writeFileSync(file, orig);
    await page.waitForTimeout(3000);
  }
  await page.reload();
  await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  console.log('after reload: frame', await cur(), await cur() === frame ? 'OK' : 'FAIL');
} finally { fs.writeFileSync(file, orig); await b.close(); }
