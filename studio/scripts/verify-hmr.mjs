// Seek to 02:33, edit a colour in the project, expect the frame to survive HMR; edit is reverted by the caller.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const file = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto('http://localhost:5179');
await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
await page.evaluate(() => window.__studioPlayer.seekTo(4590));
await page.waitForTimeout(3000);
const orig = fs.readFileSync(file, 'utf8');
try {
  fs.writeFileSync(file, orig.replace('"#ffb03b"', '"#ff0000"'));
  await page.waitForTimeout(6000);
  console.log('after HMR: frame', await page.evaluate(() => window.__studioPlayer.getCurrentFrame()), 'time text:', await page.textContent('.time'));
  await page.screenshot({ path: new URL('../out/s1-hmr.png', import.meta.url).pathname });
  fs.writeFileSync(file, orig);
  await page.waitForTimeout(3000);
  await page.reload();
  await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  console.log('after reload: frame', await page.evaluate(() => window.__studioPlayer.getCurrentFrame()));
} finally { fs.writeFileSync(file, orig); await b.close(); }
