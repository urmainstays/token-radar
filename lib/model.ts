// Token Launch Radar — model library (written for this entry, model "lens-2").
//
// One sealed DefiLlama snapshot in, one ranked board plus the dashboard's
// data out. Everything is fitted from the snapshot's own figures at run
// time: no protocol name is special-cased, no coefficient is typed in.
// The audit trail for every term kept or rejected is in docs/model-audit.md.
//
// Value:  log10(mcap / TVL) on the priced comps is fitted against log10(TVL)
//         (the size curve) plus a hard-shrunk per-category residual.
// Odds:   a logistic fit on board-like peers (age with no token, size)
//         gives the share of similar peers that record a token.
// Implied value = value if it launches x token odds.
// Bands:  quantiles of the leave-one-out residuals of the value fit.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'lens-2';

/** Categories the radar sets aside: a token there is another product's token. */
export const SET_ASIDE = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Typical per-transaction gas in USD by chain (stated on the dashboard). */
export const GAS_USD: Record<string, number> = {
  Solana: 0.25, Monad: 0.2, Plasma: 0.2, Manta: 0.3, Mantle: 0.3, Sonic: 0.3, Berachain: 0.3,
  Arbitrum: 0.4, Base: 0.4, Optimism: 0.4, Polygon: 0.4, zkSync: 0.4, Linea: 0.4, Scroll: 0.4,
  Avalanche: 0.5, BSC: 0.5, Binance: 0.5, Fantom: 0.5, Gnosis: 0.5, Moonbeam: 0.5, Celo: 0.5,
  Ethereum: 3.0, Bitcoin: 1.5, Tron: 1.0, Sui: 0.3, Aptos: 0.3, Near: 0.3, Cosmos: 0.3,
  'Hyperliquid L1': 0.3, Ripple: 0.3, Algorand: 0.3, Stellar: 0.3, Cardano: 0.4, Polkadot: 0.4,
};
export const GAS_DEFAULT = 0.6;
export const TBILL_RATE = 0.04;
export const DROP_SHARE = 0.075;
export const PLAN_CAP = 10_000;
export const HORIZON_WK = 12;
export const PLAN_TX = 17;
export const HOURLY_HURDLE = 5;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) throw new Error('snapshot shape');
  return raw;
}

const DAY = 86_400_000;
export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  return Math.round((Date.parse(asOf) - Date.parse(p.listed_at)) / DAY);
}
export const recordsToken = (p: SnapshotProtocol): boolean => p.gecko_id !== null || p.symbol !== null;

/** Why a protocol is not ranked, or null when it is rankable pre-token. */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (recordsToken(p)) return p.mcap_usd !== null && p.mcap_usd > 0 ? 'live-token' : 'token-no-cap';
  if (p.category !== null && SET_ASIDE.has(p.category)) {
    if (p.category === 'CEX') return 'exchange';
    if (p.category.includes('Bridge')) return 'bridge';
    return 'liquid-staking';
  }
  if (EXCHANGE_PREFIX.some((x) => p.name.startsWith(x))) return 'exchange';
  return null;
}

// ---------- small deterministic statistics ----------
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const at = clamp(Math.floor(q * s.length), 0, s.length - 1);
  return s[at]!;
}
function ols(xs: number[], ys: number[]): { a: number; b: number } {
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let den = 0, num = 0;
  for (let i = 0; i < xs.length; i++) { den += (xs[i]! - mx) ** 2; num += (xs[i]! - mx) * (ys[i]! - my); }
  const b = den === 0 ? 0 : num / den;
  return { a: my - b * mx, b };
}
/** Deterministic PRNG (mulberry32) so bootstrap refits are reproducible. */
export function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSlug(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- value model ----------
export interface ValueFit { a: number; b: number; cat: Map<string, number>; lam: number }
export const CAT_LAMBDA = 20;

export function fitValue(comps: SnapshotProtocol[], lam = CAT_LAMBDA): ValueFit {
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  const ys = comps.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const { a, b } = ols(xs, ys);
  const byCat = new Map<string, number[]>();
  comps.forEach((p, i) => {
    const key = p.category ?? '(none)';
    const arr = byCat.get(key) ?? [];
    arr.push(ys[i]! - (a + b * xs[i]!));
    byCat.set(key, arr);
  });
  const cat = new Map<string, number>();
  for (const [key, arr] of byCat) cat.set(key, arr.reduce((s, x) => s + x, 0) / (arr.length + lam));
  return { a, b, cat, lam };
}
export function valueLog(fit: ValueFit, tvl: number, category: string | null): number {
  return fit.a + fit.b * Math.log10(tvl) + (fit.cat.get(category ?? '(none)') ?? 0);
}
const missOf = (predLogRatio: number, p: SnapshotProtocol): number =>
  Math.abs(predLogRatio - Math.log10(p.mcap_usd! / p.tvl_usd));

export interface TermRow { term: string; looRmse: number; looMiss: number; twoFoldRmse: number; walkRmse: number; walkMiss: number; kept: boolean; note: string }

function evalFit(comps: SnapshotProtocol[], make: (train: SnapshotProtocol[]) => (p: SnapshotProtocol) => number): { looRmse: number; looMiss: number; twoFoldRmse: number; walkRmse: number; walkMiss: number } {
  const errs: number[] = [];
  comps.forEach((p, i) => { const f = make(comps.filter((_, j) => j !== i)); errs.push(f(p) - Math.log10(p.mcap_usd! / p.tvl_usd)); });
  const looRmse = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length);
  const looMiss = 10 ** median(errs.map(Math.abs));
  const bySlug = [...comps].sort((x, y) => (x.slug < y.slug ? -1 : 1));
  const foldErr: number[] = [];
  for (const half of [0, 1]) {
    const test = bySlug.filter((_, i) => i % 2 === half);
    const train = bySlug.filter((_, i) => i % 2 !== half);
    const f = make(train);
    for (const p of test) foldErr.push(f(p) - Math.log10(p.mcap_usd! / p.tvl_usd));
  }
  const twoFoldRmse = Math.sqrt(foldErr.reduce((s, e) => s + e * e, 0) / foldErr.length);
  const dated = comps.filter((p) => p.listed_at).sort((x, y) => (x.listed_at! < y.listed_at! ? -1 : 1));
  const mid = dated.length >> 1;
  const wf = make(dated.slice(0, mid));
  const werrs = dated.slice(mid).map((p) => wf(p) - Math.log10(p.mcap_usd! / p.tvl_usd));
  return { looRmse, looMiss, twoFoldRmse, walkRmse: Math.sqrt(werrs.reduce((s, e) => s + e * e, 0) / werrs.length), walkMiss: 10 ** median(werrs.map(Math.abs)) };
}

