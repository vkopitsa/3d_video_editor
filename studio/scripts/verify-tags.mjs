// Headless check (URL should include ?token=... printed by the server) of click-to-tag (server must be running). Env: URL, CLICK2 (second pick, e.g. a step instance), FRAME (default 4590), CLICK="x,y" (page coords), SCAN=1 to grid-scan the stage.
import { chromium } from 'playwright-core';
const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...GPU_ARGS] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(((u) => (u.searchParams.set('debug', '1'), u.href))(new URL(process.env.URL ?? 'http://localhost:5179')));
await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
await page.evaluate((f) => window.__studioPlayer.seekTo(f), Number(process.env.FRAME ?? 4590));
await page.waitForTimeout(8000);
const chips = () => page.$$eval('.chat-input .chip', (els) => els.map((e) => e.textContent.replace('×', '').trim()));
const clear = async () => { for (let n = (await chips()).length; n > 0; n--) await page.click('.chat-input .chip button >> nth=0'); };
const out = (n) => new URL(`../out/${n}.png`, import.meta.url).pathname;
const stage = await (await page.$('.preview-stage')).boundingBox();

if (process.env.SCAN) {
  for (let fy = 0.2; fy < 0.9; fy += 0.1) for (let fx = 0.2; fx < 0.9; fx += 0.1) {
    const x = stage.x + stage.width * fx, y = stage.y + stage.height * fy;
    await page.mouse.move(x, y); await page.waitForTimeout(100);
    const tip = await page.$eval('.hover-tip', (e) => (e.style.display === 'block' ? e.textContent : ''));
    await page.mouse.click(x, y); await page.waitForTimeout(150);
    const c = await chips();
    if (c.length) { console.log('hit', Math.round(x), Math.round(y), c, 'tip:', tip); await clear(); }
  }
}
const results = {};
if (process.env.CLICK) {
  const [x, y] = process.env.CLICK.split(',').map(Number);
  await page.mouse.move(x, y); await page.waitForTimeout(300);
  results.tip = await page.$eval('.hover-tip', (e) => e.textContent + '|' + e.style.display);
  await page.screenshot({ path: out('s4-hover') });
  await page.mouse.click(x, y); await page.waitForTimeout(300);
  results.a = await chips(); await clear();
}
// (b) scene clip
await page.click('.tl-clip:has-text("rive")'); results.b = await chips(); await clear();
// (c) range drag on the ruler
const r = await (await page.$('.tl-ruler')).boundingBox();
await page.mouse.move(r.x + 100, r.y + 10); await page.mouse.down(); await page.mouse.move(r.x + 200, r.y + 10, { steps: 5 }); await page.mouse.up();
results.c = await chips();
await page.waitForTimeout(200);
await page.screenshot({ path: out('s4-range') }); await clear();
// (d) empty background (corner of the stage)
await page.mouse.click(stage.x + stage.width * 0.93, stage.y + stage.height * 0.8); await page.mouse.move(stage.x + stage.width * 0.95, stage.y + stage.height * 0.7); await page.waitForTimeout(300);
results.d = await chips();
// (e) layer click
await page.click('.layer >> nth=3'); results.e = await chips();
await page.click('.tl-clip:has-text("rive")');
await page.mouse.move(r.x + 300, r.y + 10); await page.mouse.down(); await page.mouse.move(r.x + 380, r.y + 10, { steps: 5 }); await page.mouse.up();
if (process.env.CLICK) { const [x, y] = process.env.CLICK.split(',').map(Number); await page.mouse.click(x, y); await page.waitForTimeout(300); }
if (process.env.CLICK2) { const [x, y] = process.env.CLICK2.split(',').map(Number); await page.mouse.click(x, y); await page.waitForTimeout(300); }
await page.screenshot({ path: out('s4-tags') });
console.log(JSON.stringify(results), 'final chips', await chips(), 'pageerrors', errors);
await b.close();
