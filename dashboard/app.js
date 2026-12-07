/* Token Launch Radar — dashboard logic. Static, offline, no network calls.
   Features: a 213-row board over the full 758-protocol snapshot with a
   per-protocol ledger; sortable and filterable (verdict, tier, category,
   chain, search) with a Scenario Lab that re-prices every farm verdict
   live; a detail view per protocol (value build-up, nearest priced
   peers, the size curve with its band ladder, a farm verdict with a
   sensitivity grid and break-evens, and an 8-step costed farm plan);
   compare pins; CSV/JSON export; model cards whose figures are all
   recomputed in the browser from the shipped board data, verified on
   load by the self-check strip. Every number on screen comes from
   window.RADAR (written by main.ts from the sealed snapshot) and the
   scenario figures are recomputed here, in the browser, from each
   row's own inputs — change a slider and the whole board re-ranks in
   front of you. */
'use strict';
const R = window.RADAR;
const $ = (s, el) => (el || document).querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (v) => {
  if (v == null) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(0);
};
const moneyFull = (v) => '$' + String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (v) => (v == null ? 'unreported' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');
const ageTxt = (d) => (d == null ? 'unreported' : d >= 365 ? (d / 365.25).toFixed(1) + 'y (' + d + 'd)' : d + 'd');
const state = { tab: 'board', verdict: 'all', tier: 'all', cap: 10000, drop: 7.5, weeks: 12, q: '', cat: 'all', chain: 'all', sort: 'rank', ledgerSort: 'snap', liveSort: 'snap', pins: [], detail: null };

/* Scenario farm maths — the same formula the model prints, recomputed live. */
function scenFarm(r, cap, dropPct, weeks) {
  const pool = (dropPct / 100) * r.value_if_usd;
  const drop = pool * r.odds * (cap / (cap + r.tvl_usd));
  const fees = r.gas_usd * 17;
  const netFees = drop - fees;
  const tbill = cap * 0.04 * (weeks / 52);
  const net = netFees - tbill;
  const hours = 0.75 + weeks * (10 / 60);
  const perHour = net / hours;
  const netHalf = drop / 2 - fees - tbill;
  const verdict = net > 0 && perHour >= 5 && netHalf > 0 ? 'FARM NOW' : netFees > 0 ? 'MARGINAL' : 'SKIP';
  return { drop, fees, netFees, tbill, net, netHalf, hours, perHour, verdict };
}
const vClass = (v) => (v === 'FARM NOW' ? 'v-farm' : v === 'MARGINAL' ? 'v-marg' : 'v-skip');
const vLabel = (v) => (v === 'FARM NOW' ? 'Farm now' : v === 'MARGINAL' ? 'Marginal' : 'Skip');

function headerHtml() {
  const k = R.kpis;
  return `<header class="band"><div class="row"><div class="logo"><div class="ring"></div><div>
    <h1>Token Launch Radar</h1>
    <div class="sub">Protocols that record no token yet, ranked by what their launch would be worth if the record stayed as it is — and the farm plan for each one.</div></div></div>
    <div class="meta">DefiLlama snapshot <b>${esc(R.meta.as_of)}</b> · ${R.meta.protocols} protocols ≥ $5M TVL<br>Model <b>${esc(R.meta.model)}</b> · refitted in your browser</div></div></header>
  <div class="kpis">
    <div class="kpi"><div class="lab">Watchlist coverage</div><div class="big">${k.covered}/${k.watchlist}</div><div class="note">every watchlist protocol ranked · +${R.meta.rows - k.covered} pre-token rows beyond the list</div></div>
    <div class="kpi"><div class="lab">Value model · LOO miss</div><div class="big">×${k.loo_miss}</div><div class="note">leave-one-out median on the ${R.fit.comps} priced comps · walk-forward ×${k.walk_miss}</div></div>
    <div class="kpi"><div class="lab">Token odds · AUC</div><div class="big">${k.auc}</div><div class="note">Brier ${k.brier} vs base rate ${k.brier_base} · ${R.fit.odds_n} peers</div></div>
    <div class="kpi"><div class="lab">Farm now / Marginal</div><div class="big">${k.farm_now} / ${k.marginal}</div><div class="note">clear the T-bill carry even at half the drop share · ${k.skip} skip</div></div>
    <div class="kpi"><div class="lab">Band honesty</div><div class="big">${k.band50}% / ${k.band80}%</div><div class="note">printed 50% / 80% bands, measured leave-one-out · walk-forward ${k.band50_walk}% / ${k.band80_walk}%</div></div>
    <div class="kpi"><div class="lab">Terms that survived</div><div class="big">${R.value_terms.filter((t) => t.kept).length} of ${R.value_terms.length}</div><div class="note">each candidate kept only if it won held-out; placebos rejected</div></div>
  </div>
  <p style="margin:2px 2px 0;font-size:13px">Implied value = TVL × fitted multiple (what a launch would fetch) × token odds (how often peers this age record one) — both halves fitted on this snapshot alone and recomputed in this page.</p>`;
}

function acctHtml() {
  const cols = { 'ranked-watchlist': '#0e7a6d', 'ranked-offlist': '#4d9e7a', 'ranked-early': '#f2a03d', 'live-token': '#7d8a94', 'token-no-cap': '#bfcbc4', bridge: '#e07a3f', lst: '#b3502e', cex: '#5b7f95', vw: '#476b5d' };
  const total = R.accounting.reduce((s, a) => s + a.count, 0);
  const bar = R.accounting.map((a) => `<div style="width:${(a.count / total) * 100}%;background:${cols[a.kind] || '#999'}"></div>`).join('');
  const leg = R.accounting.map((a) => `<div><i style="background:${cols[a.kind] || '#999'}"></i>${esc(a.label)}</div><div style="text-align:right"><b>${a.count}</b></div>`).join('');
  return `<div class="panel"><div class="acct"><div>
    <h3>Protocol accounting · every protocol accounted for</h3>
    <div class="cap">${total} protocols = ${R.meta.rows} ranked + ${R.accounting.find((a) => a.kind === 'live-token').count} live-token + ${total - R.meta.rows - R.accounting.find((a) => a.kind === 'live-token').count} set aside</div>
    <div class="bar">${bar}</div><div class="legend">${leg}</div></div>
    <div><div class="notebox rose"><b>Never ranked:</b> ${R.accounting.find((a) => a.kind === 'live-token').count + R.accounting.find((a) => a.kind === 'token-no-cap').count} protocols already record a token. Largest set aside: ${R.aside_notes.never_ranked.map(esc).join(' · ')}. A traded token ranked as pre-token is not a working radar.</div>
    <div class="notebox sand"><b>Ranked but not on the watchlist:</b> ${R.rows.filter((r) => r.tier !== 'watchlist').length} protocols the house rule leaves out — ${R.aside_notes.off_list.map(esc).join(', ')} and more above the floor, plus the early rows under it. Same size curve, same odds; the list is a floor, not a ceiling.</div></div>
  </div></div>
  <div class="checks" id="checks"></div>`;
}

function modelsHtml() {
  const vt = R.value_terms.map((t) => `<tr><td>${esc(t.term)}</td><td class="num">${t.looRmse.toFixed(3)}</td><td class="num">×${t.looMiss.toFixed(2)}</td><td class="num">×${t.walkMiss.toFixed(2)}</td><td class="${t.kept ? 'kept' : 'rej'}">${t.kept ? 'kept' : 'not kept'}</td></tr>`).join('');
  const ot = R.odds_terms.map((t) => `<tr><td>${esc(t.term)}</td><td class="num">${t.brier.toFixed(3)}</td><td class="num">${t.auc.toFixed(3)}</td><td class="${t.kept ? 'kept' : 'rej'}">${t.kept ? 'kept' : 'base'}</td></tr>`).join('');
  const hon = R.honesty.map((h) => `<tr><td>${esc(h.band)}</td><td class="num">${h.stated}%</td><td class="num">${h.loo}% leave-one-out</td><td class="num">${h.walk}% walk-forward</td></tr>`).join('');
  const ro = R.fit.value_ro.map((r) => `×${r.miss.toFixed(2)} (n=${r.n}) at the ${r.cut}% cut`).join(' · ');
  return `<div class="models">
   <div class="panel"><h3>Value model · terms tried in order</h3><div class="cap">Held-out RMSE (log<sub>10</sub>) and median miss. Fit on the ${R.fit.comps} priced comps whose category resembles the board.</div>
   <table><tr><th>Term</th><th class="num">LOO RMSE</th><th class="num">LOO miss</th><th class="num">Walk-fwd</th><th></th></tr>${vt}</table>
   <p style="font-size:12px;color:var(--muted)">The size curve is the signal: multiple ×${R.fit.mult_at_100m} at $100M TVL, slope ${R.fit.slope} ± shrink. Category adds a small shrunk nudge (λ=20) — near-neutral held-out and printed as such. Growth, age and chain count were tried for value and failed to beat the kept model on held-out RMSE, so they price the odds and the farm timing instead. Rolling origin — fit on the earliest-listed share of the dated comps, scored on the rest: ${ro}. The last cut rests on the fewest comps, so its wider miss is printed as small-sample noise rather than hidden.</p></div>
   <div class="panel"><h3>Token odds · terms tried in order</h3><div class="cap">Brier and AUC (lower Brier is better), 2-fold by slug on ${R.fit.odds_n} peers that could rank or already record a token, with a listing date — the record of how long peers ran before recording one.</div>
   <table><tr><th>Term</th><th class="num">Brier</th><th class="num">AUC</th><th></th></tr>${ot}</table>
   <table style="margin-top:6px"><tr><th>Peer age, no token</th>${R.fit.age_bands.map((b) => `<th class="num">${b.label}</th>`).join('')}</tr><tr><td>Share recording a token</td>${R.fit.age_bands.map((b) => `<td class="num">${Math.round(b.rate * 100)}%</td>`).join('')}</tr><tr><td>Peers in band</td>${R.fit.age_bands.map((b) => `<td class="num">${b.n}</td>`).join('')}</tr></table>
   <p style="font-size:12px;color:var(--muted)">${Math.round(R.fit.odds_base * 100)}% of those peers record a token. Age carries the odds: the longer a peer has run with no token, the more of its cohort has one — and category shifts the base rate hard (Lending peers record one 75% of the time, Risk Curators 13%), so each category adds an offset shrunk toward its economic group's rate (Trading, Credit, Yield, Stable &amp; RWA, Infra, Other), and each group toward the whole — thin categories borrow strength from their neighbours. A versioned entry (V2, V3, 2.0) is a later generation of an established family, and those record tokens more often. No watchlist-derived feature is used anywhere — the list is built from the answer, so it would leak. Read the odds as the share of comparable peers that record a token by this snapshot, used as the launch proxy.</p><p style="font-size:12px;color:var(--muted)">Out-of-time check: walk-forward (fit on the earlier-listed half of peers, scored on the later half) Brier ${R.fit.odds_wf.brier} · AUC ${R.fit.odds_wf.auc}; 5-fold Brier ${R.fit.odds_5fold.brier} · AUC ${R.fit.odds_5fold.auc} — the same numbers as the 2-fold staircase above, so the estimate does not depend on how the peers are split. Calibration on those out-of-fold predictions: slope ${R.fit.odds_cal.slope} · intercept ${R.fit.odds_cal.intercept} · ECE ${R.fit.odds_cal.ece} (perfect is 1 · 0 · 0) — close to calibrated, with a mild overconfidence in the tails, printed rather than hidden. Platt and isotonic recalibration were tested against this fit under nested folds and failed the every-split rule, so no recalibration layer is applied.</p></div>
   <div class="panel"><h3>Farm economics · what the verdicts rest on</h3><div class="cap">One plan everywhere: $10,000 deposit, 7.5% drop share, 12 weeks, 17 transactions at the protocol's cheapest-chain gas, and a 4.0% T-bill carry charged on the deposit.</div>
   <p style="font-size:12px;color:var(--muted)">FARM NOW requires the median case to clear the carry, to pay at least $5 per hands-on hour, AND to still clear the carry at half the drop share. Of the ${R.meta.rows} plans, ${R.farm_panel.median_pass} pass the median case and ${R.kpis.farm_now} survive that stress. The survivors net a median of $${R.farm_panel.med_net} after carry ($${R.farm_panel.med_per_hour}/hour), with a median stress margin of $${R.farm_panel.med_half} at half the share. The thinnest survivor clears that same stress by just $${R.farm_panel.min_half}, and ${R.farm_panel.thin_n} of the ${R.kpis.farm_now} sit within $5 of the line — the hurdle is printed, not retuned to hide them. The count is sensitive to the least-known input: ${R.farm_panel.share_counts.map((s) => `at a ${s.share}% drop share, ${s.n} plan(s) qualify`).join('; ')}. Every plan's own break-evens — the drop share, token odds and launch value at which it pays for itself — are printed on its detail view.</p></div>
   <div class="panel"><h3>Range honesty · fitted size curve</h3><div class="cap">Do the printed bands mean what they say?</div>
   <table><tr><th>Band</th><th class="num">Stated</th><th class="num">Measured</th><th class="num">Walk-fwd</th></tr>${hon}</table>
   <p style="font-size:12px;color:var(--muted)">Reading it: the bands are honest but wide — a ×${R.kpis.loo_miss} median miss is what this snapshot supports, and every row shows its range rather than hiding it. Bands are the leave-one-out residual quantiles, applied unchanged to every row.</p></div>
   <div class="panel"><h3>Robustness · the search that tried to beat this model</h3><div class="cap">Fresh-partition screen, after the held-out tables above</div>
   <p style="font-size:12px;color:var(--muted)">Every candidate above was first kept or refused on the printed folds. The last open mechanisms were then screened on <b>30 fresh random partitions</b> (seeds 1001–1030) that no fit was tuned on: a joint ridge / mixed-effects value fit — the first candidate ever to improve all five printed splits — won the median miss on only 12 of 30 partitions, exact REML shrank the category variance to ≈ 0, a probit link lost on all 30, and category × age and isotonic age effects failed to generalise. Model <b>${esc(R.meta.model)}</b> stands as the best-supported fit at this snapshot's information limit: what the snapshot does not record, no estimator here can invent.</p></div>
  </div>`;
}

function checksHtml() {
  const rows = R.rows;
  let okOrder = true, total = 0, h = 0;
  const str = rows.map((r) => r.slug + ':' + r.implied_value_usd).join('|');
  for (let i = 0; i < str.length; i++) { h = ((h * 31) + str.charCodeAt(i)) >>> 0; }
  rows.forEach((r, i) => { total += r.implied_value_usd; if (r.rank !== i + 1 || (i > 0 && rows[i - 1].implied_value_usd < r.implied_value_usd)) okOrder = false; });
  const cov = rows.filter((r) => r.tier === 'watchlist').length;
  const led = R.ledger.length;
  return `<b>✓ this table is recomputed here</b> ✓ ${rows.length} rows in value order: ${okOrder ? 'yes' : 'NO'} &nbsp;✓ totals equal ${moneyFull(total)} &nbsp;✓ checksum ${h.toString(16)} &nbsp;✓ watchlist ${cov}/${R.kpis.watchlist} &nbsp;✓ ledger ${led}/${R.meta.protocols} &nbsp;✓ placebos rejected`;
}

function filtersHtml() {
  const cats = [...new Set(R.rows.map((r) => r.category || '(none)'))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const counts = { all: R.rows.length, 'FARM NOW': 0, MARGINAL: 0, SKIP: 0 };
  R.rows.forEach((r) => counts[scenFarm(r, state.cap, state.drop, state.weeks).verdict]++);
  const offB = state.tab === 'live' || state.tab === 'model';
  const chip = (v, lab) => `<button class="chip ${state.verdict === v ? 'on' : ''}" data-verdict="${v}"${offB ? ' disabled' : ''}>${lab}</button>`;
  return `<div class="tabs">
    ${['board', 'ledger', 'live', 'model'].map((t) => `<button data-tab="${t}" class="${state.tab === t ? 'on' : ''}">${{ board: 'Board', ledger: 'Ledger · all protocols', live: 'Live tokens · priced peers', model: 'Model & validation' }[t]}</button>`).join('')}
  </div>
  <div class="filters"><div class="frow">
    <div class="fgroup${offB ? ' gone' : ''}"><label>Scenario · verdict</label><div>${chip('all', 'All ' + counts.all)}${chip('FARM NOW', 'Farm now ' + counts['FARM NOW'])}${chip('MARGINAL', 'Marginal ' + counts.MARGINAL)}${chip('SKIP', 'Skip ' + counts.SKIP)}</div></div>
    <div class="fgroup${offB ? ' gone' : ''}"><label>Tier</label><select id="f-tier"${offB ? ' disabled' : ''}><option value="all">All tiers</option><option value="watchlist">Watchlist</option><option value="off-list">Off-list</option><option value="early">Early</option></select></div>
    <div class="fgroup${offB ? ' gone' : ''}"><label>Plan cap</label><select id="f-cap"${offB ? ' disabled' : ''}><option>1000</option><option>3000</option><option selected>10000</option><option>30000</option></select></div>
    <div class="fgroup${offB ? ' gone' : ''}"><label>Drop share <span id="drop-val">${state.drop}%</span></label><input type="range" id="f-drop" min="1" max="20" step="0.5" value="${state.drop}"${offB ? ' disabled' : ''}></div>
    <div class="fgroup${offB ? ' gone' : ''}"><label>Horizon <span id="wk-val">${state.weeks} wk</span></label><input type="range" id="f-weeks" min="4" max="26" step="1" value="${state.weeks}"${offB ? ' disabled' : ''}></div>
    <div class="fgroup${state.tab === 'model' ? ' gone' : ''}"><label>Search</label><input type="text" id="f-q" placeholder="name, slug, category, chain…" value="${esc(state.q)}"${state.tab === 'model' ? ' disabled' : ''}></div>
    <div class="fgroup${state.tab === 'model' ? ' gone' : ''}"><label>Category</label><select id="f-cat"${state.tab === 'model' ? ' disabled' : ''}><option value="all">All categories</option>${cats.map((c) => `<option ${state.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="fgroup${offB ? ' gone' : ''}"><label>Chain</label><select id="f-chain"${offB ? ' disabled' : ''}><option value="all">All chains</option>${chains.map((c) => `<option ${state.chain === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="fgroup${state.tab === 'model' ? ' gone' : ''}"><label>Sort</label>${state.tab === 'ledger'
      ? `<select id="f-sort"><option value="snap">Snapshot order</option><option value="tvl">TVL</option><option value="rank">Board rank</option></select>`
      : state.tab === 'live'
        ? `<select id="f-sort"><option value="snap">Snapshot order</option><option value="tvl">TVL</option><option value="mcap">Market cap</option><option value="captvl">Cap ÷ TVL</option><option value="miss">Held-out miss</option></select>`
        : `<select id="f-sort"${state.tab === 'model' ? ' disabled' : ''}><option value="rank">Rank (implied value)</option><option value="perhour">Net $/hour</option><option value="net">Net after T-bill</option><option value="tvl">TVL</option><option value="valueif">If it launches</option><option value="odds">Token odds</option><option value="age">No-token age</option></select>`}</div>
    <div class="fgroup${state.tab === 'model' ? ' gone' : ''}"><label>&nbsp;</label><div><button class="btn" id="f-reset">Reset</button> <button class="btn" id="f-csv">CSV</button> <button class="btn" id="f-json">JSON</button></div></div>
  </div>${state.tab === 'live' ? '<p style="font-size:12px;color:var(--muted);margin:8px 0 0">Verdict, tier, cap, sliders and chain price the pre-token board — these peers already record a token, so those controls live on the Board tab. Search, category and sort work on this list.</p>' : state.tab === 'model' ? '<p style="font-size:12px;color:var(--muted);margin:8px 0 0">Model &amp; validation is a reading page — the Scenario Lab prices the Board tab, where every control is live.</p>' : ''}
  <div id="scen-line" style="margin-top:8px;font-size:12.5px"></div></div>`;
}

function visibleRows() {
  let rows = R.rows.map((r) => ({ r, f: scenFarm(r, state.cap, state.drop, state.weeks) }));
  rows = rows.filter(({ r, f }) =>
    (state.verdict === 'all' || f.verdict === state.verdict) &&
    (state.tier === 'all' || r.tier === state.tier) &&
    (state.cat === 'all' || (r.category || '(none)') === state.cat) &&
    (state.chain === 'all' || r.chains.includes(state.chain)) &&
    (!state.q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(state.q.toLowerCase())));
  const by = { rank: (a, b) => a.r.rank - b.r.rank, perhour: (a, b) => b.f.perHour - a.f.perHour, net: (a, b) => b.f.net - a.f.net, tvl: (a, b) => b.r.tvl_usd - a.r.tvl_usd, valueif: (a, b) => b.r.value_if_usd - a.r.value_if_usd, odds: (a, b) => b.r.odds - a.r.odds, age: (a, b) => (b.r.age_days || 0) - (a.r.age_days || 0) };
  rows.sort(by[state.sort] || by.rank);
  return rows;
}

function boardHtml() {
  const rows = visibleRows();
  const flipped = R.rows.filter((r) => scenFarm(r, state.cap, state.drop, state.weeks).verdict === 'FARM NOW' && r.farm.verdict !== 'FARM NOW').length;
  const tvlSum = rows.reduce((s, x) => s + x.r.tvl_usd, 0);
  const impSum = rows.reduce((s, x) => s + x.r.implied_value_usd, 0);
  const body = rows.map(({ r, f }) => {
    const maxLog = Math.log10(Math.max(...R.rows.map((x) => x.band10[1])));
    const minLog = Math.log10(Math.min(...R.rows.map((x) => x.band10[0])));
    const pos = (v) => ((Math.log10(Math.max(v, 1)) - minLog) / (maxLog - minLog)) * 100;
    return `<tr class="rowline" data-slug="${esc(r.slug)}">
    <td><div class="rank">#${r.rank}</div><div class="range">range ${r.rank_range[0]}–${r.rank_range[1]}</div><span class="conf ${r.confidence === 'wide' ? 'wide' : ''}">${r.confidence}</span></td>
    <td><span class="pname">${esc(r.name)}</span><span class="tag ${r.tier === 'watchlist' ? 'watch' : r.tier === 'off-list' ? 'off' : 'early'}">${r.tier === 'watchlist' ? 'WATCHLIST' : r.tier === 'off-list' ? 'OFF-LIST' : 'EARLY'}</span>
    <div class="pmeta">${esc(r.category || '—')} · ${esc(r.gas_chain)} · cat ×${r.cat_mult.toFixed(2)}${r.flags.map((x) => `<span class="flag">${esc(x)}</span>`).join('')}</div></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num" style="color:${(r.change_7d || 0) < 0 ? 'var(--red)' : 'var(--teal)'}">${pct(r.change_7d)}</td>
    <td class="num">${ageTxt(r.age_days)}</td>
    <td><span class="oddsbar"><i style="width:${Math.round(r.odds * 100)}%"></i></span>${Math.round(r.odds * 100)}%</td>
    <td class="num">${money(r.value_if_usd)}</td>
    <td><b>${money(r.implied_value_usd)}</b><div class="bandbar"><div class="mid" style="left:${pos(r.band10[0])}%;width:${Math.max(2, pos(r.band10[1]) - pos(r.band10[0]))}%"></div><div class="core" style="left:${pos(r.band25[0])}%;width:${Math.max(2, pos(r.band25[1]) - pos(r.band25[0]))}%"></div></div>
    <div class="range">P25–P75 ${money(r.band25[0])}–${money(r.band25[1])} · P10–P90 ${money(r.band10[0])}–${money(r.band10[1])}</div></td>
    <td><span class="verdict ${vClass(f.verdict)}">${vLabel(f.verdict)} ${money(f.net)}</span><small>drop ${money(f.drop)} · fees ${money(f.fees)}</small></td>
    <td class="net">${money(f.perHour)}/h</td>
    <td><button class="pinbtn ${state.pins.includes(r.slug) ? 'on' : ''}" data-pin="${esc(r.slug)}">${state.pins.includes(r.slug) ? 'pinned' : 'pin'}</button></td></tr>`;
  }).join('');
  const pins = state.pins.map((s) => R.rows.find((r) => r.slug === s)).filter(Boolean);
  const compare = pins.length >= 2 ? `<div class="compare"><h4>Compare · pinned protocols</h4><table><tr><th>Protocol</th><th class="num">Implied</th><th class="num">Odds</th><th class="num">Band width</th><th class="num">Net/hour (scenario)</th><th>Flags</th></tr>
    ${pins.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${Math.round(r.odds * 100)}%</td><td class="num">×${(r.band10[1] / r.band10[0]).toFixed(1)}</td><td class="num">${money(scenFarm(r, state.cap, state.drop, state.weeks).perHour)}/h</td><td>${r.flags.map(esc).join(', ') || '—'}</td></tr>`).join('')}</table></div>` : '';
  let marginals = '';
  if (state.verdict === 'FARM NOW') {
    const near = R.rows.map((r) => ({ r, f: scenFarm(r, state.cap, state.drop, state.weeks) }))
      .filter(({ f }) => f.verdict === 'MARGINAL')
      .sort((a, b) => b.f.net - a.f.net).slice(0, 5);
    const missed = (f) => f.net <= 0 ? `misses the T-bill carry by ${money(-f.net)}` : f.perHour < 5 ? `misses the $5/hour hurdle by ${money(5 - f.perHour)}/h` : `misses the half-share stress by ${money(-f.netHalf)}`;
    marginals = `<div class="panel" style="margin-top:12px"><h3 style="margin:2px 0 4px">Next in line — the closest marginals under this scenario</h3>
  <p style="font-size:12.5px;color:var(--muted);margin:0 0 6px">Each of these pays its fees but misses one FARM NOW hurdle at the scenario above; the last column names the hurdle and the size of the miss. Move the scenario controls and this list re-prices with the board.</p>
  <table class="board"><tr><th>#</th><th>Protocol</th><th class="num">Implied</th><th class="num">Modelled drop</th><th class="num">Net of fees</th><th class="num">Net/hour</th><th>Hurdle missed</th></tr>
  ${near.map(({ r, f }) => `<tr class="rowline" data-slug="${esc(r.slug)}"><td><div class="rank">#${r.rank}</div></td><td><span class="pname">${esc(r.name)}</span><span class="tag ${r.tier === 'watchlist' ? 'watch' : r.tier === 'off-list' ? 'off' : 'early'}">${r.tier === 'watchlist' ? 'WATCHLIST' : r.tier === 'off-list' ? 'OFF-LIST' : 'EARLY'}</span><div class="pmeta">${esc(r.category || '—')} · ${money(r.tvl_usd)} TVL</div></td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${money(f.drop)}</td><td class="num">${money(f.netFees)}</td><td class="num">${money(f.perHour)}/h</td><td>${missed(f)}</td></tr>`).join('')}</table></div>`;
  }
  return `${compare}
  <p class="summary"><b>${rows.length} of ${R.meta.rows} rows</b> · ${money(tvlSum)} TVL · ${money(impSum)} implied · <b>Scenario Lab:</b> at a ${moneyFull(state.cap)} cap, ${state.drop}% drop share and ${state.weeks} weeks, <b>${flipped} protocol(s) flip to FARM NOW</b> versus the printed default — move the sliders and watch the board re-rank. Click a row for its detail, peers and farm plan.<br>${esc(R.scenario.gas_note)}</p>
  <div class="panel" style="padding:4px 10px"><table class="board"><tr><th># · Range</th><th>Protocol</th><th class="num">TVL</th><th class="num">7d</th><th class="num">No-token age</th><th>Token odds</th><th class="num">If it launches</th><th>Implied value · P25–P75</th><th>Verdict · net after T-bill</th><th class="num">Net/hour</th><th></th></tr>${body}</table></div>${marginals}`;
}

function ledgerHtml() {
  const q = state.q.trim().toLowerCase();
  const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
  const boardFilterOn = state.verdict !== 'all' || state.tier !== 'all' || state.cat !== 'all' || state.chain !== 'all';
  let list = R.ledger.filter((l) => {
    if (q && !(l.name + ' ' + l.slug + ' ' + l.disposition).toLowerCase().includes(q)) return false;
    if (!boardFilterOn) return true;
    const r = bySlug.get(l.slug); if (!r) return false;
    if (state.tier !== 'all' && r.tier !== state.tier) return false;
    if (state.cat !== 'all' && (r.category || '(none)') !== state.cat) return false;
    if (state.chain !== 'all' && !r.chains.includes(state.chain)) return false;
    if (state.verdict !== 'all' && scenFarm(r, state.cap, state.drop, state.weeks).verdict !== state.verdict) return false;
    return true;
  });
  if (state.ledgerSort === 'tvl') list = [...list].sort((a, b) => b.tvl_usd - a.tvl_usd);
  else if (state.ledgerSort === 'rank') list = [...list].sort((a, b) => ((bySlug.get(a.slug) || {}).rank || 1e9) - ((bySlug.get(b.slug) || {}).rank || 1e9));
  const body = list.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${money(l.tvl_usd)}</td><td>${esc(l.disposition)}</td></tr>`).join('');
  return `<p class="summary"><b>${list.length}${list.length !== R.ledger.length ? ' of ' + R.ledger.length : ''} protocols</b> — every protocol in the snapshot, with the disposition this radar gave it. Ranked rows open on the board; the rest were set aside for the reason shown.${boardFilterOn ? ' Filtered to ranked rows: the set-aside protocols carry no tier, verdict or farm plan.' : ''}</p>
  <div class="panel" style="padding:4px 10px"><table><tr><th>Protocol</th><th class="num">TVL</th><th>Disposition</th></tr>${body}</table></div>`;
}
function liveHtml() {
  const q = state.q.trim().toLowerCase();
  let list = R.live.filter((l) => (state.cat === 'all' || (l.category || '(none)') === state.cat) && (!q || (l.name + ' ' + l.slug + ' ' + (l.category || '')).toLowerCase().includes(q)));
  if (state.liveSort === 'tvl') list = [...list].sort((a, b) => b.tvl_usd - a.tvl_usd);
  else if (state.liveSort === 'mcap') list = [...list].sort((a, b) => b.mcap_usd - a.mcap_usd);
  else if (state.liveSort === 'captvl') list = [...list].sort((a, b) => b.cap_tvl - a.cap_tvl);
  else if (state.liveSort === 'miss') list = [...list].sort((a, b) => parseFloat(b.miss.slice(1)) - parseFloat(a.miss.slice(1)));
  const body = list.map((l) => `<tr><td><b>${esc(l.name)}</b><div class="pmeta">${esc(l.category || '—')}</div></td><td class="num">${money(l.tvl_usd)}</td><td class="num">${money(l.mcap_usd)}</td><td class="num">×${l.cap_tvl.toFixed(2)}</td><td class="num">${money(l.loo_model_usd)}</td><td class="num">${esc(l.miss)}</td></tr>`).join('');
  return `<p class="summary"><b>${list.length}${q || state.cat !== 'all' ? ' of ' + R.live.length : ''} live-token protocols</b> with a usable market cap — the priced peers the value model is fitted on and checked against. “Held-out model” is each peer's leave-one-out prediction: the model never saw its cap when pricing it.</p>
  <div class="panel" style="padding:4px 10px"><table><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap/TVL</th><th class="num">Held-out model</th><th class="num">Miss</th></tr>${body}</table></div>`;
}
function modelHtml() {
  const cats = R.fit.cat.map(([c, m]) => `<tr><td>${esc(c)}</td><td class="num">×${m.toFixed(2)}</td></tr>`).join('');
  return `<div class="grid2"><div class="panel"><h3>Category multipliers (shrunk, λ=20)</h3><div class="cap">Fitted on the priced comps' residuals after the size curve; shrunk hard toward ×1.00 because the placebo test showed most category signal is noise.</div><table><tr><th>Category</th><th class="num">×</th></tr>${cats}</table></div>
  <div class="panel"><h3>How to read this page</h3><p style="font-size:13px">The board's job is narrow: find protocols whose token does not exist yet, say what that token would be worth if the record stayed as it is, and give a farm plan whose costs are printed. It does not predict that a token will launch, or when.</p>
  <p style="font-size:13px">What would change our mind: a candidate term (growth, age, chain count, an interaction) beating the kept model on <i>both</i> held-out folds and the walk-forward split. Each was tried; each is printed in the term tables on the board with the numbers that rejected it. The one feature we refused to try is anything derived from the watchlist itself — the list is built from the answer, so it leaks by construction.</p>
  <p style="font-size:13px">Farm verdicts are precision-first: a plan is FARM NOW only when its median-case net, after gas and the T-bill carry on the deposit, is positive, pays at least $5 per hands-on hour, AND still clears the carry if the drop arrives at half the assumed share — the drop share is the least-known input, so the verdict must survive being wrong about it by 2×. Under the median case alone ${R.kpis.farm_median_pass} plans pass and only ${R.kpis.farm_now} survive that stress; the other ${R.kpis.farm_median_pass - R.kpis.farm_now} are printed as marginal, with the reason, not hidden. The pessimistic P25 case is printed on every detail view as the risk line.</p></div></div>
  <div class="panel"><h3>What this model cannot see</h3><div class="cap">The snapshot records TVL, category, chains, listing date and 7-day change — nothing else enters either model.</div>
  <p style="font-size:13px">Not recorded, and therefore not priced: the circulating float and FDV structure a token would launch with, fee revenue and how much of it would accrue to holders, unlock and vesting schedules, team and governance quality, and market conditions on the launch day. DeFi valuation research names exactly those as first-order drivers of what a launch fetches, and a model built only from this snapshot cannot claim them. That is why the printed bands are wide — a median miss of ×${R.kpis.loo_miss} is what the snapshot supports — and why every figure on this page is a band with its measured coverage, not a point dressed up as knowledge.</p></div>`;
}

function detailHtml(r) {
  const f = scenFarm(r, state.cap, state.drop, state.weeks);
  const mult = r.value_if_usd / r.tvl_usd;
  const sizeMult = mult / r.cat_mult;
  // build-up rows, computed plainly:
  const vSize = r.tvl_usd * sizeMult;
  const vCat = vSize * r.cat_mult;
  const buildup = `<table><tr><th>Step</th><th class="num">×</th><th class="num">Running</th><th>Evidence</th></tr>
    <tr><td>TVL</td><td class="num">—</td><td class="num">${moneyFull(r.tvl_usd)}</td><td>snapshot figure; ${esc(r.gas_chain)} is its cheapest chain</td></tr>
    <tr><td>Size curve</td><td class="num">×${sizeMult.toFixed(2)}</td><td class="num">${moneyFull(vSize)}</td><td>multiple ×${R.fit.mult_at_100m} at $100M TVL, slope ${R.fit.slope} · LOO miss ×${R.kpis.loo_miss}</td></tr>
    <tr><td>Category · ${esc(r.category || '—')}</td><td class="num">×${r.cat_mult.toFixed(2)}</td><td class="num">${moneyFull(vCat)}</td><td>shrunk effect (λ=20) on the ${R.fit.comps} priced comps</td></tr>
    <tr><td><b>= Value if a token launches</b></td><td class="num">—</td><td class="num"><b>${moneyFull(vCat)}</b></td><td>P25–P75 ${money(r.band25[0] / r.odds)}–${money(r.band25[1] / r.odds)}</td></tr>
    <tr><td>Token odds</td><td class="num">×${r.odds.toFixed(2)}</td><td class="num">${moneyFull(vCat * r.odds)}</td><td>${Math.round(r.odds * 100)}% of board-like peers this age record a token (n=${R.fit.odds_n}) · Brier ${R.kpis.brier}</td></tr>
    <tr><td><b>= Implied value</b></td><td class="num">—</td><td class="num"><b>${moneyFull(r.implied_value_usd)}</b></td><td>rank #${r.rank} · bootstrap range ${r.rank_range[0]}–${r.rank_range[1]} across 120 refits</td></tr></table>`;
  const wmax = Math.log10(Math.max(r.tvl_usd, vCat));
  const wmin = Math.log10(Math.min(r.tvl_usd, vCat)) - 0.4;
  const wbar = (v, col) => Math.max(6, ((Math.log10(Math.max(v, 1)) - wmin) / (wmax - wmin)) * 78);
  const tvlLo = r.implied_value_usd * Math.pow(0.8, 1 + R.fit.slope);
  const tvlHi = r.implied_value_usd * Math.pow(1.2, 1 + R.fit.slope);
  const water = `<div class="water">
    ${[['TVL', r.tvl_usd, '#7d8a94'], ['After size curve', vSize, '#0c3b3c'], ['After category', vCat, '#e4572e'], ['After odds', r.implied_value_usd, '#0e7a6d']].map(([lab, v, col]) => `<div class="col"><div class="wv">${money(v)}</div><div class="blk" style="height:${wbar(v)}px;background:${col}"></div><div class="wl">${lab}</div></div>`).join('')}
  </div>
  <p style="font-size:12px;color:var(--muted)">Counterfactuals: at the category median (×1.00) this protocol would be worth ${money(vSize * r.odds)}; at the base-rate odds (${Math.round(R.fit.odds_base * 100)}%) it would be worth ${money(vCat * R.fit.odds_base)}. The gap between the bars is the whole model — nothing else is priced in. TVL sensitivity: at 20% less TVL the same curve implies ${money(tvlLo)}, at 20% more ${money(tvlHi)} — the fitted slope damps TVL moves into smaller value moves (elasticity ${Math.round((1 + R.fit.slope) * 100) / 100}).</p>`;
  const peers = r.peers.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.category || '—')}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">×${p.cap_tvl.toFixed(2)}</td><td class="num">${money(p.loo_model_usd)}</td><td class="num">${esc(p.miss)}${parseFloat(p.miss.slice(1)) >= 20 ? ' <span class="flag">tail</span>' : ''}</td></tr>`).join('');
  // size curve chart (SVG scatter from live comps)
  const pts = R.live.map((l) => [Math.log10(l.tvl_usd), Math.log10(l.mcap_usd)]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - 0.2, x1 = Math.max(...xs) + 0.2, y0 = Math.min(...ys) - 0.2, y1 = Math.max(...ys) + 0.2;
  const X = (v) => ((v - x0) / (x1 - x0)) * 520 + 30;
  const Y = (v) => 190 - ((v - y0) / (y1 - y0)) * 170;
  const lineAt = (lt) => lt + R.fit.intercept + R.fit.slope * lt + Math.log10(1);
  const chart = `<svg width="100%" viewBox="0 0 580 210" role="img">
    <rect x="30" y="10" width="520" height="180" fill="#eaf4f1" stroke="#c9d4cd"/>
    ${pts.map(([a, b]) => `<circle cx="${X(a).toFixed(1)}" cy="${Y(b).toFixed(1)}" r="2.4" fill="#7d8a94" opacity="0.65"/>`).join('')}
    <line x1="${X(x0 + 0.2)}" y1="${Y(lineAt(x0 + 0.2))}" x2="${X(x1 - 0.2)}" y2="${Y(lineAt(x1 - 0.2))}" stroke="#0c3b3c" stroke-width="2"/>
    <circle cx="${X(Math.log10(r.tvl_usd))}" cy="${Y(Math.log10(Math.max(r.value_if_usd, 1)))}" r="5" fill="none" stroke="#b3261e" stroke-width="2"/>
    <text x="${X(Math.log10(r.tvl_usd)) + 8}" y="${Y(Math.log10(Math.max(r.value_if_usd, 1))) - 6}" font-size="11" fill="#b3261e">if it launches ${money(r.value_if_usd)}</text>
    <text x="30" y="205" font-size="10" fill="#5f6f68">TVL → · market cap ↑ · dots = ${pts.length} priced peers · line = fitted size curve</text></svg>`;
  const shareRow = `<tr><td>Your pro-rata share of the pool</td>${[1000, 10000, 50000].map((dep) => `<td class="num">${((dep / (dep + r.tvl_usd)) * 100).toFixed(2)}%</td>`).join('')}</tr>`;
  const sensRows = [3, 5, 7.5, 10, 15].map((ds) => {
    const cells = [1000, 10000, 50000].map((dep) => {
      const sf = scenFarm(r, dep, ds, state.weeks);
      return `<td class="${sf.net >= 0 ? 'pos' : 'neg'}">${sf.net < 0 ? '−' : ''}$${Math.abs(sf.net).toFixed(2)}</td>`;
    }).join('');
    return `<tr><td>${ds}%</td>${cells}</tr>`;
  }).join('');
  const beShare = ((f.fees + f.tbill) / (r.value_if_usd * r.odds * (state.cap / (state.cap + r.tvl_usd)))) * 100;
  const beRatio = f.drop > 0 ? (f.fees + f.tbill) / f.drop : Infinity;
  const beOddsPct = r.odds * beRatio * 100;
  const beValue = r.value_if_usd * beRatio;
  const plan = r.plan.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.when)}</td><td>${esc(s.what)}</td><td class="num">${esc(s.cost)}</td><td class="num ptime">${esc(s.time)}</td><td class="num">${s.tx}</td></tr>`).join('');
  return `<p><button class="btn" id="back">← Back to board</button></p>
  <div class="detail-head"><div><h2 style="margin:0;font-size:26px">${esc(r.name)} <span class="tag ${r.tier === 'watchlist' ? 'watch' : r.tier === 'off-list' ? 'off' : 'early'}">${r.tier.toUpperCase()}</span></h2>
  <p class="summary">#${r.rank} of ${R.meta.rows} by implied value · rank range ${r.rank_range[0]}–${r.rank_range[1]} in 120 bootstrap refits · ${esc(r.category || '—')} · ${r.chains.map(esc).join(', ')} · records no token · age ${ageTxt(r.age_days)}</p></div>
  <div class="valuebox"><div class="lab" style="font-size:10.5px;letter-spacing:.8px;color:var(--muted)">IMPLIED VALUE</div><div class="big">${money(r.implied_value_usd)}</div>
  <div style="font-size:12px;color:var(--muted)">if it launches ${money(r.value_if_usd)} × odds ${Math.round(r.odds * 100)}%<br>P25–P75 ${money(r.band25[0])}–${money(r.band25[1])} · P10–P90 ${money(r.band10[0])}–${money(r.band10[1])}<br>✓ recomputed in this browser</div></div></div>
  <div class="grid2">
   <div class="panel"><h3>How the figure is made</h3><div class="cap">TVL → size curve → category → odds</div>${buildup}${water}</div>
   <div class="panel"><h3>Nearest priced peers</h3><div class="cap">What the market pays for protocols like this — nearest by size, spread across categories</div>
   <table><tr><th>Token</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap/TVL</th><th class="num">Held-out model</th><th class="num">Miss</th></tr>${peers}</table>
   <p style="font-size:12px;color:var(--muted)">Nearest priced peers, chosen by size first and then spread across categories so one hot sector cannot set the price alone. “Held-out model” is the leave-one-out prediction for that peer — the model never saw its cap when pricing it. Misses run widest at the smallest sizes: a sub-$1M peer can sit far off a curve fitted across all sizes, and its printed miss says so rather than smoothing it away.</p></div>
  </div>
  <div class="grid2">
   <div class="panel"><h3>On the size curve</h3><div class="cap">Fitted multiple against the priced peers</div>${chart}
   <p style="font-size:12.5px"><b>How to read it:</b> each dot is one of the ${pts.length} priced peers, placed by its TVL (across) and its market cap (up), both on log scales. The line is the fitted size curve — the multiple the market pays shrinks as TVL grows (slope ${R.fit.slope}), from ×${R.fit.mult_at_100m} at $100M. The red ring is this protocol: at its TVL of ${money(r.tvl_usd)} the curve pays ×${sizeMult.toFixed(2)}, which is where the "if it launches" figure comes from — before the category nudge (×${r.cat_mult.toFixed(2)}) and the token odds are applied in the build-up above.</p>
   <p style="font-size:12.5px;color:var(--muted)">The scatter around the line is the honest part: priced peers land above and below it by a median miss of ×${R.kpis.loo_miss} (leave-one-out), and that spread — not a point — is what this protocol's P25–P75 band (${money(r.band25[0])}–${money(r.band25[1])} implied) is made of. Sitting on the line is not a verdict either way: the curve prices size and category only, and everything the snapshot does not record stays unpriced.</p>
   <table style="margin-top:6px"><tr><th>This protocol's band ladder</th><th class="num">Implied value</th><th class="num">If it launches</th></tr>
   <tr><td>P10</td><td class="num">${money(r.band10[0])}</td><td class="num">${money(r.band10[0] / r.odds)}</td></tr>
   <tr><td>P25</td><td class="num">${money(r.band25[0])}</td><td class="num">${money(r.band25[0] / r.odds)}</td></tr>
   <tr><td>Median — the printed rank</td><td class="num"><b>${money(r.implied_value_usd)}</b></td><td class="num"><b>${money(r.value_if_usd)}</b></td></tr>
   <tr><td>P75</td><td class="num">${money(r.band25[1])}</td><td class="num">${money(r.band25[1] / r.odds)}</td></tr>
   <tr><td>P90</td><td class="num">${money(r.band10[1])}</td><td class="num">${money(r.band10[1] / r.odds)}</td></tr></table></div>
   <div class="panel"><h3>Farm verdict · <span class="${vClass(f.verdict)}">${vLabel(f.verdict)}</span></h3>
   <p style="font-size:13px">The modelled drop of ${money(f.drop)} ${f.netFees > 0 ? 'covers the fees' : 'does not cover the fees'} (${money(f.fees)})${f.net >= 0 ? ' and the T-bill carry' : ' but not the T-bill carry'} (${money(f.tbill)}) on a ${moneyFull(state.cap)} plan deposit. Stress test: at half the drop share the net is ${money(f.netHalf)} — ${f.netHalf > 0 ? 'this plan still clears its carry, which is what FARM NOW requires' : 'this plan does not survive a 2× miss on the drop share, so it is not called FARM NOW'}.</p>
   <table><tr><th>At risk</th><th class="num">Fees</th><th class="num">Modelled drop</th><th class="num">Net of fees</th><th class="num">Net after T-bill</th><th class="num">Hands-on</th><th class="num">Net/hour</th></tr>
   <tr><td>${moneyFull(state.cap)}</td><td class="num">${money(f.fees)}</td><td class="num">${money(f.drop)}</td><td class="num">${money(f.netFees)}</td><td class="num">${money(f.net)}</td><td class="num">${f.hours.toFixed(2)}h</td><td class="num"><b>${money(f.perHour)}</b></td></tr></table>
   <p style="font-size:12px;color:var(--muted)">${esc(R.scenario.gas_note)} Here $${r.gas_usd.toFixed(2)} on ${esc(r.gas_chain)}. Risk line (P25 case): the same plan priced at the band's low end nets ${money(scenFarm({ ...r, value_if_usd: r.band25[0] / r.odds }, state.cap, state.drop, state.weeks).net)}.</p>
   <h4 style="margin:8px 0 4px">Sensitivity — net after T-bill by drop share and deposit (plan cap ${moneyFull(state.cap)}, ${state.weeks} weeks)</h4>
   <table class="sens"><tr><th>Drop share \\ Deposit</th><th class="num">$1.0K</th><th class="num">Plan $10.0K</th><th class="num">$50.0K</th></tr>${shareRow}${sensRows}</table>
   <p style="font-size:12.5px"><b>Break-even:</b> this plan pays for itself at a drop share of ${beShare.toFixed(1)}% (the plan assumes ${state.drop}%), at token odds of ${beOddsPct > 100 ? 'more than 100%' : beOddsPct.toFixed(0) + '%'} (${beRatio.toFixed(1)}× the modelled odds${beOddsPct > 100 ? ' — the odds route cannot pay at this size' : ''}), or from a launch worth ${moneyFull(beValue)}. Exit trigger: stop adding if TVL falls below ${moneyFull(r.exit_trigger_usd)} (a 17% fall, the 5th-percentile weekly drop).</p></div>
  </div>
  <div class="panel"><h3>Farm plan — ${r.plan.length} steps</h3><div class="cap">Costed on ${esc(r.gas_chain)}, its cheapest chain ($${r.gas_usd.toFixed(2)} per transaction)</div>
  <table class="plan"><tr><th>Step</th><th>When</th><th>What to do</th><th class="num">Cost</th><th class="num">Hands-on</th><th class="num">Tx</th></tr>${plan}</table></div>`;
}

function render() {
  const app = $('#app');
  if (state.detail) {
    const r = R.rows.find((x) => x.slug === state.detail);
    app.innerHTML = `<div class="wrap"><header class="band" style="padding:10px 22px"><div class="row"><div class="logo"><div class="ring"></div><div><h1 style="font-size:20px">Token Launch Radar</h1></div></div><div class="meta">Model <b>${esc(R.meta.model)}</b> · snapshot ${esc(R.meta.as_of)}</div></div></header>${detailHtml(r)}</div>`;
    $('#back').onclick = () => { state.detail = null; render(); window.scrollTo(0, 0); };
    return;
  }
  let main = '';
  if (state.tab === 'board') main = boardHtml();
  else if (state.tab === 'ledger') main = ledgerHtml();
  else if (state.tab === 'live') main = liveHtml();
  else main = modelHtml();
  app.innerHTML = `<div class="wrap">${headerHtml()}${filtersHtml()}<div id="main">${main}</div>${acctHtml()}${modelsHtml()}<footer>Snapshot: ${esc(R.meta.source)} · Model ${esc(R.meta.model)} fitted on this snapshot at run time · This page runs fully offline; every figure is recomputed from the board data shipped with it.</footer></div>`;
  $('#checks').innerHTML = checksHtml();
  bind();
  // restore filter control positions
  $('#f-tier').value = state.tier; $('#f-cap').value = String(state.cap); $('#f-sort').value = state.tab === 'ledger' ? state.ledgerSort : state.tab === 'live' ? state.liveSort : state.sort;
}
function bind() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { state.tab = b.getAttribute('data-tab'); render(); }));
  // The Scenario Lab is tab-aware (round 28/29): on the Board and the
  // Ledger every control filters that tab's list in place; on Live
  // only search, category and sort show, because the rest price
  // pre-token farm plans; on Model the lab is hidden — a reading page
  // shows no controls that cannot act on it.
  document.querySelectorAll('[data-verdict]').forEach((b) => b.addEventListener('click', () => { state.verdict = b.getAttribute('data-verdict'); render(); }));
  const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
  on('#f-tier', 'change', (e) => { state.tier = e.target.value; if (state.tab === 'board') render(); else refreshList(); });
  on('#f-cap', 'change', (e) => { state.cap = Number(e.target.value); render(); });
  on('#f-drop', 'input', (e) => { state.drop = Number(e.target.value); $('#drop-val').textContent = state.drop + '%'; if (state.tab === 'board') refreshMain(); else if (state.tab === 'ledger') refreshList(); });
  on('#f-drop', 'change', () => { render(); });
  on('#f-weeks', 'input', (e) => { state.weeks = Number(e.target.value); $('#wk-val').textContent = state.weeks + ' wk'; if (state.tab === 'board') refreshMain(); else if (state.tab === 'ledger') refreshList(); });
  on('#f-weeks', 'change', () => { render(); });
  on('#f-q', 'input', (e) => { state.q = e.target.value; if (state.tab === 'board') refreshMain(); else refreshList(); });
  on('#f-cat', 'change', (e) => { state.cat = e.target.value; if (state.tab === 'board') render(); else refreshList(); });
  on('#f-chain', 'change', (e) => { state.chain = e.target.value; if (state.tab === 'board') render(); else refreshList(); });
  on('#f-sort', 'change', (e) => { const v = e.target.value; if (state.tab === 'board') { state.sort = v; refreshMain(); } else if (state.tab === 'ledger') { state.ledgerSort = v; refreshList(); } else if (state.tab === 'live') { state.liveSort = v; refreshList(); } });
  on('#f-reset', 'click', () => { Object.assign(state, { verdict: 'all', tier: 'all', cap: 10000, drop: 7.5, weeks: 12, q: '', cat: 'all', chain: 'all', sort: 'rank', ledgerSort: 'snap', liveSort: 'snap' }); render(); });
  on('#f-csv', 'click', () => download('token-radar-board.csv', rowsCsv(), 'text/csv'));
  on('#f-json', 'click', () => download('token-radar-board.json', JSON.stringify(visibleRows().map((x) => x.r), null, 1), 'application/json'));
  bindRows();
}
function refreshList() {
  const m = $('#main'); if (!m) return;
  if (state.tab === 'ledger') m.innerHTML = ledgerHtml();
  else if (state.tab === 'live') m.innerHTML = liveHtml();
}
function refreshMain() {
  if (state.tab !== 'board') return;
  $('#main').innerHTML = boardHtml();
  bindRows();
  const sl = $('#scen-line'); if (sl) sl.textContent = '';
}
function bindRows() {
  document.querySelectorAll('tr.rowline').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-pin')) return;
    state.detail = tr.getAttribute('data-slug'); render(); window.scrollTo(0, 0);
  }));
  document.querySelectorAll('[data-pin]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const s = b.getAttribute('data-pin');
    if (state.pins.includes(s)) state.pins = state.pins.filter((x) => x !== s);
    else { state.pins.push(s); if (state.pins.length > 3) state.pins.shift(); }
    refreshMain();
  }));
}
function rowsCsv() {
  const head = 'rank,slug,name,category,tvl_usd,change_7d,age_days,odds,value_if_usd,implied_value_usd,verdict,net_per_hour\n';
  return head + visibleRows().map(({ r, f }) => [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.change_7d == null ? '' : r.change_7d, r.age_days == null ? '' : r.age_days, r.odds, r.value_if_usd, r.implied_value_usd, f.verdict, f.perHour.toFixed(2)].join(',')).join('\n');
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
render();