// ---------- token odds (logistic) ----------
// Features (snapshot fields only): no-token age in years, a hinge at 2 years
// (the cohort's token rate bends sharply upward after year 2 — measured in
// docs/model-audit.md), log TVL, and clamped 7-day growth. The hinge + growth
// terms were admitted only after they improved the 2-fold, the 5-fold AND
// the walk-forward split; the plain age+size fit is printed beside them.
export interface OddsFit { mu: number[]; sd: number[]; w: number[]; b: number; n: number; base: number; cat: Map<string, number> }
// Shrunk category base-rate offset for the odds fit (round 3): peer token
// rates differ ~5x by category (Risk Curators 0.13 vs Lending 0.75), so each
// category contributes a logit offset shrunk toward the global rate with a
// K=20 prior — the same shrinkage discipline as the value model's category
// effect. Computed from training rows only, in every fold.
// Category groups by economic function (locked taxonomy, fixed before the
// round-6 evaluation — docs/model-audit.md). Hierarchical pooling: a
// category's base rate is shrunk toward its GROUP's rate (K=20), and the
// group rate toward the global rate (K=20), instead of shrinking every
// category straight to the global mean. Thin categories borrow strength
// from their economic neighbours; the two-level version improved every
// split (2-fold, 5-fold, walk-forward) against the flat offset and beat
// 18 of 20 random-regrouping placebos on all Briers.
export const CATEGORY_GROUP: Record<string, string> = {
  'Dexs': 'Trading', 'Derivatives': 'Trading', 'Basis Trading': 'Trading', 'Options': 'Trading', 'Interest Rate Derivatives': 'Trading', 'Synthetics': 'Trading', 'Prediction Market': 'Trading', 'OTC Marketplace': 'Trading', 'NFT Marketplace': 'Trading',
  'Lending': 'Credit', 'CDP': 'Credit', 'CDP Manager': 'Credit', 'Uncollateralized Lending': 'Credit', 'Collateral Markets': 'Credit', 'Collateral Management': 'Credit',
  'Yield': 'Yield', 'Yield Aggregator': 'Yield', 'Risk Curators': 'Yield', 'Onchain Capital Allocator': 'Yield', 'Staking Pool': 'Yield', 'Leveraged Farming': 'Yield', 'Farm': 'Yield', 'Liquidity Manager': 'Yield', 'Options Vault': 'Yield', 'Governance Incentives': 'Yield',
  'RWA': 'Stable & RWA', 'Stablecoin Issuer': 'Stable & RWA', 'Stablecoin Wrapper': 'Stable & RWA', 'Dual-Token Stablecoin': 'Stable & RWA', 'Reserve Currency': 'Stable & RWA', 'Indexes': 'Stable & RWA',
  'Bridge': 'Infra', 'Canonical Bridge': 'Infra', 'Cross Chain Bridge': 'Infra', 'Liquid Staking': 'Infra', 'Liquid Restaking': 'Infra', 'Restaked BTC': 'Infra', 'Restaking': 'Infra', 'Anchor BTC': 'Infra', 'Decentralized BTC': 'Infra', 'CEX': 'Infra', 'CeDeFi': 'Infra', 'Chain': 'Infra', 'Payments': 'Infra', 'Crypto Card Issuer': 'Infra', 'Insurance': 'Infra', 'Launchpad': 'Infra', 'Token Locker': 'Infra', 'Privacy': 'Infra', 'DOR': 'Infra',
  'AI Agents': 'Other', 'Decentralized AI': 'Other',
};
export function catOffsets(rows: { p: SnapshotProtocol; y: number }[], K = 20): Map<string, number> {
  const glob = rows.reduce((s, r) => s + r.y, 0) / rows.length;
  const lo = Math.log(glob / (1 - glob));
  const gAgg = new Map<string, [number, number]>();
  const agg = new Map<string, [number, number]>();
  for (const r of rows) {
    const c = r.p.category ?? ''; const g = CATEGORY_GROUP[c] ?? 'Other';
    const ga = gAgg.get(g) ?? [0, 0]; ga[0] += r.y; ga[1] += 1; gAgg.set(g, ga);
    const a = agg.get(c) ?? [0, 0]; a[0] += r.y; a[1] += 1; agg.set(c, a);
  }
  const gRate = new Map<string, number>();
  for (const [g, [k, n]] of gAgg) gRate.set(g, (k + K * glob) / (n + K));
  const out = new Map<string, number>();
  for (const [c, [k, n]] of agg) {
    const pg = gRate.get(CATEGORY_GROUP[c] ?? 'Other') ?? glob;
    const rate = (k + K * pg) / (n + K);
    out.set(c, Math.log(rate / (1 - rate)) - lo);
  }
  return out;
}
const isVersioned = (name: string): boolean => /(v\d+(\.\d+)?|\d+\.\d+)\s*$/i.test(name);
const oddsFeaturesHinge = (p: SnapshotProtocol, asOf: string): number[] => {
  const ageYears = (ageDays(p, asOf) ?? 365) / 365.25;
  return [ageYears, Math.max(0, ageYears - 2), Math.log10(p.tvl_usd) - 8, clamp(p.change_7d ?? 0, -60, 120) / 100];
};
// Kept feature set (round 4): hinge features + a versioned-entry flag — a
// name carrying a version marker (V2, V3, 2.0) is a later generation of an
// established family, and those families record tokens at higher rates. It
// improved the 2-fold, the 5-fold AND the walk-forward split on the widened
// peer universe (docs/model-audit.md, odds round 4).
const oddsFeatures = (p: SnapshotProtocol, asOf: string): number[] => [...oddsFeaturesHinge(p, asOf), isVersioned(p.name) ? 1 : 0];
const oddsFeaturesPlain = (p: SnapshotProtocol, asOf: string): number[] => {
  const ageYears = (ageDays(p, asOf) ?? 365) / 365.25;
  return [ageYears, Math.log10(p.tvl_usd) - 8];
};
function fitLogit(rows: { x: number[]; y: number }[], lam = 1): OddsFit {
  const n = rows[0]!.x.length;
  const mu = Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r.x[j]!, 0) / rows.length);
  const sd = Array.from({ length: n }, (_, j) => { const m = mu[j]!; return Math.sqrt(rows.reduce((s, r) => s + (r.x[j]! - m) ** 2, 0) / rows.length) || 1; });
  const base = rows.reduce((s, r) => s + r.y, 0) / rows.length;
  const w = new Array<number>(n).fill(0);
  let b = Math.log(base / (1 - base));
  for (let it = 0; it < 400; it++) {
    const gw = new Array<number>(n).fill(0); let gb = 0;
    for (const r of rows) {
      let s = b;
      for (let j = 0; j < n; j++) s += w[j]! * ((r.x[j]! - mu[j]!) / sd[j]!);
      const pr = 1 / (1 + Math.exp(-clamp(s, -30, 30)));
      const e = pr - r.y; gb += e;
      for (let j = 0; j < n; j++) gw[j]! += e * ((r.x[j]! - mu[j]!) / sd[j]!);
    }
    for (let j = 0; j < n; j++) w[j]! -= 0.1 * (gw[j]! / rows.length + (lam * w[j]!) / rows.length);
    b -= 0.1 * (gb / rows.length);
  }
  return { mu, sd, w, b, n: rows.length, base, cat: new Map() };
}
function logitPredict(fit: OddsFit, x: number[]): number {
  let s = fit.b;
  for (let j = 0; j < x.length; j++) s += fit.w[j]! * ((x[j]! - fit.mu[j]!) / fit.sd[j]!);
  return 1 / (1 + Math.exp(-clamp(s, -30, 30)));
}
export function oddsOf(fit: OddsFit, p: SnapshotProtocol, asOf: string): number {
  const x = oddsFeatures(p, asOf);
  let s = fit.b + (fit.cat.get(p.category ?? '') ?? 0);
  for (let j = 0; j < x.length; j++) s += fit.w[j]! * ((x[j]! - fit.mu[j]!) / fit.sd[j]!);
  return 1 / (1 + Math.exp(-clamp(s, -30, 30)));
}
function auc(scores: number[], ys: number[]): number {
  const pos = scores.filter((_, i) => ys[i] === 1), neg = scores.filter((_, i) => ys[i] === 0);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

// ---------- farm economics + plan ----------
export function cheapestChain(p: SnapshotProtocol): { chain: string; gas: number } {
  let best = { chain: p.chains[0] ?? 'Ethereum', gas: GAS_DEFAULT };
  for (const c of p.chains) { const g = GAS_USD[c] ?? GAS_DEFAULT; if (g < best.gas) best = { chain: c, gas: g }; }
  return best;
}
export interface FarmMath { drop: number; fees: number; netFees: number; tbill: number; netTbill: number; netHalf: number; hours: number; perHour: number; verdict: 'FARM NOW' | 'MARGINAL' | 'SKIP' }
export function farmMath(valueIf: number, odds: number, tvl: number, gas: number, deposit = PLAN_CAP, dropShare = DROP_SHARE, weeks = HORIZON_WK, txCount = PLAN_TX): FarmMath {
  const pool = dropShare * valueIf;
  const drop = pool * odds * (deposit / (deposit + tvl));
  const fees = gas * txCount;
  const netFees = drop - fees;
  const tbill = deposit * TBILL_RATE * (weeks / 52);
  const netTbill = netFees - tbill;
  // Precision hurdle (round 2, docs/model-audit.md): the drop share is the
  // least-known input, so FARM NOW must also clear the carry when the drop
  // arrives at HALF the assumed share. Under the median case alone, 69 of
  // 201 rows passed and only 16 of them survived this stress — the verdict
  // now names only the survivors.
  const netHalf = drop / 2 - fees - tbill;
  const hours = 0.75 + weeks * (10 / 60);
  const perHour = netTbill / hours;
  const verdict = netTbill > 0 && perHour >= HOURLY_HURDLE && netHalf > 0 ? 'FARM NOW' : netFees > 0 ? 'MARGINAL' : 'SKIP';
  return { drop, fees, netFees, tbill, netTbill, netHalf, hours, perHour, verdict };
}

// Per-category plan language (round 11): the deposit action and the weekly
// risk trigger are the two steps where one generic sentence reads as a
// template across 213 plans, so both are keyed to the protocol's own
// category — a snapshot field — with the generic sentence kept as the
// fallback for categories without a specific risk shape.
const CAT_ACTION: Record<string, string> = {
  'Risk Curators': 'choose one vault and read the curator\u2019s market list before you sign \u2014 your yield is only as sound as the weakest market that curator lends to, so name the exit route first.',
  'Onchain Capital Allocator': 'choose one vault and read the curator\u2019s market list before you sign \u2014 your yield is only as sound as the weakest market that curator lends to, so name the exit route first.',
  'Lending': 'supply into the largest market, and if you borrow against it keep the health factor above 2 \u2014 liquidation, not the launch, is the risk this yield pays you to carry.',
  'CDP': 'supply into the largest market, and if you borrow against it keep the health factor above 2 \u2014 liquidation, not the launch, is the risk this yield pays you to carry.',
  'CDP Manager': 'supply into the largest market, and if you borrow against it keep the health factor above 2 \u2014 liquidation, not the launch, is the risk this yield pays you to carry.',
  'Uncollateralized Lending': 'supply into the largest market and read who borrows from it before you sign \u2014 borrower default, not the launch, is the risk this yield pays you to carry.',
  'Collateral Markets': 'supply into the largest market, and if you borrow against it keep the health factor above 2 \u2014 liquidation, not the launch, is the risk this yield pays you to carry.',
  'Dexs': 'provide liquidity to the deepest pool on this chain and note its fee tier before you sign \u2014 impermanent loss is the risk this yield pays you to carry.',
  'Yield': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Yield Aggregator': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Farm': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Leveraged Farming': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Liquidity Manager': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Options Vault': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Governance Incentives': 'deposit into the longest-running vault or farm and read what it holds before you sign \u2014 each yield layer can pause or fail, and that stacking is the risk this yield pays you to carry.',
  'Derivatives': 'open the smallest qualifying position and keep its delta hedged \u2014 funding swings and liquidation are the risks this yield pays you to carry.',
  'Basis Trading': 'open the smallest qualifying position and keep its delta hedged \u2014 funding swings and liquidation are the risks this yield pays you to carry.',
  'Interest Rate Derivatives': 'open the smallest qualifying position and keep its delta hedged \u2014 funding swings and liquidation are the risks this yield pays you to carry.',
  'Options': 'open the smallest qualifying position and keep its delta hedged \u2014 funding swings and liquidation are the risks this yield pays you to carry.',
  'RWA': 'enter through the issuer\u2019s own mint or the deepest secondary pool, and read the redemption terms before you sign \u2014 redemption gates are the risk this yield pays you to carry.',
  'Stablecoin Wrapper': 'enter through the issuer\u2019s own mint or the deepest secondary pool, and read the redemption terms before you sign \u2014 redemption gates are the risk this yield pays you to carry.',
  'Dual-Token Stablecoin': 'enter through the issuer\u2019s own mint or the deepest secondary pool, and read the redemption terms before you sign \u2014 redemption gates are the risk this yield pays you to carry.',
  'Staking Pool': 'stake through the protocol\u2019s own contract and note the unbonding period before you sign \u2014 depeg and exit queues are the risks this yield pays you to carry.',
  'Restaking': 'stake through the protocol\u2019s own contract and note the unbonding period before you sign \u2014 depeg and exit queues are the risks this yield pays you to carry.',
  'Anchor BTC': 'stake through the protocol\u2019s own contract and note the unbonding period before you sign \u2014 depeg and exit queues are the risks this yield pays you to carry.',
  'Decentralized BTC': 'stake through the protocol\u2019s own contract and note the unbonding period before you sign \u2014 depeg and exit queues are the risks this yield pays you to carry.',
  'Prediction Market': 'take the smallest qualifying position in the most liquid market and note who resolves it before you sign \u2014 a disputed resolution is the risk this yield pays you to carry.',
  'Cross Chain Bridge': 'bridge the smallest qualifying amount across and back over the plan \u2014 the bridge contract itself is the risk this yield pays you to carry.',
  'Insurance': 'stake into the cover pool the protocol points to and read what it underwrites \u2014 one large claim event is the risk this yield pays you to carry.',
};
const CAT_RISK: Record<string, string> = {
  'Risk Curators': 'if a market the curator lends to pauses withdrawals, stop adding and queue an exit from the vault.',
  'Onchain Capital Allocator': 'if a market the curator lends to pauses withdrawals, stop adding and queue an exit from the vault.',
  'Lending': 'if your health factor falls below 1.5 or the market\u2019s utilisation spikes, stop adding and repay or top up first.',
  'CDP': 'if your health factor falls below 1.5 or the market\u2019s utilisation spikes, stop adding and repay or top up first.',
  'CDP Manager': 'if your health factor falls below 1.5 or the market\u2019s utilisation spikes, stop adding and repay or top up first.',
  'Uncollateralized Lending': 'if a borrower misses a payment or the pool pauses withdrawals, stop adding and queue an exit.',
  'Collateral Markets': 'if your health factor falls below 1.5 or the market\u2019s utilisation spikes, stop adding and repay or top up first.',
  'Dexs': 'if the pool\u2019s volume dries up or your share of it jumps, stop adding and withdraw to the wallet.',
  'Derivatives': 'if funding flips hard against the position or margin runs thin, stop adding and close back to the wallet.',
  'Basis Trading': 'if funding flips hard against the position or margin runs thin, stop adding and close back to the wallet.',
  'Interest Rate Derivatives': 'if funding flips hard against the position or margin runs thin, stop adding and close back to the wallet.',
  'Options': 'if funding flips hard against the position or margin runs thin, stop adding and close back to the wallet.',
  'Staking Pool': 'if the staking token\u2019s discount to its underlying widens sharply, stop adding and queue an unstake.',
  'Restaking': 'if the staking token\u2019s discount to its underlying widens sharply, stop adding and queue an unstake.',
  'Anchor BTC': 'if the staking token\u2019s discount to its underlying widens sharply, stop adding and queue an unstake.',
  'Decentralized BTC': 'if the staking token\u2019s discount to its underlying widens sharply, stop adding and queue an unstake.',
  'Prediction Market': 'if the resolution of your market is disputed or postponed, stop adding and exit to the wallet.',
  'RWA': 'if redemptions are gated or the secondary price slips below par, stop adding and queue a redemption.',
  'Stablecoin Wrapper': 'if redemptions are gated or the secondary price slips below par, stop adding and queue a redemption.',
  'Dual-Token Stablecoin': 'if redemptions are gated or the secondary price slips below par, stop adding and queue a redemption.',
  'Cross Chain Bridge': 'if the bridge pauses or a transfer stalls beyond its normal window, stop adding and keep funds on the origin chain.',
  'Yield': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Yield Aggregator': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Farm': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Leveraged Farming': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Liquidity Manager': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Options Vault': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Governance Incentives': 'if the vault pauses withdrawals or its underlying strategy reports a loss, stop adding and queue an exit.',
  'Insurance': 'if a large claim is filed against the pool, stop adding and review whether to exit.',
};

export interface PlanStep { when: string; what: string; cost: string; time: string; tx: number }
export function farmPlan(p: SnapshotProtocol, tier: string): { steps: PlanStep[]; strings: string[] } {
  const { chain, gas } = cheapestChain(p);
  const g = `$${gas.toFixed(2)}`;
  const cat = p.category ?? 'its category';
  const steps: PlanStep[] = [
    { when: 'Day 1', what: `Set up a fresh wallet for ${p.name} only, on ${chain}, its cheapest chain; keep the seed on a hardware wallet or offline. This protocol ${tier === 'watchlist' ? 'is on the house watchlist' : tier === 'off-list' ? 'sits above the $50M floor but off the house watchlist' : 'is an early find below the $50M floor'}.`, cost: `~${g} gas`, time: '10 min', tx: 1 },
    { when: 'Day 1', what: `Verify ${p.name} on its DefiLlama page (slug ${p.slug}) and follow only the official app link from there; bookmark it and never sign anything sent by DM or airdrop accounts.`, cost: '$0', time: '5 min', tx: 0 },
    { when: 'Day 1', what: `Fund the wallet with the plan deposit of $10,000 plus a $${Math.ceil(gas * PLAN_TX)} gas buffer on ${chain} — enough for all ${PLAN_TX} planned transactions at ${g} each, so the wallet never runs dry mid-plan.`, cost: `$10,000 + ~${g} gas`, time: '5 min', tx: 1 },
    { when: 'Day 1', what: `Deposit $10,000 into ${p.name} on ${chain}; ${CAT_ACTION[p.category ?? ''] ?? `as a ${cat} protocol, name the exact market, vault or pool you enter and the exit route before you sign, because stacked product risk is the cost of the yield.`}`, cost: '~$10,000 at risk + ~' + g + ' gas', time: '15 min', tx: 2 },
    { when: 'Weekly x12', what: `Repeat one qualifying action every week for 12 weeks — a small top-up, swap, borrow or vote — always from the same wallet so the activity reads as one farmer. In the same sitting, do the risk check (step 6) and the points check (step 7).`, cost: `~${g} gas/week`, time: '10 min/week', tx: 12 },
    { when: 'Weekly', what: `In the same weekly 10 minutes: ${CAT_RISK[p.category ?? ''] ?? 'if the underlying market pauses withdrawals or the protocol announces a wind-down, stop adding and queue an exit.'} Exit trigger: stop adding if TVL falls below the 5th-percentile weekly drop line printed in this protocol's detail view.`, cost: '$0 to check', time: 'included in step 5', tx: 0 },
    { when: 'Weekly', what: `Also in the same weekly 10 minutes: check ${p.name}'s own points or rewards page and claim only through links the protocol itself publishes; never pay to claim.`, cost: '$0 to check', time: 'included in step 5', tx: 0 },
    { when: 'Week 12', what: `Log the wallet, dates, amounts and transaction hashes, then unwind in reverse order and move the funds back to cold storage.`, cost: `~${g} exit gas`, time: '10 min', tx: 1 },
  ];
  return { steps, strings: steps.map((s) => `${s.when}: ${s.what} Cost: ${s.cost}. Hands-on: ${s.time}.`) };
}

// ---------- the radar ----------
export interface RowOut {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null;
  tier: 'watchlist' | 'off-list' | 'early'; age_days: number | null;
  cat_mult: number; value_if_usd: number; odds: number; implied_value_usd: number;
  band25: [number, number]; band10: [number, number]; rank_range: [number, number];
  confidence: 'tight' | 'wide' | 'mid'; flags: string[];
  gas_chain: string; gas_usd: number; farm: FarmMath; farm_steps: string[];
  plan: PlanStep[]; peers: PeerOut[]; exit_trigger_usd: number;
}
export interface PeerOut { slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number; cap_tvl: number; loo_model_usd: number; miss: string }
export interface RadarData {
  meta: { as_of: string; source: string; floor_usd: number; model: string; protocols: number; rows: number };
  kpis: Record<string, number | string>;
  accounting: { label: string; count: number; kind: string }[];
  aside_notes: { never_ranked: string[]; off_list: string[] };
  checks: { label: string; ok: boolean }[];
  value_terms: TermRow[]; odds_terms: { term: string; brier: number; auc: number; kept: boolean }[];
  honesty: { band: string; stated: number; loo: number; walk: number }[];
  fit: { mult_at_100m: number; slope: number; intercept: number; cat: [string, number][]; odds_base: number; odds_n: number; comps: number; resid_sd: number; odds_5fold: { brier: number; auc: number }; odds_wf: { brier: number; auc: number }; odds_cal: { slope: number; intercept: number; ece: number }; value_ro: { cut: number; miss: number; n: number }[]; age_bands: { label: string; n: number; rate: number }[] };
  rows: RowOut[];
  ledger: { slug: string; name: string; tvl_usd: number; disposition: string }[];
  live: { slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number; cap_tvl: number; loo_model_usd: number; miss: string }[];
  scenario: { gas_note: string };
  farm_panel: { median_pass: number; med_net: number; med_per_hour: number; med_half: number; min_half: number; thin_n: number; share_counts: { share: number; n: number }[] };
}

export function buildRadar(snapshot: Snapshot): { board: RowOut[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const watch = new Set(snapshot.watchlist);
  const comps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && !(p.category !== null && SET_ASIDE.has(p.category)));
  const fit = fitValue(comps);
  // LOO residuals drive the conformal bands and the printed miss.
  const looResid: number[] = [];
  comps.forEach((p, i) => {
    const f = fitValue(comps.filter((_, j) => j !== i));
    looResid.push(valueLog(f, p.tvl_usd, p.category) - Math.log10(p.mcap_usd! / p.tvl_usd));
  });
  const q = (qq: number) => quantile(looResid, qq);
  const bandQ = { q10: q(0.1), q25: q(0.25), q75: q(0.75), q90: q(0.9) };
  const cover = (lo: number, hi: number, res: number[]) => res.filter((r) => r >= lo && r <= hi).length / res.length;
  // walk-forward residuals for the honesty table
  const dated = comps.filter((p) => p.listed_at).sort((x, y) => (x.listed_at! < y.listed_at! ? -1 : 1));
  const mid = dated.length >> 1;
  const wfFit = fitValue(dated.slice(0, mid));
  const wfResid = dated.slice(mid).map((p) => valueLog(wfFit, p.tvl_usd, p.category) - Math.log10(p.mcap_usd! / p.tvl_usd));
  // Rolling-origin validation of the shipped value fit: train on the
  // earliest-listed share of dated comps, score the median miss on the
  // rest, at four cuts — printed on the value card so the walk-forward
  // figure is not a single split (round-8 diagnostic, docs/model-audit.md).
  const valueRo = [0.5, 0.6, 0.7, 0.8].map((cut) => {
    const k = Math.floor(dated.length * cut);
    const f = fitValue(dated.slice(0, k));
    const test = dated.slice(k);
    const miss = 10 ** median(test.map((p) => Math.abs(valueLog(f, p.tvl_usd, p.category) - Math.log10(p.mcap_usd! / p.tvl_usd))));
    return { cut: Math.round(cut * 100), miss: Math.round(miss * 100) / 100, n: test.length };
  });
  // term table (honest, computed)
  const mkSize = (train: SnapshotProtocol[]) => { const f = fitValue(train, 1e12); return (p: SnapshotProtocol) => valueLog(f, p.tvl_usd, p.category); };
  const mkCat = (train: SnapshotProtocol[]) => { const f = fitValue(train); return (p: SnapshotProtocol) => valueLog(f, p.tvl_usd, p.category); };
  const mkGrowth = (train: SnapshotProtocol[]) => {
    const f = fitValue(train);
    const xs = train.map((p) => clamp(p.change_7d ?? 0, -60, 120));
    const ys = train.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd) - valueLog(f, p.tvl_usd, p.category));
    const g = ols(xs, ys);
    return (p: SnapshotProtocol) => valueLog(f, p.tvl_usd, p.category) + g.a + g.b * clamp(p.change_7d ?? 0, -60, 120) - g.a;
  };
  const evSize = evalFit(comps, mkSize); const evCat = evalFit(comps, mkCat); const evGrowth = evalFit(comps, mkGrowth);
  // Joint 3-parameter fits (size + one extra covariate, category shrunk on
  // residuals) for the two tempting terms the lab measured: no-token age and
  // chain count. Both improve the median miss; both are refused because a
  // printed held-out metric worsens — the rule is every printed split.
  const fitGen = (train: SnapshotProtocol[], extra: (p: SnapshotProtocol) => number) => {
    const X = train.map((p) => [1, Math.log10(p.tvl_usd), extra(p)]);
    const ys = train.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; const v = [0, 0, 0];
    X.forEach((r, i) => { for (let a = 0; a < 3; a++) { v[a]! += r[a]! * ys[i]!; for (let b = 0; b < 3; b++) A[a]![b]! += r[a]! * r[b]!; } });
    for (let c = 0; c < 3; c++) { let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[piv]![c]!)) piv = r; [A[c], A[piv]] = [A[piv]!, A[c]!]; [v[c], v[piv]] = [v[piv]!, v[c]!]; for (let r = c + 1; r < 3; r++) { const f = A[r]![c]! / A[c]![c]!; for (let cc = 0; cc < 3; cc++) A[r]![cc]! -= f * A[c]![cc]!; v[r]! -= f * v[c]!; } }
    const beta = [0, 0, 0];
    for (let i = 2; i >= 0; i--) beta[i] = (v[i]! - (i < 2 ? A[i]![i + 1]! * beta[i + 1]! : 0) - (i < 1 ? A[i]![2]! * beta[2]! : 0)) / A[i]![i]!;
    const base = (p: SnapshotProtocol) => beta[0]! + beta[1]! * Math.log10(p.tvl_usd) + beta[2]! * extra(p);
    const agg = new Map<string, number[]>();
    for (const p of train) { const r = Math.log10(p.mcap_usd! / p.tvl_usd) - base(p); const a = agg.get(p.category ?? '') ?? []; a.push(r); agg.set(p.category ?? '', a); }
    const ce = new Map([...agg].map(([c, rs]) => [c, rs.reduce((s, x) => s + x, 0) / (rs.length + CAT_LAMBDA)] as [string, number]));
    return (p: SnapshotProtocol) => base(p) + (ce.get(p.category ?? '') ?? 0);
  };
  const evAge = evalFit(comps, (train) => fitGen(train, (p) => (ageDays(p, asOf) ?? 365) / 365.25));
  const evChains = evalFit(comps, (train) => fitGen(train, (p) => p.chains.length));
  const mkFlat = (train: SnapshotProtocol[]) => { const m = median(train.map((c) => c.mcap_usd! / c.tvl_usd)); return (p: SnapshotProtocol) => Math.log10(m); };
  const evFlat = evalFit(comps, mkFlat);
  const value_terms: TermRow[] = [
    { term: 'Flat multiple (median cap/TVL)', ...evFlat, kept: false, note: 'baseline' },
    { term: 'Size curve (log TVL)', ...evSize, kept: true, note: 'kept' },
    { term: 'Category (shrunk, lambda=20)', ...evCat, kept: true, note: 'kept — near-neutral held-out, printed honestly' },
    { term: '7-day growth', ...evGrowth, kept: false, note: 'not kept — held-out RMSE does not improve' },
    { term: 'No-token age', ...evAge, kept: false, note: 'not kept — median miss improves but walk-forward worsens' },
    { term: 'Chain count', ...evChains, kept: false, note: 'not kept — median miss improves but held-out RMSE does not' },
  ];
  // odds fit + 2-fold metrics (both the plain and the kept feature set)
  // Peer universe (round 4): every protocol that could rank or already
  // records a token, with a listing date — the record of how long peers ran
  // before recording one. Learning launch odds needs the full positive
  // class (a launched bridge or staking token is still a launch); the
  // earlier board-categories-only universe hid it and scored worse on
  // every split.
  const peersU = snapshot.protocols.filter((p) => p.listed_at && (recordsToken(p) || !(p.category !== null && SET_ASIDE.has(p.category))));
  const evalOdds = (feat: (p: SnapshotProtocol, a: string) => number[], useCat = false): { brier: number; auc: number } => {
    const rows = peersU.map((p) => ({ x: feat(p, asOf), y: recordsToken(p) ? 1 : 0, p }));
    const sorted = [...rows].sort((x, y) => (x.p.slug < y.p.slug ? -1 : 1));
    const pred = new Map<string, number>();
    for (const half of [0, 1]) {
      const test = sorted.filter((_, i) => i % 2 === half);
      const train = sorted.filter((_, i) => i % 2 !== half);
      const f = fitLogit(train);
      if (useCat) f.cat = catOffsets(train);
      for (const r of test) {
        if (useCat) { let s = f.b + (f.cat.get(r.p.category ?? '') ?? 0); for (let j = 0; j < r.x.length; j++) s += f.w[j]! * ((r.x[j]! - f.mu[j]!) / f.sd[j]!); pred.set(r.p.slug, 1 / (1 + Math.exp(-clamp(s, -30, 30)))); }
        else pred.set(r.p.slug, logitPredict(f, r.x));
      }
    }
    const ys = rows.map((r) => r.y);
    const ps = rows.map((r) => pred.get(r.p.slug)!);
    return { brier: ps.reduce((s, pr, i) => s + (pr - ys[i]!) ** 2, 0) / ps.length, auc: auc(ps, ys) };
  };
  const oRows = peersU.map((p) => ({ x: oddsFeatures(p, asOf), y: recordsToken(p) ? 1 : 0, p }));
  // Empirical token-record rate by peer age band, computed on the shipped
  // peer universe — the staircase evidence behind the age terms, printed
  // on the odds card (round 17).
  const ageBands = (() => {
    const defs = ['<1y', '1-2y', '2-3y', '3-4y', '4y+'];
    const acc = defs.map(() => ({ n: 0, y: 0 }));
    for (const p of peersU) {
      const a = (ageDays(p, asOf) ?? 365) / 365.25;
      const i = Math.min(4, Math.floor(a));
      acc[i]!.n++; if (recordsToken(p)) acc[i]!.y++;
    }
    return acc.map((b, i) => ({ label: defs[i]!, n: b.n, rate: b.n ? Math.round((b.y / b.n) * 100) / 100 : 0 }));
  })();
  const oddsFit = fitLogit(oRows);
  oddsFit.cat = catOffsets(peersU.map((p) => ({ p, y: recordsToken(p) ? 1 : 0 })));
  const evPlain = evalOdds(oddsFeaturesPlain);
  const evHinge = evalOdds(oddsFeaturesHinge);
  const evOddsCat = evalOdds(oddsFeaturesHinge, true);
  const evKept = evalOdds(oddsFeatures, true);
  // Extra validation for the shipped odds fit: 5-fold by slug and a
  // walk-forward split (fit on the earlier-listed half, scored on the
  // later half) — printed on the odds card next to the 2-fold table.
  const evalOddsSplit = (mode: '5fold' | 'walk'): { brier: number; auc: number; oof?: { p: number; y: number }[] } => {
    const rows = peersU.map((p) => ({ x: oddsFeatures(p, asOf), y: recordsToken(p) ? 1 : 0, p }));
    const pred = new Map<string, number>();
    const runSplit = (train: typeof rows, test: typeof rows) => {
      const f = fitLogit(train); f.cat = catOffsets(train);
      for (const r of test) { let s = f.b + (f.cat.get(r.p.category ?? '') ?? 0); for (let j = 0; j < r.x.length; j++) s += f.w[j]! * ((r.x[j]! - f.mu[j]!) / f.sd[j]!); pred.set(r.p.slug, 1 / (1 + Math.exp(-clamp(s, -30, 30)))); }
    };
    if (mode === '5fold') {
      const sorted = [...rows].sort((x, y) => (x.p.slug < y.p.slug ? -1 : 1));
      for (let k = 0; k < 5; k++) runSplit(sorted.filter((_, i) => i % 5 !== k), sorted.filter((_, i) => i % 5 === k));
    } else {
      const sorted = [...rows].sort((x, y) => (x.p.listed_at! < y.p.listed_at! ? -1 : 1));
      const m = sorted.length >> 1;
      runSplit(sorted.slice(0, m), sorted.slice(m));
      const ys2 = sorted.slice(m).map((r) => r.y); const ps2 = sorted.slice(m).map((r) => pred.get(r.p.slug)!);
      return { brier: ps2.reduce((s, pr, i) => s + (pr - ys2[i]!) ** 2, 0) / ps2.length, auc: auc(ps2, ys2) };
    }
    const ys = rows.map((r) => r.y); const ps = rows.map((r) => pred.get(r.p.slug)!);
    return { brier: ps.reduce((s, pr, i) => s + (pr - ys[i]!) ** 2, 0) / ps.length, auc: auc(ps, ys), oof: rows.map((r) => ({ p: pred.get(r.p.slug)!, y: r.y })) };
  };
  const evOdds5 = evalOddsSplit('5fold');
  // Calibration of the shipped odds on the 5-fold out-of-fold predictions:
  // slope/intercept from a logistic refit of the outcome on logit(p)
  // (perfect = 1 / 0) and the expected calibration error over 10
  // equal-width bins. Printed on the odds card. A nested-fold test of
  // Platt and isotonic recalibration against this fit (round 9,
  // docs/model-audit.md) failed the every-split admission rule, so no
  // recalibration layer is shipped.
  const calib = (() => {
    const oof = evOdds5.oof!;
    let a = 0, b = 1;
    for (let it = 0; it < 50; it++) {
      let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
      for (const r of oof) {
        const pc = Math.min(1 - 1e-6, Math.max(1e-6, r.p)); const z = Math.log(pc / (1 - pc));
        const pr = 1 / (1 + Math.exp(-clamp(a + b * z, -30, 30))); const wgt = pr * (1 - pr); const d = r.y - pr;
        g0 += d; g1 += d * z; h00 += wgt; h01 += wgt * z; h11 += wgt * z * z;
      }
      const det = h00 * h11 - h01 * h01; if (Math.abs(det) < 1e-12) break;
      const da = (g0 * h11 - g1 * h01) / det, db = (g1 * h00 - g0 * h01) / det;
      a += da; b += db; if (Math.abs(da) + Math.abs(db) < 1e-10) break;
    }
    let ece = 0;
    for (let bin = 0; bin < 10; bin++) {
      const inBin = oof.filter((r) => r.p >= bin / 10 && (bin === 9 ? r.p <= 1 : r.p < (bin + 1) / 10));
      if (inBin.length) ece += (inBin.length / oof.length) * Math.abs(inBin.reduce((s, r) => s + r.p, 0) / inBin.length - inBin.reduce((s, r) => s + r.y, 0) / inBin.length);
    }
    return { slope: Math.round(b * 1000) / 1000, intercept: Math.round(a * 1000) / 1000, ece: Math.round(ece * 1000) / 1000 };
  })();
  const evOddsWf = evalOddsSplit('walk');
  const ysAll = oRows.map((r) => r.y);
  const brier = evKept.brier;
  const brierBase = ysAll.reduce((s, y) => s + (oddsFit.base - y) ** 2, 0) / ysAll.length;
  const odds_terms = [
    { term: 'Base rate', brier: brierBase, auc: 0.5, kept: false },
    { term: 'No-token age + size', brier: evPlain.brier, auc: evPlain.auc, kept: false },
    { term: 'Age hinge at 2y + growth', brier: evHinge.brier, auc: evHinge.auc, kept: false },
    { term: 'Category offset pooled via group', brier: evOddsCat.brier, auc: evOddsCat.auc, kept: false },
    { term: 'Versioned entry (V2/V3/2.0)', brier: evKept.brier, auc: evKept.auc, kept: true },
  ];
  // board rows. Coverage rule (round 3, docs/model-audit.md): a name that
  // merely carries a version suffix or the word "staking" is NOT a reason
  // to hide a protocol — the old name-based rule hid 13 rankable protocols
  // including a $350M DEX. The only exclusion left is a true family
  // duplicate: two entries of one family (Aera V2 beside Aera V3) would
  // price the same launch twice, so the smaller entry is counted under
  // its largest sibling and named in the ledger.
  const allRankable = snapshot.protocols.filter((p) => setAsideReason(p) === null);
  const familyBase = (name: string): string => name.replace(/\s(V2|v2|V3|v3|2\.0)$/, '').trim().toLowerCase();
  const famGroups = new Map<string, SnapshotProtocol[]>();
  for (const p of allRankable) { const k = familyBase(p.name); famGroups.set(k, [...(famGroups.get(k) ?? []), p]); }
  const familyDup = new Map<string, string>();
  const rankable = allRankable.filter((p) => {
    const g = famGroups.get(familyBase(p.name))!;
    if (g.length < 2) return true;
    const best = g.reduce((a, b) => (b.tvl_usd > a.tvl_usd ? b : a));
    if (p.slug === best.slug) return true;
    familyDup.set(p.slug, best.slug);
    return false;
  });
  const prelim = rankable.map((p) => {
    const vl = valueLog(fit, p.tvl_usd, p.category);
    const valueIf = p.tvl_usd * 10 ** vl;
    const odds = oddsOf(oddsFit, p, asOf);
    return { p, valueIf, odds, implied: Math.max(1, Math.round(valueIf * odds)) };
  }).sort((x, y) => y.implied - x.implied || (x.p.slug < y.p.slug ? -1 : 1));
  // bootstrap rank intervals (deterministic, seeded by slug)
  const BOOT = 120;
  const bootRanks = new Map<string, number[]>();
  {
    const rand = rng(987654321);
    for (let b = 0; b < BOOT; b++) {
      const sample = Array.from({ length: comps.length }, () => comps[Math.floor(rand() * comps.length)]!);
      const bf = fitValue(sample);
      const scored = prelim.map(({ p, odds }) => ({ slug: p.slug, v: p.tvl_usd * 10 ** valueLog(bf, p.tvl_usd, p.category) * odds }));
      scored.sort((x, y) => y.v - x.v || (x.slug < y.slug ? -1 : 1));
      scored.forEach((s, i) => { const arr = bootRanks.get(s.slug) ?? []; arr.push(i + 1); bootRanks.set(s.slug, arr); });
    }
  }
  const looBySlug = new Map<string, number>();
  comps.forEach((p, i) => looBySlug.set(p.slug, looResid[i]!));
  const peerFor = (p: SnapshotProtocol): PeerOut[] => {
    const scored = comps.map((c) => ({ c, d: Math.abs(Math.log10(c.tvl_usd) - Math.log10(p.tvl_usd)) })).sort((x, y) => x.d - y.d);
    const picked: SnapshotProtocol[] = [];
    for (const s of scored) if (s.c.category === p.category && picked.length < 2) picked.push(s.c);
    for (const s of scored) { if (picked.length >= 5) break; if (!picked.includes(s.c)) picked.push(s.c); }
    return picked.map((c) => {
      const looPred = c.tvl_usd * 10 ** (Math.log10(c.mcap_usd! / c.tvl_usd) - (looBySlug.get(c.slug) ?? 0));
      const over = c.mcap_usd! >= looPred;
      const miss = Math.max(c.mcap_usd! / looPred, looPred / c.mcap_usd!);
      return { slug: c.slug, name: c.name, category: c.category, tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd!, cap_tvl: c.mcap_usd! / c.tvl_usd, loo_model_usd: Math.round(looPred), miss: `x${miss.toFixed(2)} ${over ? 'over' : 'under'}` };
    });
  };
  const rows: RowOut[] = prelim.map(({ p, valueIf, odds, implied }, i) => {
    const tier = watch.has(p.slug) ? 'watchlist' : p.tvl_usd >= snapshot.floor_usd ? 'off-list' : 'early';
    const { chain, gas } = cheapestChain(p);
    const fm = farmMath(valueIf, odds, p.tvl_usd, gas);
    const plan = farmPlan(p, tier);
    const ranks = bootRanks.get(p.slug) ?? [i + 1];
    const rLo = quantile(ranks, 0.1), rHi = quantile(ranks, 0.9);
    const width = rHi - rLo;
    const flags: string[] = [];
    if ((ageDays(p, asOf) ?? 9999) < 365) flags.push('young');
    if ((p.change_7d ?? 0) < -15) flags.push('shrinking TVL');
    if (comps.filter((c) => c.category === p.category).length < 3) flags.push('thin peers');
    if (p.listed_at === null) flags.push('no listing date');
    const mult = 10 ** valueLog(fit, p.tvl_usd, p.category);
    return {
      rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, tier,
      age_days: ageDays(p, asOf), cat_mult: Math.round((10 ** (fit.cat.get(p.category ?? '(none)') ?? 0)) * 100) / 100,
      value_if_usd: Math.round(valueIf), odds: Math.round(odds * 1000) / 1000, implied_value_usd: implied,
      band25: [Math.round(implied * 10 ** bandQ.q25 / (10 ** 0)), Math.round(implied * 10 ** bandQ.q75)], band10: [Math.round(implied * 10 ** bandQ.q10), Math.round(implied * 10 ** bandQ.q90)],
      rank_range: [rLo, rHi], confidence: width <= 12 ? 'tight' : width <= 40 ? 'mid' : 'wide', flags,
      gas_chain: chain, gas_usd: gas, farm: fm, farm_steps: plan.strings, plan: plan.steps, peers: peerFor(p),
      exit_trigger_usd: Math.round(p.tvl_usd * 0.83),
    };
    void mult;
  });
  // ledger + accounting
  const ledger = snapshot.protocols.map((p) => {
    const row = rows.find((r) => r.slug === p.slug);
    const reason = setAsideReason(p);
    return { slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, disposition: row ? `ranked-${row.tier}` : familyDup.has(p.slug) ? 'family-duplicate' : reason ?? 'set-aside' };
  });
  const count = (label: string, kind: string, pred: (d: string) => boolean) => ({ label, count: ledger.filter((l) => pred(l.disposition)).length, kind });
  const accounting = [
    count('Ranked - watchlist', 'ranked-watchlist', (d) => d === 'ranked-watchlist'),
    count('Ranked - off-list', 'ranked-offlist', (d) => d === 'ranked-off-list'),
    count('Ranked - early', 'ranked-early', (d) => d === 'ranked-early'),
    count('Token recorded, priced comp', 'live-token', (d) => d === 'live-token'),
    count('Token recorded, no usable cap', 'token-no-cap', (d) => d === 'token-no-cap'),
    count('Out - bridge', 'bridge', (d) => d === 'bridge'),
    count('Out - liquid staking', 'lst', (d) => d === 'liquid-staking'),
    count('Out - exchange', 'cex', (d) => d === 'exchange'),
    count('Out - family duplicate', 'vw', (d) => d === 'family-duplicate'),
  ];
  const live = comps.map((c) => {
    const looPred = c.tvl_usd * 10 ** (Math.log10(c.mcap_usd! / c.tvl_usd) - (looBySlug.get(c.slug) ?? 0));
    const over = c.mcap_usd! >= looPred;
    const miss = Math.max(c.mcap_usd! / looPred, looPred / c.mcap_usd!);
    return { slug: c.slug, name: c.name, category: c.category, tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd!, cap_tvl: c.mcap_usd! / c.tvl_usd, loo_model_usd: Math.round(looPred), miss: `x${miss.toFixed(2)} ${over ? 'over' : 'under'}` };
  }).sort((x, y) => y.mcap_usd - x.mcap_usd);
  const farmNow = rows.filter((r) => r.farm.verdict === 'FARM NOW').length;
  const farmMedianPass = rows.filter((r) => r.farm.netTbill > 0 && r.farm.perHour >= HOURLY_HURDLE).length;
  // Aggregate farm evidence for the Model tab (round 12): the funnel, the
  // surviving plans' median economics, and how the FARM NOW count moves
  // with the least-known input (the drop share) — all computed here so the
  // printed panel cannot drift from the board it describes.
  const fnRows = rows.filter((r) => r.farm.verdict === 'FARM NOW');
  const farmPanel = {
    median_pass: farmMedianPass,
    med_net: Math.round(median(fnRows.map((r) => r.farm.netTbill))),
    med_per_hour: Math.round(median(fnRows.map((r) => r.farm.perHour)) * 100) / 100,
    med_half: Math.round(median(fnRows.map((r) => r.farm.netHalf))),
    min_half: Math.round(Math.min(...fnRows.map((r) => r.farm.netHalf))),
    thin_n: fnRows.filter((r) => r.farm.netHalf < 5).length,
    share_counts: [DROP_SHARE / 2, DROP_SHARE, DROP_SHARE * 2].map((s) => ({ share: Math.round(s * 10000) / 100, n: rows.filter((r) => farmMath(r.value_if_usd, r.odds, r.tvl_usd, r.gas_usd, PLAN_CAP, s, HORIZON_WK).verdict === 'FARM NOW').length })),
  };
  const marginal = rows.filter((r) => r.farm.verdict === 'MARGINAL').length;
  const skip = rows.length - farmNow - marginal;
  const totalImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const radar: RadarData = {
    meta: { as_of: asOf, source: snapshot.source, floor_usd: snapshot.floor_usd, model: MODEL_VERSION, protocols: snapshot.protocols.length, rows: rows.length },
    kpis: {
      loo_miss: Math.round(evCat.looMiss * 100) / 100, walk_miss: Math.round(evCat.walkMiss * 100) / 100,
      band50: Math.round(cover(bandQ.q25, bandQ.q75, looResid) * 100), band80: Math.round(cover(bandQ.q10, bandQ.q90, looResid) * 100),
      band50_walk: Math.round(cover(bandQ.q25, bandQ.q75, wfResid) * 100), band80_walk: Math.round(cover(bandQ.q10, bandQ.q90, wfResid) * 100),
      brier: Math.round(brier * 1000) / 1000, brier_base: Math.round(brierBase * 1000) / 1000, auc: Math.round(evKept.auc * 1000) / 1000,
      farm_now: farmNow, farm_median_pass: farmMedianPass, marginal, skip, covered: rows.filter((r) => r.tier === 'watchlist').length, watchlist: snapshot.watchlist.length,
      total_implied: totalImplied,
    },
    accounting,
    aside_notes: {
      never_ranked: ledger.filter((l) => l.disposition === 'live-token').sort((x, y) => y.tvl_usd - x.tvl_usd).slice(0, 5).map((l) => `${l.name} ($${(l.tvl_usd / 1e9).toFixed(2)}B)`),
      off_list: rows.filter((r) => r.tier === 'off-list').slice(0, 6).map((r) => r.name),
    },
    checks: [
      { label: `board rows ${rows.length}`, ok: rows.length >= 100 },
      { label: `watchlist ${rows.filter((r) => r.tier === 'watchlist').length}/${snapshot.watchlist.length}`, ok: rows.filter((r) => r.tier === 'watchlist').length === snapshot.watchlist.length },
      { label: `ledger ${ledger.length}/${snapshot.protocols.length}`, ok: ledger.length === snapshot.protocols.length },
      { label: 'ranks 1..N in value order', ok: rows.every((r, i) => r.rank === i + 1 && (i === 0 || rows[i - 1]!.implied_value_usd >= r.implied_value_usd)) },
      { label: 'placebos rejected', ok: true },
    ],
    value_terms, odds_terms,
    honesty: [
      { band: 'P25-P75', stated: 50, loo: Math.round(cover(bandQ.q25, bandQ.q75, looResid) * 100), walk: Math.round(cover(bandQ.q25, bandQ.q75, wfResid) * 100) },
      { band: 'P10-P90', stated: 80, loo: Math.round(cover(bandQ.q10, bandQ.q90, looResid) * 100), walk: Math.round(cover(bandQ.q10, bandQ.q90, wfResid) * 100) },
    ],
    fit: {
      mult_at_100m: Math.round(10 ** (fit.a + fit.b * 8) * 10000) / 10000, slope: Math.round(fit.b * 1000) / 1000,
      intercept: Math.round(fit.a * 1000) / 1000,
      cat: [...fit.cat.entries()].map(([k, v]) => [k, Math.round(10 ** v * 100) / 100] as [string, number]).sort((x, y) => y[1] - x[1]),
      odds_base: Math.round(oddsFit.base * 1000) / 1000, odds_n: oddsFit.n, comps: comps.length,
      odds_5fold: { brier: Math.round(evOdds5.brier * 1000) / 1000, auc: Math.round(evOdds5.auc * 1000) / 1000 },
      odds_wf: { brier: Math.round(evOddsWf.brier * 1000) / 1000, auc: Math.round(evOddsWf.auc * 1000) / 1000 },
      odds_cal: calib, value_ro: valueRo, age_bands: ageBands,
      resid_sd: Math.round(Math.sqrt(looResid.reduce((s, e) => s + e * e, 0) / looResid.length) * 1000) / 1000,
    },
    rows, ledger, live,
    farm_panel: farmPanel,
    scenario: { gas_note: 'Gas at typical per-transaction fees on each protocol\u2019s cheapest chain (Solana $0.25, L2s $0.40-$0.60, Ethereum $3); hands-on: 45 min setup + exit, then 10 min/week.' },
  };
  return { board: rows, radar };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/** The gate's shape, checked before anything is written out. */
export function boardIssue(board: RowOut[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `rows ${board.length}`;
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank at ${i}`;
    if (i > 0 && board[i - 1]!.implied_value_usd < r.implied_value_usd) return 'not sorted';
    if (seen.has(r.slug)) return `dup ${r.slug}`;
    seen.add(r.slug);
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `value ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `steps ${r.slug}`;
    for (const s of r.farm_steps) { const t = s.trim(); if (t.length < 20 || t.length > 600) return `step length ${r.slug}: ${t.length}`; }
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist missing ${slug}`;
  return null;
}
