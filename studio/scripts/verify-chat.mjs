// Headless check of the chat footer (undo -> "Undone"), debug hooks and read-only grep w/o approval.
// Server must be running. Env: URL (token url), PROMPT. Writes studio/out/s7-chat.png.
import { chromium } from 'playwright-core';
const u = new URL(process.env.URL ?? 'http://localhost:5179');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  // 1) without debug=1 the hooks must not exist
  const p0 = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p0.goto(u.href); await p0.waitForSelector('.chat-panel'); await p0.waitForTimeout(4000);
  console.log('hooks without debug:', await p0.evaluate(() => [typeof window.__studioPlayer, typeof window.__studioRemountPreview]));
  await p0.close();
  u.searchParams.set('debug', '1');
  const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(u.href);
  await page.waitForFunction(() => window.__studioPlayer && window.__studioRemountPreview, null, { timeout: 60000 });
  console.log('hooks with debug: ok');
  await page.fill('.chat-input textarea', process.env.PROMPT ?? 'Run the Bash command `grep -rn "brake" src` once, then make the brake housing slightly darker.');
  await page.click('.chat-input button.on');
  const approvals = [];
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline && !(await page.$('.turn-end'))) {
    for (const btn of await page.$$('.approval .row button.on')) {
      const card = await btn.evaluateHandle((e) => e.closest('.approval'));
      approvals.push(await card.evaluate((e) => e.querySelector('code').textContent));
      await btn.click();
    }
    await page.waitForTimeout(500);
  }
  console.log('tool lines:', await page.$$eval('.tool-line', (e) => e.map((x) => x.textContent)));
  console.log('approval cards:', approvals);
  console.log('footer:', await page.$eval('.turn-end', (e) => e.textContent));
  const box = await (await page.$('.turn-end')).boundingBox();
  console.log('footer box', box);
  await page.click('.turn-end button');
  await page.waitForFunction(() => document.querySelector('.turn-end button')?.textContent === 'Undone', null, { timeout: 60000 });
  console.log('button after undo:', await page.$eval('.turn-end button', (e) => `${e.textContent} disabled=${e.disabled}`));
  await page.screenshot({ path: new URL('../out/s7-chat.png', import.meta.url).pathname });
} finally { await b.close(); }
