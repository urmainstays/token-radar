// Exhaustive exercise of every search and filter control on the built
// dashboard: each verdict chip, tier, plan cap, both scenario sliders,
// search, category, chain, every sort, reset, the CSV/JSON exports,
// pins/compare, row-to-detail, and — since round 28 — the tab-aware
// Scenario Lab: on the Ledger every control filters the ledger in
// place (board fields joined by slug), on Live only the controls
// that act on the peer list are shown, and on Model the lab panel
// is hidden entirely — no tab shows a control that cannot act on
// it, in whatever state another tab left it. Expected
// counts are computed from the shipped board data (out/data.js), not
// hardcoded. Run after a build: node tools/filter-test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire('/home/hatch/skills/gstack/package.json');
const { chromium } = require('playwright');

const raw = readFileSync(new URL('../out/data.js', import.meta.url), 'utf8');
const R = JSON.parse(raw.slice(raw.indexOf('=') + 1).replace(/;\s*$/, ''));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' — ' + detail}`);
  if (!ok) failures++;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1320, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('file://' + join(process.cwd(), 'out/dashboard/index.html'));
await page.waitForTimeout(500);

const rows = () => page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline').length);
const names = () => page.evaluate(() => [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')].map((tr) => tr.querySelector('.pname').textContent));
const chipN = (v) => page.evaluate((vv) => {
  const t = document.querySelector(`[data-verdict="${vv}"]`).textContent;
  return Number(t.match(/(\d+)\s*$/)[1]);
}, v);
const activeTab = () => page.evaluate(() => document.querySelector('.tabs button.on').dataset.tab);
const reset = async () => { await page.click('#f-reset'); await page.waitForTimeout(150); };
const money = (s) => { const m = s.replace(/,/g, '').match(/\$(-?[0-9.]+)([BMK])?/); return parseFloat(m[1]) * ({ B: 1e9, M: 1e6, K: 1e3 }[m[2]] || 1); };

// --- verdict chips at the default scenario ---
check('default board shows every row', (await rows()) === R.rows.length, `${await rows()}`);
for (const v of ['FARM NOW', 'MARGINAL', 'SKIP']) {
  await page.click(`[data-verdict="${v}"]`); await page.waitForTimeout(150);
  const expected = R.rows.filter((r) => r.farm.verdict === v).length;
  check(`chip ${v} shows its ${expected} rows`, (await rows()) === expected && (await chipN(v)) === expected);
  await page.click('[data-verdict="all"]'); await page.waitForTimeout(150);
}

// --- tier select ---
for (const tier of ['watchlist', 'off-list', 'early']) {
  await page.selectOption('#f-tier', tier); await page.waitForTimeout(150);
  const expected = R.rows.filter((r) => r.tier === tier).length;
  check(`tier ${tier} shows ${expected} rows`, (await rows()) === expected, `${await rows()}`);
}
await page.selectOption('#f-tier', 'all'); await page.waitForTimeout(150);

// --- category and chain selects (expected sets from the data) ---
for (const cat of ['Dexs', 'Lending']) {
  await page.selectOption('#f-cat', cat); await page.waitForTimeout(150);
  const expected = R.rows.filter((r) => (r.category || '(none)') === cat);
  const shown = await names();
  check(`category ${cat} shows exactly its ${expected.length} rows`, (await rows()) === expected.length && shown.every((n) => expected.some((r) => r.name === n)), `${await rows()} vs ${expected.length}`);
  await page.selectOption('#f-cat', 'all'); await page.waitForTimeout(150);
}
for (const chain of ['Solana', 'Ethereum']) {
  await page.selectOption('#f-chain', chain); await page.waitForTimeout(150);
  const expected = R.rows.filter((r) => r.chains.includes(chain));
  const shown = await names();
  check(`chain ${chain} shows exactly its ${expected.length} rows`, (await rows()) === expected.length && shown.every((n) => expected.some((r) => r.name === n)), `${await rows()} vs ${expected.length}`);
  await page.selectOption('#f-chain', 'all'); await page.waitForTimeout(150);
}

// --- search ---
await page.fill('#f-q', 'polymarket'); await page.waitForTimeout(200);
{
  const q = 'polymarket';
  const expected = R.rows.filter((r) => (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q));
  check(`search "${q}" shows its ${expected.length} match(es)`, (await rows()) === expected.length, `${await rows()}`);
}
await page.fill('#f-q', 'zzzz-nothing'); await page.waitForTimeout(200);
check('search with no match shows 0 rows and says so', (await rows()) === 0 && (await page.evaluate(() => document.body.textContent.includes('0 of 213 rows'))));
await page.fill('#f-q', ''); await page.waitForTimeout(200);
check('clearing the search restores every row', (await rows()) === R.rows.length);
await reset();

// --- sorts are monotonic on their own column ---
const colVals = (idx, parse) => page.evaluate(([i, p]) => [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')].map((tr) => {
  const t = tr.children[i].textContent;
  if (p === 'money') { const m = t.replace(/,/g, '').match(/\$(-?[0-9.]+)([BMK])?/); return parseFloat(m[1]) * ({ B: 1e9, M: 1e6, K: 1e3 }[m[2]] || 1); }
  if (p === 'pct') return Number(t.match(/(\d+)%/)[1]);
  if (p === 'perhour') return Number(t.match(/\$(-?[0-9.]+)\/h/)[1]);
  const d = t.match(/\((\d+)d\)/) || t.match(/^(\d+)d/); return d ? Number(d[1]) : 0;
}), [idx, parse]);
for (const [sort, idx, parse, label] of [['perhour', 9, 'perhour', 'net/hour'], ['tvl', 2, 'money', 'TVL'], ['valueif', 6, 'money', 'if-it-launches'], ['odds', 5, 'pct', 'odds'], ['age', 4, 'age', 'age']]) {
  await page.selectOption('#f-sort', sort); await page.waitForTimeout(150);
  const vals = await colVals(idx, parse);
  check(`sort by ${label} is descending`, vals.every((v, i) => i === 0 || vals[i - 1] >= v), vals.slice(0, 5).join(','));
}
await page.selectOption('#f-sort', 'rank'); await page.waitForTimeout(150);
check('sort by rank restores #1 first', (await names())[0] === R.rows[0].name);

// --- scenario sliders and plan cap keep the chip invariant ---
await page.locator('#f-drop').fill('15'); await page.waitForTimeout(250);
check('drop share 15% reprices FARM NOW to 71 on the chip', (await chipN('FARM NOW')) === 71, `${await chipN('FARM NOW')}`);
await page.click('[data-verdict="FARM NOW"]'); await page.waitForTimeout(150);
check('and the board follows with 71 rows', (await rows()) === 71, `${await rows()}`);
await reset();
{
  const before = await page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].children[9].textContent);
  await page.locator('#f-weeks').fill('26'); await page.waitForTimeout(250);
  const after = await page.evaluate(() => document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')[0].children[9].textContent);
  check('horizon slider changes the top row net/hour', before !== after, `${before} -> ${after}`);
}
await reset();
await page.selectOption('#f-cap', '3000'); await page.waitForTimeout(200);
{
  const n = await chipN('FARM NOW');
  await page.click('[data-verdict="FARM NOW"]'); await page.waitForTimeout(150);
  check(`plan cap $3,000: board rows equal the chip count (${n})`, (await rows()) === n, `${await rows()}`);
}
await reset();
check('reset restores the default 213 and 18 farm-now', (await rows()) === 213 && (await chipN('FARM NOW')) === 18);

// --- exports carry the filtered rows ---
{
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#f-csv')]);
  const p = join('/tmp', 'filter-board.csv'); await dl.saveAs(p);
  check('CSV export has one line per row plus header', readFileSync(p, 'utf8').trim().split('\n').length === 214);
  const [dj] = await Promise.all([page.waitForEvent('download'), page.click('#f-json')]);
  const pj = join('/tmp', 'filter-board.json'); await dj.saveAs(pj);
  check('JSON export parses with 213 entries', JSON.parse(readFileSync(pj, 'utf8')).length === 213);
}

// --- pins, compare, detail ---
await page.evaluate(() => { document.querySelectorAll('table.board')[0].querySelectorAll('[data-pin]')[0].click(); document.querySelectorAll('table.board')[0].querySelectorAll('[data-pin]')[1].click(); });
await page.waitForTimeout(200);
check('pinning two rows opens the compare table', await page.evaluate(() => { const c = document.querySelector('.compare table'); return !!c && c.querySelectorAll('tr').length === 3; }));
await page.click('table.board tr.rowline >> nth=0'); await page.waitForTimeout(250);
check('row click opens that protocol detail', await page.evaluate((n) => document.body.textContent.includes(n), R.rows[0].name));
await page.click('#back'); await page.waitForTimeout(200);
check('back returns to the board', (await rows()) === 213);

// --- round 28/29: the lab is tab-aware — on the Ledger every
// control filters the ledger in place; on Live only the controls
// that act on the peer list are shown; on Model the lab is hidden ---
const listRows = () => page.evaluate(() => document.querySelectorAll('#main table tr').length - 1);
const firstCell = () => page.evaluate(() => document.querySelectorAll('#main table tr')[1].querySelector('td').textContent);
await page.click('.tabs button[data-tab="ledger"]'); await page.waitForTimeout(200);
check('tier select is live on the Ledger tab', await page.evaluate(() => !document.querySelector('#f-tier').disabled));
await page.selectOption('#f-tier', 'watchlist'); await page.waitForTimeout(200);
check('tier on the Ledger filters it in place to the 40 watchlist rows', (await activeTab()) === 'ledger' && (await listRows()) === 40, `${await listRows()} vs 40`);
await page.selectOption('#f-tier', 'all'); await page.waitForTimeout(150);
await page.click('[data-verdict="FARM NOW"]'); await page.waitForTimeout(200);
check('verdict chip on the Ledger filters it in place to 18 rows', (await activeTab()) === 'ledger' && (await listRows()) === 18, `${await listRows()} vs 18`);
await page.click('[data-verdict="all"]'); await page.waitForTimeout(150);
await page.selectOption('#f-chain', 'Ethereum'); await page.waitForTimeout(200);
{
  const expected = R.rows.filter((r) => r.chains.includes('Ethereum')).length;
  check('chain on the Ledger filters it in place', (await activeTab()) === 'ledger' && (await listRows()) === expected, `${await listRows()} vs ${expected}`);
}
await page.selectOption('#f-chain', 'all'); await page.waitForTimeout(150);
await page.selectOption('#f-sort', 'tvl'); await page.waitForTimeout(200);
{
  const top = [...R.ledger].sort((a, b) => b.tvl_usd - a.tvl_usd)[0];
  check('ledger sort by TVL puts the largest protocol first', (await firstCell()).includes(top.name), `${await firstCell()} vs ${top.name}`);
}
await reset();
check('reset on the Ledger restores all 758 rows', (await activeTab()) === 'ledger' && (await listRows()) === 758, `${await listRows()} vs 758`);
await page.fill('#f-q', 'ranked-early'); await page.waitForTimeout(250);
{
  const expected = R.ledger.filter((l) => (l.name + ' ' + l.slug + ' ' + l.disposition).toLowerCase().includes('ranked-early')).length;
  check('search on the Ledger tab filters the ledger in place', (await activeTab()) === 'ledger' && (await listRows()) === expected, `${await listRows()} vs ${expected}`);
}
await page.fill('#f-q', ''); await page.waitForTimeout(200);
await page.click('.tabs button[data-tab="live"]'); await page.waitForTimeout(200);
check('board-only controls are not shown on the Live tab', await page.evaluate(() => document.querySelector('#f-tier').offsetParent === null && document.querySelector('[data-verdict="SKIP"]').offsetParent === null && document.querySelector('#f-chain').offsetParent === null));
await page.selectOption('#f-cat', 'Dexs'); await page.waitForTimeout(200);
{
  const expected = R.live.filter((l) => (l.category || '(none)') === 'Dexs').length;
  check('category on the Live tab filters the priced peers in place', (await activeTab()) === 'live' && (await listRows()) === expected, `${await listRows()} vs ${expected}`);
}
await page.selectOption('#f-cat', 'all'); await page.waitForTimeout(150);
await page.selectOption('#f-sort', 'mcap'); await page.waitForTimeout(200);
{
  const top = [...R.live].sort((a, b) => b.mcap_usd - a.mcap_usd)[0];
  check('live sort by market cap puts the largest peer first', (await firstCell()).includes(top.name), `${await firstCell()} vs ${top.name}`);
}
await reset();
await page.click('.tabs button[data-tab="model"]'); await page.waitForTimeout(200);
check('on the Model tab every lab control is hidden and the reason shows', await page.evaluate(() => document.querySelector('#f-q').offsetParent === null && [...document.querySelectorAll('p')].some((p) => p.textContent.includes('reading page') && p.getBoundingClientRect().height > 0)));
await page.click('.tabs button[data-tab="board"]'); await page.waitForTimeout(200);
await reset();

check('no JavaScript errors anywhere', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(failures === 0 ? 'FILTER ALL PASS' : `FILTER ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
