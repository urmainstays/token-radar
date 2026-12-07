// Unit tests for the radar model — run: node --test tests/model.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRadar, boardIssue, parseSnapshot, farmMath, median, quantile, rng, hashSlug, setAsideReason, type SnapshotProtocol } from '../lib/model.ts';

const snapshot = parseSnapshot(readFileSync(process.env.SNAPSHOT_PATH ?? new URL('../../token-radar-kit/token-radar-01-kit/input/snapshot.json', import.meta.url), 'utf8'));

test('median and quantile are exact on known inputs', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(quantile([10, 20, 30, 40], 0.5), 30);
});

test('rng is deterministic and slug hashes are stable', () => {
  const a = rng(42); const b = rng(42);
  assert.equal(a(), b());
  assert.equal(hashSlug('steakhouse-financial'), hashSlug('steakhouse-financial'));
});

test('farm math: a tiny-TVL row earns more per deposit than a giant', () => {
  const small = farmMath(7_000_000, 0.8, 15_000_000, 0.3);
  const giant = farmMath(60_000_000, 0.7, 2_750_000_000, 0.2);
  assert.ok(small.drop > giant.drop);
  assert.ok(small.perHour > giant.perHour);
});

test('set-aside: wrapped and staked products of traded underlyings are not ranked', () => {
  const proto = (over: Partial<SnapshotProtocol>): SnapshotProtocol => ({
    slug: 'x', name: 'X', category: 'Lending', chains: ['Ethereum'], tvl_usd: 10_000_000,
    change_7d: 0, mcap_usd: null, listed_at: '2024-01-01', gecko_id: null, symbol: null, ...over,
  });
  assert.equal(setAsideReason(proto({ category: 'Liquid Staking' })), 'liquid-staking');
  assert.equal(setAsideReason(proto({ category: 'Liquid Restaking' })), 'liquid-staking');
  assert.equal(setAsideReason(proto({ category: 'Restaked BTC' })), 'liquid-staking');
  assert.equal(setAsideReason(proto({ category: 'Bridge' })), 'bridge');
  assert.equal(setAsideReason(proto({ category: 'Canonical Bridge' })), 'bridge');
  assert.equal(setAsideReason(proto({ category: 'CEX' })), 'exchange');
  assert.equal(setAsideReason(proto({ category: 'Lending' })), null);
  assert.equal(setAsideReason(proto({ gecko_id: 'x', symbol: 'X', mcap_usd: 5 })), 'live-token');
  assert.equal(setAsideReason(proto({ gecko_id: 'x', symbol: 'X' })), 'token-no-cap');
});

test('board passes the gate shape on the fixture snapshot', () => {
  const { board, radar } = buildRadar(snapshot);
  assert.equal(boardIssue(board, snapshot), null);
  assert.ok(board.length >= 100);
  assert.equal(radar.ledger.length, snapshot.protocols.length);
  const covered = board.filter((r) => r.tier === 'watchlist').length;
  assert.equal(covered, snapshot.watchlist.length);
});

test('board is sorted by implied value with ranks 1..N', () => {
  const { board } = buildRadar(snapshot);
  board.forEach((r, i) => {
    assert.equal(r.rank, i + 1);
    if (i > 0) assert.ok(board[i - 1]!.implied_value_usd >= r.implied_value_usd);
  });
});

test('every farm step string is within the gate length bounds', () => {
  const { board } = buildRadar(snapshot);
  for (const r of board) {
    assert.ok(r.farm_steps.length >= 3 && r.farm_steps.length <= 12);
    for (const s of r.farm_steps) assert.ok(s.trim().length >= 20 && s.trim().length <= 600, `${r.slug}: ${s.trim().length}`);
  }
});

test('accounting sums to the whole snapshot', () => {
  const { radar } = buildRadar(snapshot);
  const total = radar.accounting.reduce((s, a) => s + a.count, 0);
  assert.equal(total, snapshot.protocols.length);
});

test('two builds are byte-identical', () => {
  const a = buildRadar(snapshot);
  const b = buildRadar(snapshot);
  assert.equal(JSON.stringify(a.board), JSON.stringify(b.board));
  assert.equal(JSON.stringify(a.radar.kpis), JSON.stringify(b.radar.kpis));
});
