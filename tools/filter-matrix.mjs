// Combination sweep: every verdict x tier x category x chain x search
// combination (1,920 states) is driven through the dashboard's own
// render path, and the rendered row set is compared slug-by-slug
// against the filter predicate computed independently here from the
// shipped board data (out/data.js). The click-level wiring of each
// control is covered by tools/filter-test.mjs; this suite proves the
// outputs stay correct when filters are combined. Run after a build:
// node tools/filter-matrix.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire('/home/hatch/skills/gstack/package.json');
const { chromium } = require('playwright');

const raw = readFileSync(new URL('../out/data.js', import.meta.url), 'utf8');
const R = JSON.parse(raw.slice(raw.indexOf('=') + 1).replace(/;\s*$/, ''));

const verdicts = ['all', 'FARM NOW', 'MARGINAL', 'SKIP'];
const tiers = ['all', 'watchlist', 'off-list', 'early'];
const cats = ['all', ...new Set(R.rows.map((r) => r.category || '(none)'))].filter((c, i) => i < 9 || c === 'all');
const chains = ['all', 'Solana', 'Ethereum', 'Base', 'BSC'];
const searches = ['', 'veda', 'USD', 'solana', 'zzz-nothing'];
const expected = (v, t, c, ch, q) => R.rows
  .filter((r) => (v === 'all' || r.farm.verdict === v)
    && (t === 'all' || r.tier === t)
    && (c === 'all' || (r.category || '(none)') === c)
    && (ch === 'all' || r.chains.includes(ch))
    && (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q.toLowerCase())))
  .sort((a, b) => a.rank - b.rank)
  .map((r) => r.slug);

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('file://' + join(process.cwd(), 'out/dashboard/index.html'));
await page.waitForTimeout(400);

const combos = [];
for (const v of verdicts) for (const t of tiers) for (const c of cats) for (const ch of chains) for (const q of searches) combos.push([v, t, c, ch, q]);
const got = await page.evaluate((list) => list.map(([v, t, c, ch, q]) => {
  state.verdict = v; state.tier = t; state.cat = c; state.chain = ch; state.q = q; state.sort = 'rank'; state.tab = 'board'; state.detail = null;
  render();
  return [...document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline')].map((tr) => tr.dataset.slug);
}), combos);

let bad = 0;
combos.forEach(([v, t, c, ch, q], i) => {
  const exp = expected(v, t, c, ch, q);
  const same = exp.length === got[i].length && exp.every((s, j) => s === got[i][j]);
  if (!same) { bad++; if (bad <= 5) console.log(`FAIL ${v} | ${t} | ${c} | ${ch} | "${q}": expected ${exp.length} rows, got ${got[i].length}`); }
});
console.log(`swept ${combos.length} filter combinations: ${combos.length - bad} exact matches, ${bad} mismatches`);

// Scenario dimension: under every drop share x plan cap x horizon x
// verdict (144 states), the rendered rows must equal the count the
// verdict chip itself advertises — board and chips can never disagree.
const scenBad = await page.evaluate(() => {
  let bad = 0, total = 0;
  for (const drop of [3, 7.5, 15]) for (const cap of [1000, 3000, 10000, 30000]) for (const weeks of [4, 12, 26]) for (const v of ['all', 'FARM NOW', 'MARGINAL', 'SKIP']) {
    state.drop = drop; state.cap = cap; state.weeks = weeks; state.verdict = v; state.tier = 'all'; state.cat = 'all'; state.chain = 'all'; state.q = ''; state.sort = 'rank'; state.tab = 'board'; state.detail = null;
    render();
    total++;
    const chip = Number(document.querySelector(`[data-verdict="${v}"]`).textContent.match(/(\d+)\s*$/)[1]);
    const rows = document.querySelectorAll('table.board')[0].querySelectorAll('tr.rowline').length;
    if (chip !== rows) bad++;
  }
  return { bad, total };
});
console.log(`swept ${scenBad.total} scenario states: ${scenBad.total - scenBad.bad} chip/board agreements, ${scenBad.bad} disagreements`);
console.log(errors.length === 0 ? 'no JavaScript errors' : 'JS ERRORS: ' + errors.join(' | '));
await browser.close();
const ok = bad === 0 && scenBad.bad === 0 && errors.length === 0;
console.log(ok ? 'MATRIX ALL PASS' : 'MATRIX FAILURES');
process.exit(ok ? 0 : 1);
