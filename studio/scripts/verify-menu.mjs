// Headless check of the menu bar, project dialogs and Welcome screen (server must be running; URL carries ?token=...).
// Creates projects/<NAME> (default menu-check) through File → New project, so revert its commit afterwards.
// Env: URL, OUT (screenshot dir), NAME, SOFTWARE=1.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const GPU_ARGS = ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const SOFT_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const OUT = process.env.OUT ?? new URL('../out/menu', import.meta.url).pathname;
const NAME = process.env.NAME ?? 'menu-check';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', ...(process.env.SOFTWARE ? SOFT_ARGS : GPU_ARGS)] });
const page = await b.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.split('\n').slice(0, 4).join(' / ')));
page.on('requestfailed', (r) => console.log('[requestfailed]', r.url().replace(/token=[^&]+/, 'token=…'), r.failure()?.errorText));
const shot = async (n) => { await page.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n); };
const title = () => page.locator('.menubar-title').innerText();
const menu = (label) => page.locator('.menu-top', { hasText: label }).click();
const item = (label) => page.locator('.menu-item', { hasText: label }).first();
const waitTitle = async (s) => { await page.waitForFunction((x) => document.querySelector('.menubar-title')?.textContent?.includes(x), s, { timeout: 240000 }); };

await page.goto(process.env.URL);
await page.waitForSelector('.menubar');
await waitTitle('projects/escalator');
console.log('title:', await title());

await menu('File');
await item('Open project').hover();
await page.waitForSelector('.submenu');
console.log('submenu:', await page.locator('.submenu .menu-item').allInnerTexts());
await shot('01-file-open-submenu');
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
console.log('menu closed after Escape:', (await page.locator('.menu-list').count()) === 0);

// Keyboard: Ctrl+O opens File with the Open submenu; arrows move; Escape closes.
await page.keyboard.press('Control+o');
await page.waitForSelector('.submenu');
await page.keyboard.press('ArrowDown');
console.log('Ctrl+O active sub item:', await page.locator('.submenu .menu-item.active').innerText().catch(() => '(none)'));
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
// Outside click closes.
await menu('Render');
await shot('02-render-menu');
await page.mouse.click(800, 500);
console.log('menu closed after outside click:', (await page.locator('.menu-list').count()) === 0);

await menu('File');
await item('New project').click();
await page.waitForSelector('.dialog');
await page.locator('.dialog input').first().fill('Bad_Name');
console.log('live validation:', await page.locator('.dialog-hint').innerText());
await page.locator('.dialog input').first().fill(NAME);
await page.locator('.dialog input').nth(1).fill('Menu check');
await shot('03-new-project-dialog');
await page.locator('.dialog button[type=submit]').click();
await page.waitForTimeout(1500);
await shot('04-new-project-creating');
await waitTitle(`projects/${NAME}`);
await page.waitForTimeout(8000);
console.log('title:', await title());
await shot('05-new-project-empty-scene');

await menu('File');
await item('Open project').hover();
await page.locator('.submenu .menu-item', { hasText: 'Escalator' }).click();
await waitTitle('projects/escalator');
await page.waitForTimeout(8000);
console.log('title:', await title(), 'scenes in timeline:', await page.locator('.tl-clip').count());
await shot('06-escalator-reopened');

await menu('Help');
await item('About Studio').click();
await page.waitForSelector('.about-list');
console.log('about:', (await page.locator('.dialog').innerText()).replace(/\n+/g, ' | '));
await shot('07-about-escalator');
await page.keyboard.press('Escape');

await menu('File');
await item('Close project').click();
await page.waitForSelector('.welcome');
await shot('08-welcome');
await menu('File');
console.log('File items with no project:', await page.locator('.menu-item').evaluateAll((els) => els.map((e) => `${e.querySelector('.menu-label').textContent}${e.getAttribute('aria-disabled') ? ' (disabled: ' + e.title + ')' : ''}`)));
await page.keyboard.press('Escape');
await menu('Help');
await item('About Studio').click();
await page.waitForSelector('.about-list');
console.log('about (no project):', (await page.locator('.dialog').innerText()).replace(/\n+/g, ' | '));
await shot('09-about-no-project');
await page.keyboard.press('Escape');

await page.locator('.welcome-list button', { hasText: 'Escalator' }).click();
await waitTitle('projects/escalator');
console.log('reopened from Welcome:', await title());
await b.close();
