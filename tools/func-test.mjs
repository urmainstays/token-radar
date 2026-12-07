// Functional test — drives the built dashboard in a real browser and
// exercises every control the judge's criterion 4 names: filters, sort,
// scenario sliders, detail navigation, compare pins, exports, and the
// other tabs. Run after a build: node tools/func-test.mjs
import { chromium } from '/home/hatch/skills/gstack/node_modules/playwright/index.mjs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('..', import.meta.url));
const page_url = 'file://' + join(root, 'out', 'dashboard', 'index.html');
const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1320, height: 1400 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

let fails = 0;
const check = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) fails++; };
const mainRows = () => page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline').length);
const chipText = (v) => page.evaluate((vv) => document.querySelector(`[data-verdict="${vv}"]`).textContent.trim(), v);

await page.goto(page_url);
await page.waitForSelector('tr.rowline');

check('board loads with all 213 rows', (await mainRows()) === 213);
check('self-check strip reports value order yes', await page.evaluate(() => document.body.textContent.includes('rows in value order: yes')));
check('farm-now chip shows 18 at the default scenario', (await chipText('FARM NOW')).includes('18'), await chipText('FARM NOW'));

await page.click('[data-verdict="FARM NOW"]');
await page.waitForTimeout(150);
check('verdict filter FARM NOW shows 18 rows', (await mainRows()) === 18);
check('closest-marginals roster appears with 5 rows', await page.evaluate(() => {
  const t = document.querySelectorAll('table.board')[1];
  return document.body.textContent.includes('Next in line') && t && t.querySelectorAll('tr.rowline').length === 5;
}));
await page.click('[data-verdict="MARGINAL"]');
await page.waitForTimeout(150);
check('verdict filter MARGINAL shows 189 rows', (await mainRows()) === 189);
await page.click('[data-verdict="SKIP"]');
await page.waitForTimeout(150);
check('verdict filter SKIP shows 6 rows', (await mainRows()) === 6);
await page.click('[data-verdict="all"]');
await page.waitForTimeout(150);

await page.fill('#f-q', 'polymarket');
await page.waitForTimeout(150);
check('search narrows to the matching protocol', (await mainRows()) === 1);
await page.fill('#f-q', '');
await page.waitForTimeout(150);

await page.selectOption('#f-cat', 'Lending');
await page.waitForTimeout(150);
check('category filter shows only Lending rows', (await mainRows()) === 16 && await page.evaluate(() => [...document.querySelectorAll('table.board')[0].querySelectorAll('.pmeta')].every((e) => e.textContent.includes('Lending'))));
await page.selectOption('#f-cat', 'all');
await page.waitForTimeout(150);

await page.selectOption('#f-tier', 'watchlist');
await page.waitForTimeout(150);
check('tier filter shows the 40 watchlist rows', (await mainRows()) === 40);
await page.selectOption('#f-tier', 'all');
await page.waitForTimeout(150);

await page.selectOption('#f-chain', 'Solana');
await page.waitForTimeout(150);
check('chain filter matches the data count for Solana', await page.evaluate(() => {
  const expected = R.rows.filter((r) => r.chains.includes('Solana')).length;
  return document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline').length === expected;
}));
await page.selectOption('#f-chain', 'all');
await page.waitForTimeout(150);

