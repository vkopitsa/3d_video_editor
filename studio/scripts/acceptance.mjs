// End-to-end acceptance of Studio in headless Chrome (server must be running).
// Usage: node scripts/acceptance.mjs --url <token url> --repo <git repo root> --src <project src dir, repo-relative>
//          --frame 4590 --part-label "<chip text>" --click x,y --scene "<clip text>" --prompt "<request>"
//          [--approve '<regex of approvable tool summaries>'] [--shots <dir>] [--turn-timeout-s 900]
// Saves frames (every ~0.7 s) to <shots>/frames and key PNGs to <shots>/s6-*.png; the caller assembles the GIF.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: {
  url: { type: 'string' }, repo: { type: 'string' }, src: { type: 'string' }, frame: { type: 'string' },
  'part-label': { type: 'string' }, click: { type: 'string' }, scene: { type: 'string' }, prompt: { type: 'string' },
  approve: { type: 'string', default: '^\\s*(grep|rg|cat|ls|head|tail|find|sed -n)\\b|typecheck|tsc|remotion still|vitest|npm (run )?test' },
  shots: { type: 'string', default: 'out' }, 'turn-timeout-s': { type: 'string', default: '900' },
} });
for (const k of ['url', 'repo', 'src', 'frame', 'part-label', 'click', 'scene', 'prompt']) if (!a[k]) throw new Error(`missing --${k}`);
const frame = Number(a.frame);
const git = (...args) => execFileSync('git', ['-C', a.repo, ...args], { encoding: 'utf8' }).trim();
const T0 = Date.now();
const timings = [];
const mark = (name) => { const s = ((Date.now() - T0) / 1000).toFixed(1); timings.push([name, s]); console.log(`[${s}s] ${name}`); };
const fail = (m) => { console.error('FAIL:', m); process.exitCode = 1; throw new Error(m); };

mkdirSync(`${a.shots}/frames`, { recursive: true });
rmSync(`${a.shots}/frames`, { recursive: true, force: true }); mkdirSync(`${a.shots}/frames`, { recursive: true });
const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...GPU_ARGS] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

let n = 0, recording = true;
const snap = async () => { try { await page.screenshot({ path: `${a.shots}/frames/f${String(n++).padStart(5, '0')}.png` }); } catch {} };
const recorder = (async () => { while (recording) { await snap(); await page.waitForTimeout(500); } })();
const burst = async (k = 3) => { for (let i = 0; i < k; i++) { await snap(); await page.waitForTimeout(250); } };
const key = (name) => page.screenshot({ path: `${a.shots}/s6-${name}.png` });
const chips = () => page.$$eval('.chat-input .chip', (els) => els.map((e) => e.textContent.replace('×', '').trim()));
const readFrame = () => page.evaluate(() => window.__studioPlayer.getCurrentFrame());

try {
  const pre = git('rev-parse', 'HEAD');
  console.log('pre-scenario HEAD', pre);
  await page.goto(((u) => (u.searchParams.set('debug', '1'), u.href))(new URL(a.url)));
  await page.waitForFunction(() => window.__studioPlayer, null, { timeout: 60000 });
  mark('studio loaded'); await burst();

  await page.evaluate((f) => window.__studioPlayer.seekTo(f), frame);
  await page.waitForTimeout(8000);
  const f1 = await readFrame();
  if (f1 !== frame) fail(`seek: expected frame ${frame}, got ${f1}`);
  mark(`seeked to ${frame}`); await burst();

  const [cx, cy] = a.click.split(',').map(Number);
  await page.mouse.move(cx, cy); await page.waitForTimeout(400); await burst(2);
  await page.mouse.click(cx, cy); await page.waitForTimeout(400); await burst();
  const c1 = await chips();
  if (!c1.some((c) => c.includes(a['part-label']))) fail(`part chip: wanted "${a['part-label']}", got ${JSON.stringify(c1)}`);
  mark(`part chip ok ${JSON.stringify(c1)}`); await key('01-part-chip');

  await page.click(`.tl-clip:has-text("${a.scene}")`); await page.waitForTimeout(400); await burst();
  const c2 = await chips();
  if (c2.length !== c1.length + 1) fail(`scene chip: chips ${JSON.stringify(c2)}`);
  mark(`scene chip ok ${JSON.stringify(c2)}`); await key('02-chips');

  await page.fill('.chat-input textarea', a.prompt); await burst(2);
  await page.click('.chat-input button.on');
  mark('sent'); await key('03-sent');

  const deadline = Date.now() + Number(a['turn-timeout-s']) * 1000;
  const answered = new Set();
  let approvals = [];
  while (Date.now() < deadline) {
    if (await page.$('.turn-end')) break;
    const cards = await page.$$('.approval');
    for (let i = 0; i < cards.length; i++) {
      if (answered.has(i) || !(await cards[i].$('button.on'))) continue;
      const summary = await cards[i].$eval('code', (e) => e.textContent);
      const ok = new RegExp(a.approve, 'i').test(summary);
      await burst(2);
      await cards[i].$(ok ? 'button.on' : 'button:not(.on)').then((h) => h.click());
      answered.add(i); approvals.push({ summary, approved: ok });
      mark(`${ok ? 'approved' : 'denied'}: ${summary.slice(0, 100)}`);
    }
    await page.waitForTimeout(1000);
  }
  if (!(await page.$('.turn-end'))) fail('agent turn did not finish in time');
  await page.waitForTimeout(3000); await burst();
  const doneText = await page.$eval('.turn-end .muted', (e) => e.textContent);
  mark(`turn finished: ${doneText}`);
  if (!/Worked for/.test(doneText)) fail(`no "Worked for": ${doneText}`);

  await page.waitForTimeout(6000);
  const f2 = await readFrame();
  mark(`frame after turn: ${f2}`);
  if (f2 !== frame) fail(`playhead moved: ${f2} != ${frame}`);
  await burst(); await key('04-after-change');

  const post = git('rev-parse', 'HEAD');
  const touched = git('diff', '--name-only', pre, post, '--', a.src);
  console.log('commits since pre:\n' + git('log', '--oneline', `${pre}..${post}`));
  if (!touched) fail(`no commit touching ${a.src}`);
  mark(`commit touches src: ${touched.split('\n').join(', ')}`);

  await page.click('.turn-end button:has-text("Go back to before this") >> nth=-1');
  mark('clicked go back');
  await burst(3);
  const t2 = Date.now();
  while (Date.now() - t2 < 120000) {
    if (git('rev-parse', 'HEAD') !== post) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(6000); await burst(3);
  const after = git('rev-parse', 'HEAD');
  const log = git('log', '--format=%h %s', `${post}..${after}`);
  console.log('revert commits:\n' + log);
  if (after === post) fail('no revert commit appeared');
  const d = git('diff', pre, '--', a.src);
  if (d) fail(`src differs from pre-scenario state:\n${d.slice(0, 500)}`);
  mark('undo ok: src equals pre-scenario'); await key('05-after-undo');

  const f3 = await readFrame();
  mark(`frame after undo: ${f3}`);

  await page.click('button:has-text("Final still")');
  mark('final still pressed'); await burst(2);
  await page.waitForSelector('.still-overlay img', { timeout: 300000 });
  await page.waitForFunction(() => { const i = document.querySelector('.still-overlay img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  mark('final still shown'); await burst(3); await key('06-final-still');
  console.log(JSON.stringify({ pre, post, after, approvals, pageErrors, timings }, null, 1));
} finally {
  recording = false; await recorder; await b.close();
}
