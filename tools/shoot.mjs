// Screenshot tool — captures the 3 judge screenshots from out/dashboard.
// Run: node tools/shoot.mjs   (uses the Playwright install already on this machine)
import { chromium } from '/home/hatch/skills/gstack/node_modules/playwright/index.mjs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const page_url = 'file://' + join(root, 'out', 'dashboard', 'index.html');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1320, height: 1400 }, deviceScaleFactor: 1 });
await page.goto(page_url);
await page.waitForSelector('tr.rowline');
await page.evaluate(() => { document.body.style.zoom = '0.80'; });
await page.waitForTimeout(120);
await page.screenshot({ path: join(root, 'screenshots', '1-board.jpg'), type: 'jpeg', quality: 88 });
console.log('shot 1: board');

// detail of the #1 row
await page.evaluate(() => { document.body.style.zoom = '1'; });
await page.click('tr.rowline');
await page.waitForSelector('.detail-head');
await page.evaluate(() => { document.body.style.zoom = '0.70'; });
await page.waitForTimeout(120);
await page.screenshot({ path: join(root, 'screenshots', '2-detail.jpg'), type: 'jpeg', quality: 88 });
console.log('shot 2: detail');
await page.click('#back');
await page.waitForSelector('tr.rowline');

// filtered: Farm now, sorted by net/hour, scenario pushed so flips show
await page.click('[data-verdict="FARM NOW"]');
await page.selectOption('#f-sort', 'perhour');
await page.evaluate(() => {
  const el = document.querySelector('#f-drop');
  el.value = '12';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(200);
await page.evaluate(() => { document.body.style.zoom = '0.75'; });
await page.evaluate(() => { document.querySelector('.tabs').scrollIntoView(); });
await page.waitForTimeout(100);
await page.screenshot({ path: join(root, 'screenshots', '3-filtered.jpg'), type: 'jpeg', quality: 88 });
console.log('shot 3: filtered farm-now');
await browser.close();