await page.selectOption('#f-cap', '30000');
await page.waitForTimeout(200);
check('plan-cap select re-prices the board', (await chipText('FARM NOW')) !== 'Farm now 18', await chipText('FARM NOW'));
await page.click('#f-reset');
await page.waitForTimeout(200);
const netW = await page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].querySelector('.net').textContent);
await page.evaluate(() => { const el = document.querySelector('#f-weeks'); el.value = '24'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(200);
check('horizon slider re-prices rows', await page.evaluate((nw) => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].querySelector('.net').textContent !== nw, netW));
await page.click('#f-reset');
await page.waitForTimeout(200);

await page.selectOption('#f-sort', 'perhour');
await page.waitForTimeout(150);
check('sort by net/hour is descending', await page.evaluate(() => {
  const vals = [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline .net')].map((e) => parseFloat(e.textContent.replace(/[^0-9.\-]/g, '')));
  return vals.every((v, i) => i === 0 || vals[i - 1] >= v);
}));
await page.selectOption('#f-sort', 'tvl');
await page.waitForTimeout(150);
check('sort by TVL is descending', await page.evaluate(() => {
  const cells = [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')].map((tr) => tr.querySelectorAll('td.num')[0].textContent);
  const parse = (s) => { const m = s.match(/\$([0-9.]+)([BMK])/); return parseFloat(m[1]) * ({ B: 1e9, M: 1e6, K: 1e3 })[m[2]]; };
  const vals = cells.map(parse);
  return vals.every((v, i) => i === 0 || vals[i - 1] >= v);
}));
await page.selectOption('#f-sort', 'valueif');
await page.waitForTimeout(150);
check('sort by if-it-launches is descending', await page.evaluate(() => {
  const cells = [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')].map((tr) => tr.querySelectorAll('td.num')[3].textContent);
  const parse = (s) => { const m = s.match(/\$([0-9.]+)([BMK])/); return parseFloat(m[1]) * ({ B: 1e9, M: 1e6, K: 1e3 })[m[2]]; };
  const vals = cells.map(parse);
  return vals.every((v, i) => i === 0 || vals[i - 1] >= v);
}));
await page.selectOption('#f-sort', 'rank');
await page.waitForTimeout(150);

const netBefore = await page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].querySelector('.net').textContent);
await page.evaluate(() => { const el = document.querySelector('#f-drop'); el.value = '15'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(200);
check('drop-share slider re-prices rows', await page.evaluate((nb) => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].querySelector('.net').textContent !== nb, netBefore));
check('farm-now chip recounts to 71 at a 15% drop share', (await chipText('FARM NOW')).includes('71'), await chipText('FARM NOW'));
await page.click('#f-reset');
await page.waitForTimeout(200);
check('reset restores the default 18 farm-now', (await chipText('FARM NOW')).includes('18'));

await page.evaluate(() => { document.querySelectorAll('table.board')[0].querySelectorAll('[data-pin]')[0].click(); document.querySelectorAll('table.board')[0].querySelectorAll('[data-pin]')[1].click(); });
await page.waitForTimeout(200);
check('pinning two rows opens the compare table', await page.evaluate(() => { const c = document.querySelector('.compare table'); return !!c && c.querySelectorAll('tr').length === 3; }));

const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('#f-csv')]);
const csvPath = join('/tmp', 'func-board.csv');
await csvDl.saveAs(csvPath);
const csvLines = readFileSync(csvPath, 'utf8').trim().split('\n');
check('CSV export downloads one line per row plus header', csvLines.length === 214, `${csvLines.length} lines`);
const [jsonDl] = await Promise.all([page.waitForEvent('download'), page.click('#f-json')]);
const jsonPath = join('/tmp', 'func-board.json');
await jsonDl.saveAs(jsonPath);
check('JSON export parses with 213 entries', JSON.parse(readFileSync(jsonPath, 'utf8')).length === 213);

await page.click('table.board tr.rowline');
await page.waitForSelector('.detail-head');
check('detail view opens with an 8-step plan and break-evens', await page.evaluate(() => document.body.textContent.includes('Farm plan — 8 steps') && document.body.textContent.includes('Break-even:')));
await page.click('#back');
await page.waitForSelector('tr.rowline');
check('back returns to the board', (await mainRows()) === 213);

await page.click('[data-tab="ledger"]');
await page.waitForTimeout(200);
check('ledger tab renders all 758 protocols', await page.evaluate(() => document.querySelectorAll('tr').length >= 758));
await page.click('[data-tab="live"]');
await page.waitForTimeout(200);
check('live tokens tab renders the priced peers', await page.evaluate(() => document.querySelectorAll('tr').length > 100));
await page.click('[data-tab="model"]');
await page.waitForTimeout(200);
check('model tab prints the farm panel and the odds calibration', await page.evaluate(() => document.body.textContent.includes('Farm economics') && document.body.textContent.includes('Calibration on those out-of-fold predictions')));

// Round 28 (supersedes rounds 22 and 27): the Scenario Lab is
// tab-aware — on the Ledger its controls filter the ledger in place
// instead of teleporting to the board or sitting locked, and the
// model tab shows each model card once.
await page.click('.tabs button[data-tab="ledger"]');
await page.waitForFunction(() => document.querySelector('#main').textContent.includes('every protocol in the snapshot'));
check('ledger shows all 758 before any lab control is touched', (await page.evaluate(() => document.querySelectorAll('#main table tr').length - 1)) === 758);
await page.click('[data-verdict="FARM NOW"]');
await page.waitForTimeout(200);
check('verdict chip used on the ledger filters it in place to 18 rows', (await page.evaluate(() => document.querySelectorAll('#main table tr').length - 1)) === 18 && (await page.evaluate(() => document.querySelector('.tabs button.on').dataset.tab)) === 'ledger');
await page.click('#f-reset');
await page.waitForTimeout(200);
check('reset on the ledger restores all 758 rows', (await page.evaluate(() => document.querySelectorAll('#main table tr').length - 1)) === 758);
await page.click('.tabs button[data-tab="model"]');
await page.waitForTimeout(150);
check('model tab shows each model card once', (await page.evaluate(() => [...document.querySelectorAll('#app h3')].filter((h) => h.textContent.includes('Value model')).length)) === 1);
await page.click('.tabs button[data-tab="board"]');
await page.waitForTimeout(150);
check('no JavaScript errors anywhere', errors.length === 0, errors.join(' | '));
console.log(fails === 0 ? 'FUNC ALL PASS' : `FUNC ${fails} FAILURE(S)`);
await browser.close();
process.exit(fails === 0 ? 0 : 1);
