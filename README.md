# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/urmainstays/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/urmainstays/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Pre-token protocols ranked by what their launch would be worth if the record
stayed as it is — and a costed farm plan for every one of them.

Built for the make.fun bounty **token-radar-01** ("Build the best token launch
radar"). Model `lens-2`, fitted at run time from the sealed snapshot alone.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Requires Node.js 22.18+. No dependencies, no network. The program writes
`board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`
(via `vendor/makefun-board.ts`) into the output directory. Open
`out/dashboard/index.html` in a browser — it renders fully offline.

## The model

- **Value** — on the 94 priced peers whose category resembles the board,
  `log10(market cap / TVL)` is fitted against `log10(TVL)` (the size curve),
  plus a hard-shrunk per-category residual (λ=20). Leave-one-out median
  miss ×3.66; walk-forward by listing date ×2.17.
- **Odds** — a logistic fit on 534 peers that could rank or already
  record a token, with a listing date (327 record one): no-token age, a
  hinge at 2 years, size, 7-day growth, a category base-rate offset
  pooled hierarchically through economic groups, and a versioned-entry
  flag. Brier 0.161 against a 0.237 base rate, AUC 0.835; walk-forward
  Brier 0.199, AUC 0.742.
- **Implied value** = value if it launches × token odds. Bands are the
  leave-one-out residual quantiles; measured coverage 51% / 81% against
  the stated 50% / 80%.
- **Farms** — expected drop = drop share × value-if-launches × odds ×
  pro-rata share of TVL, minus gas on the cheapest chain and the T-bill
  carry on the deposit. Verdicts use the median case; the P25 case is
  printed on every detail view as the risk line.

Terms that were tried and rejected (7-day growth, age and chain count for
value, interactions, a quadratic curve, a placebo category shuffle) are
printed in the dashboard's model cards with the held-out numbers that
rejected them. The full audit is in `docs/model-audit.md`. No feature is
derived from the watchlist itself — the list is built from the answer, so
it would leak by construction.

## Layout

- `main.ts` — entry point
- `lib/model.ts` — snapshot parsing, fits, farm plans, board builder
- `dashboard/` — static page (no network, no framework)
- `screenshots/` — board, detail, filtered views
- `vendor/makefun-board.ts` — make.fun's dossier library, byte-identical to the kit
- `tests/` — `node --test tests/model.test.ts`
- `tools/` — gate simulator, sandbox-fidelity runner, screenshot script
- `docs/` — requirements checklist, skills map, design, model audit

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
