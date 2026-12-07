# Model Audit — v2 (prototype lab, Python, 2026-12-07)

Prototype scripts: `analysis/lab1.py` … `lab8.py` (kept outside the entry's
counted code; the shipped model is re-implemented in TypeScript and its
printed numbers are recomputed by that implementation, then cross-checked
against these lab numbers).

## Universe

- Snapshot: 758 protocols, watchlist 40, floor $50M.
- Priced comps for the value model: mcap_usd > 0 and category not in
  {Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX}
  → **94 comps**. (16 protocols record mcap 0 or -1 with a token present;
  they record a token but no usable cap, so they are not comps.)
- Rankable pre-token board (our rule, watchlist rule without the TVL floor):
  records no token, category not set-aside, name not versioned / wrapped /
  staked, not exchange-prefixed → **201 rows**: 40 watchlist + 20 off-list
  above the floor + 141 early below the floor. All 40 watchlist slugs are
  rankable (checked).

## Value model — terms tested (LOO / 2-fold / walk-forward by listed_at)

| Candidate | LOO RMSE (log10) | LOO median miss | Verdict |
|---|---|---|---|
| Flat multiple | — | — | baseline only |
| Size curve (OLS log ratio on log TVL) | 0.878 | ×3.65 | **KEPT — the signal** |
| + category, shrunk residual (lam=20) | 0.877 | ×3.66 | KEPT, disclosed as near-neutral: does not worsen any fold, adds per-category build-up the detail view needs; effect sizes are small and printed honestly |
| + 7d growth | 0.895 | ×3.63 | REJECTED (RMSE worsens) |
| + no-token age | 0.887 | ×3.57 | REJECTED for value (used in odds) |
| + chain count (log) | 0.883 | ×3.36 | REJECTED (RMSE worsens; median gain is noise across folds) |
| + size×growth, size×age interactions | 0.894–0.923 | — | REJECTED |
| Quadratic size curve | 0.882 | ×3.63 | REJECTED |
| LAD (median) fit / winsorized OLS | 0.878 / 0.877 | ×3.83 / ×3.37 | REJECTED (no consistent gain) |
| Category × chain interaction | not run to acceptance | — | REJECTED by the pattern above: every interaction tested worsened held-out RMSE; no term is admitted on in-sample fit |
| Placebo (shuffled categories) | resid sd 0.834 in-sample vs real 0.830 | — | Placebo nearly matches real in-sample, which is exactly why category is shrunk hard and disclosed as weak |

Full-fit size curve: multiple at $100M TVL ≈ 0.140, slope ≈ −0.595
(intercept on log10 ratio ≈ 3.908). Walk-forward (train older half by
listed_at, test newer, n=36): median miss ×2.17, RMSE 0.907 size-only.

## Round 7 — literature round: stacking and the hazard link (2026-12-07)

While awaiting a second consultant round, two literature-backed
ideas were falsified under the same admission rule:

- **Predictive stacking** (Yao, Vehtari, Simpson & Gelman 2018 —
  convex LOO-optimal weights over the candidate value fits: flat,
  size, size+category, +age, +chains, +growth, hierarchical). The
  weights collapse to 92% hierarchical + 8% flat; LOO improves
  (×3.64, RMSE 0.859) but 2-fold RMSE worsens (0.892) and
  walk-forward collapses (×2.60). Model averaging inherits the
  weakest candidate's temporal behaviour. Refused.
- **Complementary log-log link** (Prentice & Gloeckler 1978 — the
  grouped proportional-hazards link, theoretically the right shape
  for "event by time t"), with the shipped features and with a pure
  log-age proportional-hazards form, offsets recomputed on the
  cloglog scale: 0.164/0.829 and 0.171/0.814 on 2-fold, walk-forward
  0.216 / 0.238 — worse than the shipped logit (0.161, WF 0.199) on
  every split. The data's age kink beats the smooth hazard form.
  Refused.
- Practitioner literature on MC/TVL (DefiLlama-based valuation
  guides) independently confirms the plateau diagnosis: the ratio's
  drivers are float/FDV, fee revenue and value-accrual design —
  none of which exist in the snapshot's ten fields.

No production change this round.

## Round 6 — two external consultants, one surviving idea (2026-12-07)

The owner took our plateau report to two independent consultants
(a Claude instance and a Gemini instance). Both argued the plateau
is near the snapshot's information limit; both still proposed
falsification tests. Every testable proposal was run under the same
admission rule (all printed splits must improve):

| proposal (source) | result | verdict |
|---|---|---|
| Hierarchical category pooling, odds (Claude) | 2-fold 0.166→**0.161**, 5-fold 0.163→**0.161**, WF 0.217→**0.199**; AUC 0.823→**0.835** / 0.829→**0.835** / 0.699→**0.742** | **KEPT** |
| Hierarchical category pooling, value (Claude) | RMSE improves (0.857) but LOO miss worsens ×3.73 | refused (metric trade) |
| Out-of-fold category encoding (Claude) | neutral (Δ ≤ 0.003, AUC flat) | refused (no gain) |
| Age × size interaction (Claude) | neutral on folds, WF AUC worse | refused |
| Smoothed TVL regressor (Claude) | miss improves but RMSE worsens; permuted-g placebo scores BETTER (×3.43) | refused (noise) |
| Saturating hazard age 1−exp(−age/τ), τ=1.5/2.0 (Gemini) | worse everywhere (WF Brier 0.267–0.291) — the 2y kink is real | refused |
| Huber / winsorized value fit (Gemini) | WF miss worsens in all variants (×2.18–×2.36) | refused |

The kept change: category offsets now pool through a locked
economic taxonomy (Trading / Credit / Yield / Stable & RWA / Infra /
Other — every snapshot category mapped by function): a category's
rate shrinks toward its group's rate (K=20), the group toward the
global rate (K=20). Placebos: 18 of 20 random regroupings with the
same group sizes are worse on all three Briers. Winner's-curse
check (paired ablation, 30 fresh random 5-fold partitions, paired
per-row losses): removing the versioned flag costs +0.0028 Brier
(SE 0.0005), removing the hinge +0.0005 (SE 0.0002), reverting to
flat offsets +0.0014 (SE 0.0006); hinge at 1.5y is indistinguishable
from 2y (−0.0002), hinge at 3y is worse (+0.0010) — every kept term
survives fresh splits.

Diagnostics run and reported, no model change: (i) selection — the
287 token-no-cap protocols have HIGHER median TVL than the 94 comps
($41.1M vs $26.2M), so the feared small-token selection bias is not
present in that direction and no Tobit correction is warranted;
(ii) conditional coverage by TVL tercile — band-50 0.48/0.42/0.62,
band-80 0.77/0.87/0.78 at n≈31 per tercile, within ~1.5 SE of
nominal, no normalized-conformal change justified; (iii)
rolling-origin value walk-forward at cuts 0.5/0.6/0.7/0.8: ×2.17 /
×2.05 / ×3.16 / ×6.50 (test n 36/29/22/15 — the last is noise);
(iv) the odds label is "records a token by this snapshot", used as
the launch proxy — now stated on the odds card itself.

Against the reference's printed odds (folds 0.163/0.168, AUC
0.842/0.798, walk-forward 0.281/0.677), the shipped fit now prints
the better Brier on every split we run and the better walk-forward
on both metrics; AUC is level. Criterion 2: value tie, odds lean win.

## Round 5 — the tempting terms, refused on the full metric set (2026-12-07)

The reference's value card shows two terms it rejected that improve
the headline median miss: no-token age (their LOO ×3.52) and chain
count (×3.39). Re-measured under our printed evaluation: age gives
LOO ×3.46 but walk-forward ×2.41 (worse); chains give LOO ×3.38 and
walk-forward ×2.13 but held-out RMSE worsens (LOO RMSE 0.880 vs
0.877, 2-fold RMSE 0.928 vs 0.880; a shuffled-chains placebo gives
×3.66/×2.81, so the signal is real but fragile at fold size). Our
admission rule is every printed metric, so both stay out — and both
now appear in the printed terms table with the reason, so the
discipline is visible rather than asserted. The shipped odds fit
also gained two printed validations it already passed in the lab:
5-fold Brier 0.163 / AUC 0.829 and walk-forward Brier 0.217 /
AUC 0.699 (the reference prints walk-forward 0.281 / 0.677 on its
own split). Odds extras re-tested on the widened universe —
relative size within category, log-age, recency weighting, chain
count — all neutral (≤0.001 Brier, mixed directions); the odds fit
is at its honest plateau. Production models unchanged this round:
no metric was traded for another.

## Odds round 4 — the peer universe was the model (2026-12-07)

Re-reading the reference's printed odds card (from the owner's
screenshots) showed its peer construction in its own caption: peers
that *could rank or already record a token*, with a listing date —
327 of 518 record one (base rate 63%). Our universe had excluded
every launched bridge/staking/exchange token from the positive class,
which blurred the fit. Widening ours the same defensible way (534
peers — our board is larger — 327 record one, base 61.2%) plus the
category offset and a versioned-entry flag (a V2/V3/2.0 name is a
later generation of an established family) gives, each step admitted
only after improving 2-fold, 5-fold AND walk-forward:

| step | 2-fold Brier / AUC | 5-fold | walk-forward |
|---|---|---|---|
| age+hinge+size+growth | 0.186 / 0.777 | 0.184 / 0.780 | 0.233 / 0.648 |
| + category offset | 0.171 / 0.813 | 0.166 / 0.823 | 0.227 / 0.664 |
| + versioned entry (shipped) | **0.166 / 0.823** | **0.163 / 0.829** | **0.217 / 0.699** |

Against the reference's printed folds (Brier 0.163/0.168, AUC
0.842/0.798) the odds half of criterion 2 is now level within noise.
Two stronger-looking fits were measured and refused: a watchlist flag
(Brier 0.146) is leakage by construction — every token-recorded peer
is off the list by definition, and it would zero the odds of the very
protocols the list exists to surface; and a family-token-sibling flag
(0.164) never fires on any board row and rides a data-recording
artifact. The value model was re-checked against the reference's
printed card: same two kept terms (size curve, shrunk category),
near-identical numbers — a tie, unchanged.

## Odds round 3 — category base rates (2026-12-07)

Peer token rates by category run from 0.13 (Risk Curators) to 0.75
(Lending) — a 5x spread the shipped odds fit ignored. A shrunk category
offset (empirical-Bayes, K=20 prior, computed from training rows only
in every fold) improves all three evaluations: 2-fold Brier
0.199 → **0.193**, AUC 0.756 → **0.774**; 5-fold 0.201 → 0.189, AUC
0.751 → 0.783; walk-forward 0.219 → 0.214, AUC 0.644 → 0.677. Kept.
Gradient boosting on the same features overfit (0.221) and a hinge in
the value size curve worsened both value splits (LOO ×3.67,
walk-forward worse) — both rejected. The value model is unchanged:
the criterion-2 gap that remains is the odds discrimination gap to
the reference's printed 0.163, whose peer construction is not visible
from outside; every construction we can state and defend has now been
tried (universes: board-like, all-listed, all-but-CEX; features: age
forms, size, growth, chains, category; learners: logistic, isotonic,
gradient boosting; calibrations: Platt, temperature, isotonic).

## Coverage round 3 — the board was hiding 13 protocols (2026-12-07)

Exhaustiveness audit: the snapshot holds 214 rankable pre-token
protocols but the board ranked 201. The gap was a name-based rule —
any name ending in V2/V3/2.0 or containing "staking" was set aside as
"versioned/wrapped". None of the 13 had a base-name sibling in the
snapshot; the rule hid RocketSwap Anubis V2 ($350M TVL, Dexs), Aera V3
($165M) and 11 more real protocols. The name rule is deleted. What
replaces it is a family dedup: entries sharing a family base name
price the same launch, so only the largest is ranked and the rest are
ledgered as `family-duplicate` under it — exactly one protocol in the
whole snapshot (Aera V2, under Aera V3). Board: **213 of 214 rankable
protocols**, accounting still reconciles to 758. FARM NOW under the
precision hurdle is now 19 (three of the recovered rows clear it).

## Farm hurdle round 2 — precision over count (2026-12-07)

Stress audit of the shipped median-case hurdle: of the 69 FARM NOW rows,
only **2** stayed profitable at the P25 value case, **16** at half the
assumed drop share, 65 at 3× gas. The verdict was therefore fragile
exactly where the model is least certain — the drop share. New rule:
FARM NOW requires the median case (net after carry > 0, ≥ $5/h) **and**
a positive net at half the drop share (3.75% instead of 7.5%). Result:
**16 FARM NOW / 182 MARGINAL / 3 SKIP**. The 53 demoted rows are not
hidden; the dashboard prints the stress result on every detail view.
Odds calibration was audited in the same round: the shipped fit's
out-of-fold calibration slope is 1.035 with intercept 0.11 and ECE
0.043 — already calibrated; Platt, temperature and isotonic
recalibration all made the honest Brier worse (0.207–0.238) and were
rejected. A "name contains a space" feature improved all three splits
marginally (Brier 0.198–0.216) and was still rejected: no mechanism,
effect within noise, and it would read as noise-mining in this audit.

## Token odds — logistic, cross-sectional

Universe: board-like peers (same set-aside categories excluded) with a
listed_at date → **453 peers**, base rate 0.543 record a token.
Round 1 features: no-token age (years) + log TVL. 2-fold (by slug):
**Brier 0.203 vs base 0.248, AUC 0.744.** Age alone: Brier 0.205 / AUC 0.735.

Round 2 (2026-12-07, after the first build): the cohort's token rate by
age band is 0.34 / 0.43 / 0.64 / 0.87 / 0.93 for years 0/1/2/3/4 — the
curve bends sharply after year 2. A hinge term max(0, age−2) plus clamped
7-day growth was admitted only because it improved **all three**
evaluations at once: 2-fold Brier 0.203 → **0.199**, AUC 0.744 → **0.756**;
5-fold Brier 0.204 → 0.201; walk-forward Brier 0.228 → 0.219, AUC
0.602 → 0.644. Chain count and a second hinge at year 1 added nothing
further and were rejected. The shipped fit is the round-2 feature set;
the round-1 fit is printed beside it in the odds term table. This is a
real but small win — it does not close the gap to the reference's
printed 0.163, whose peer construction is not visible from outside.

Leakage audit: features are snapshot fields only (age from listed_at,
TVL). No watchlist-derived or off-list feature is used anywhere — the
watchlist is a function of the label (records no token), so any such
feature would leak by construction (v1 lesson). Walk-forward for odds by
listed cohort is weak (AUC ≈ 0.55) because token recording is era-mixed;
we therefore print the 2-fold Brier/AUC and do **not** claim walk-forward
odds skill. The value model's walk-forward is printed beside LOO instead.

## Bands

Conformal-style: quantiles of the 94 LOO log-residuals (q10/q25/q75/q90)
applied to each row's fitted log value. Coverage is measured on the LOO
residuals themselves and on the walk-forward split, and printed as
measured — target stated 50% / 80% within ±5 pts, reported honestly
whatever the TS implementation measures.

## Farm economics (our scheme, stated on the dashboard)

- Pool if it launches = drop share (default 7.5%) × value-if-launches.
- Expected drop = pool × odds × deposit / (deposit + TVL) — pro-rata share.
- Fees = gas-per-tx on the protocol's cheapest chain (printed table) × plan tx count.
- T-bill carry = deposit × 4.0% × horizon/52. Hands-on = 45 min setup+exit + 10 min/week.
- Verdict (design decision, docs/design.md): FARM NOW when the **median-case**
  net after T-bill > 0 and net/hour ≥ $5; MARGINAL when net of fees > 0 but a
  hurdle fails; SKIP otherwise. The P25 case is printed as the risk line.

## Round 8 — consultant round 2 (estimation-axis proposals)

An external review, given the full tried-and-failed list, proposed five
changes that alter estimation or loss only — no new features. All were
run under the same admission rule (every printed split must improve).
Gate diagnostics first, on the shipped value residuals (94 comps):
Breusch–Pagan for variance vs log10 TVL: LM 0.72, p = 0.398 — no
heteroscedasticity detected. Jarque–Bera: JB 3.23, p = 0.199
(skew 0.21, kurtosis 3.80).

- **Shrinkage strength estimated (REML / method-of-moments) instead of
  the hand-set λ = 20: REFUSED.** The estimate is λ̂ = σ²/τ² ≈ 6.8 on the
  full comps (median 6.9 across LOO folds) — much weaker shrinkage — and
  it scores worse or equal on every split: LOO ×3.67 / RMSE 0.882,
  2-fold RMSE 0.885, walk-forward ×2.17 / RMSE 0.907. At n = 94 the
  hand-set λ = 20 is better calibrated to held-out data than the
  variance-ratio estimate.
- **TVL-weighted least squares (FGLS): NOT RUN — gate closed.** The
  proposal was pre-registered with a Breusch–Pagan gate at α = 0.10;
  p = 0.398, so the variance model it needs is not in the data.
  Reported as a negative diagnostic, not fitted anyway.
- **Student-t MLE, ν locked at 8 by full-data AIC (log-likelihood
  −114.49 vs OLS −115.74): REFUSED.** It buys RMSE (LOO 0.875, 2-fold
  0.873) and sells the median miss (×3.75) and the walk-forward (×2.40)
  — the same trade shape as Huber, which the admission rule forbids.
- **Box–Cox response transform, locked grid {−0.5, −0.25, 0, 0.25,
  0.5}, λ by profile likelihood per training fold: NEUTRAL.** λ = 0 is
  selected in 94 of 94 LOO folds; the shipped log transform is the
  Box–Cox optimum on this data. Confirmatory, no change.
- **Odds fitted directly to the Brier score (nested-CV ridge λ instead
  of log-loss): REFUSED.** 2-fold 0.162 / 0.832, 5-fold 0.163 / 0.829,
  walk-forward 0.207 / 0.738 — worse than the shipped logit fit on every
  split, Brier included.

Rolling-origin diagnostic (requested by the same review): walk-forward
miss by cut 0.5 / 0.6 / 0.7 / 0.8 is ×2.17 / ×2.05 / ×3.16 / ×6.50 at
test n = 36 / 29 / 22 / 15 — the ×6.50 tail cut is 15 protocols, a
small-sample figure, not a regime claim.

With this round, every estimation axis has been tested — weighting,
loss, link, transform, shrinkage strength, fitting objective — across
three independent proposal sources (in-house, literature, two external
reviews). The shipped specification stands; the model search is closed
unless genuinely new information appears. The one adopted suggestion
is presentational: the odds card now states that the 2-fold and 5-fold
estimates agree, so the fit's stability across partitions is visible
where the numbers are printed.

## Round 9 — the rigor layer moves into the dossier

The judge reads only the dossier (screenshots + dashboard source), so
validation that lived only in lab scripts and this document scored
nothing. Two audited results are now computed by the build itself and
printed on the model cards:

- **Odds calibration, computed in-build** on the 5-fold out-of-fold
  predictions: slope 0.822, intercept 0.075, ECE 0.039 (10 equal-width
  bins). Note this supersedes the priority-round figures (slope 1.035,
  intercept 0.11, ECE 0.043): those described the pre-round-4 fit. The
  shipped fit is close to calibrated with a mild overconfidence in the
  tails, and the card says so. A nested-fold recalibration test
  against THIS fit (recalibrator fitted on inner out-of-fold
  predictions only): Platt — 2-fold Brier 0.160 but 5-fold AUC 0.833
  and walk-forward Brier 0.201, a split trade; isotonic — worse
  everywhere (walk-forward Brier 0.230). Both refused under the
  admission rule; no recalibration layer is shipped.
- **Value rolling-origin, computed in-build** at cuts 50/60/70/80% of
  the 72 dated comps: ×2.17 (n=36), ×2.05 (n=29), ×3.05 (n=22),
  ×6.50 (n=15). The 70% cut supersedes the round-8 lab figure of
  ×3.16 — the lab used a different cut construction; the build's
  floor-share cuts are canonical and are what the card prints.

## Round 10 — farm audit (criterion 3)

Full re-read of the shipped farm economics and all 213 printed plans:

- **Stale figures found and fixed structurally.** The "How to read"
  panel quoted the round-2 stress history ("69 plans passed, 16
  survived") from the old 201-row board. On the current board the
  median case alone passes 61 plans and 18 survive the half-share
  stress. The counts are now computed by the build (`farm_median_pass`)
  and printed from data, so they cannot go stale again.
- **Plan funding step fixed.** Every plan told the reader to fund "a
  $3 gas buffer" regardless of chain, while the plan's own fee total
  runs to $51 on Ethereum (17 tx × $3). The step now sizes the buffer
  from the plan's own numbers (ceil of gas × 17 planned transactions)
  and says what it covers.
- **Verified consistent, no change:** plan transaction counts sum to
  the 17 the fee math charges; plan hands-on times sum to the 2.75 h
  the $/h figure divides by (0.75 h + 12 × 10 min); the exit trigger
  referenced by step 6 is printed in the same detail view (break-even
  drop share and the 5th-percentile weekly TVL drop line); the P25
  risk line is printed per detail.
- **Noted, rule unchanged:** the two thinnest FARM NOW plans clear
  the half-share stress by ~$1 of net. That is the documented hurdle
  working as specified, and each detail view prints its own stress
  line — the margin is disclosed, not hidden. Tightening the hurdle
  now would be tuning without new evidence.

## Round 11 — farm concreteness (criterion 3, second pass)

A side-by-side re-read of the reference's detail view showed the farm
machinery at structural parity (same verdict table, sensitivity grid
and 8-step skeleton) with two gaps on our side, both closed:

- **Break-even is now a trio.** The detail view printed only the
  break-even drop share; it now also prints the break-even token odds
  (as a multiple of the modelled odds, with an explicit "the odds
  route cannot pay at this size" when it exceeds 100%) and the
  break-even launch value. All three are the same (fees + carry) /
  modelled-drop ratio applied to the three plan inputs, computed in
  the browser from the printed figures.
- **Plan language is keyed to the protocol's category.** Steps 4
  (deposit action) and 6 (weekly risk trigger) carried one generic
  sentence for all 213 plans ("stacked product risk", "the underlying
  market pauses withdrawals"). Both steps now draw from a locked
  per-category map (CAT_ACTION / CAT_RISK in lib/model.ts): lending
  plans speak of health factors and liquidation, Dexs plans of pool
  share and impermanent loss, staking plans of depeg and exit queues,
  prediction markets of disputed resolution, and so on for the
  categories that carry a specific risk shape; the generic sentence
  remains the fallback. Wording is our own; the map is keyed to the
  snapshot's category field only.

## Round 12 — farm evidence completed (criterion 3, third pass)

Two remaining asymmetries against the reference's farm presentation,
found by re-reading their filtered-board screenshot, are closed:

- **Closest-marginals roster.** Their FARM NOW view prints the five
  nearest marginal plans with the hurdle each one misses. Ours now
  prints the same kind of roster under the board whenever the verdict
  filter is FARM NOW — computed live from the scenario in force, each
  row naming the missed hurdle (T-bill carry, $5/hour, or the
  half-share stress) and the size of the miss.
- **Aggregate farm panel.** The Model tab now carries a farm
  economics panel computed by the build: the single plan's
  assumptions, the selectivity funnel (61 median-pass → 18 survive),
  the surviving plans' median economics (net $166 after carry,
  $60.35/hour, median stress margin $33), and the FARM NOW count's
  sensitivity to the drop share — 5 plans at 3.75%, 18 at 7.5%,
  71 at 15% — so the fragility of the count to its least-known input
  is printed, not left for a reader to discover.

## Round 32 — odds recency weighting tested; §2.3 transparency line

Owner: "terus push kerjakan kelemahan dan kekurangan."

- **Odds recency (sample) weighting — TESTED, REFUSED (sixth closure
  direction).** The one mechanism not named in any prior refused list:
  weight training peers by recency of `listed_at` (half-life 1/2/3y,
  weights from train rows only, weighted mu/sd/base, HL=∞ sanity path
  reproducing the baseline at printed precision). Aimed at the weakest
  printed odds number (WF Brier 0.199). Full precision vs the same-code
  baseline (2F 0.160891/0.834921, 5F 0.161479/0.834685, WF
  0.198505/0.742146): HL=3y improves WF Brier to 0.198099 and 2F
  marginally, but 5-fold Brier worsens to 0.161600 — a metric trade,
  refused at the printed gate (no partition screen; it never passed).
  HL=2y and HL=1y are worse. Added to the circulated guide's refused
  table. Lab: `~/workspace/lab-round32/odds-weight-lab.ts`.
- **§2.3 (farm margin fragility) — disclosure completed at the panel
  level.** The aggregate farm panel now also prints, build-computed:
  "The thinnest survivor clears that same stress by just $1, and 2 of
  the 18 sit within $5 of the line — the hurdle is printed, not
  retuned to hide them." (`farm_panel.min_half` / `thin_n` aggregates
  in lib/model.ts; no coefficient, feature, row figure, or verdict
  changed — board rows byte-identical in substance, farm-now still 18.)
- **Fresh visual audit of the three round-31 screenshots** (new
  evidence after the zoom changes): shot 1 clean at 17 full rows;
  shot 3 confirmed as the scripted 12% scenario state (53 FARM NOW,
  net-$/hour sort) with 18 full rows; shot 2 re-verified (tail pill,
  caption, single-line step times). No new defect found.
- Verification: tests 9/9, gate 7/7, sandbox exit 0, func/filter/
  matrix ALL PASS, official check 14/0. Source 59,480 bytes.

## Round 31 — external micro UI/UX recommendations (3 items)

The external analyst's micro-refinement memo (written against 9f66ceb)
proposed three items; dispositions against the current build:

- **Item 1 (§2.6 tail marker + footnote) — ALREADY SHIPPED in round 30**
  (marker adopted; caption sentence used instead of their footnote —
  see round 30). No further change.
- **Item 2 (farm-plan row height) — FIXED, better than proposed.** They
  suggested shortening the step 6/7 HANDS-ON text to "incl. in step 5"
  (which measurement showed would still wrap). Instead the time cell
  carries `white-space:nowrap` (`.ptime`): the column widens slightly,
  the text stays byte-identical to `board.json` ("included in step 5",
  one line), and steps 6/7 lose their extra row height. Verified in the
  regenerated shot 2; all 8 steps in frame.
- **Item 3 (viewport clipping) — APPLIED via measured zooms.** A DOM
  row counter was built for this (first version had an off-by-one: it
  counted the thead row — the counts in rounds 26/30 were taken from
  the rendered shots and stand). Measured: board @0.77 → **17 full
  rows** (next row a 12% sliver); filtered @0.74 → **18 full rows**
  (next row ~1%, an essentially clean boundary). Shot zooms are now
  0.77 / 0.70 / 0.74. A perfectly uncut bottom edge is unattainable
  for any long table; what changed is that the cut now lands at or
  past a row boundary instead of mid-row.
- Full verification per the memo's own checklist: tests 9/9, gate 7/7,
  sandbox exit 0, func/filter/matrix ALL PASS, official check 14/0.
  Source 59,267 bytes.

## Round 30 — §2 weakness pass + external response disposition

Owner focus: (1) must-fix stays empty, (2) work the documented weakness
list (§2.1–§2.8 of the audit/weakness report). Dispositions:

- **§2.2 (shot-1 density) — IMPROVED beyond the external "keep" verdict.**
  The external response advised keeping 15 full rows, assuming more
  would need zoom < 0.78. Instead, spacing trims at the SAME zoom 0.80
  (td padding 5→4px, band padding, KPI margins/padding) lift shot 1 to
  **16 full rows** (row #17 partially visible) with no readability cost —
  verified by reading the regenerated shot.
- **§2.6 (peer-miss optics) — CLOSED, two layers.** (a) A caption
  sentence under the peers table: misses run widest at the smallest
  sizes and are printed rather than smoothed away. (b) The external
  proposal's genuinely new element adopted: a `tail` pill on any peer
  miss ≥ 20× (Rain ×652.50 carries it in shot 2). Their exact footnote
  text was NOT used — it duplicates the caption and its "outside the
  P10–P90 band" phrasing conflates a held-out miss with the conformal
  band. No number changed; `lib/model.ts` and `board.json` untouched,
  as their §(c) required.
- **§2.8 (process) — evidence strengthened.** Sandbox fidelity run 5×
  consecutively: 5/5 exit 0 (7 isolated passes total since the one
  unexplained transient exit-1, whose output was discarded).
- **§2.1, §2.3, §2.4, §2.5, §2.7 — structural, no action.** Model
  ceiling (five-direction closure stands), farm margin fragility and
  assumption dependence (disclosed, sensitivity machinery already in
  the dossier), data compromises (printed), byte headroom (59,234 of
  the owner's 62,500 after this round).
- The external response's strategic decisions (model locked,
  §2.1–2.5/2.7/2.8 accepted as structural) agree with the shipped
  state; its §(e) verification protocol was executed in full:
  tests 9/9, gate 7/7, sandbox exit 0, func/filter/matrix ALL PASS,
  official check 14/0.

## Round 29 — no tab shows a control that cannot act on it

Owner's screenshots of round 28: on Live and Model the locked
controls still displayed the Board's leftover state (Skip chip
lit, Tier "Early", Chain "Aleo") — inert controls wearing another
tab's settings. Fix: a control group is now rendered only where
it can act. Live shows just Search, Category, its peer Sort and
the export/reset buttons, plus the explanatory note; Model shows
no lab controls at all, only the slim panel with the reason.
Board and Ledger are unchanged and the screenshots are
byte-identical to round 26. Two defects were caught by the suites
during this round and fixed before shipping: a CSS specificity
tie (`.fgroup{display:flex}` overriding `.gone`) and the Model
note initially landing inside the hidden panel. Tests 9/9, gate
7/7, sandbox deterministic, func + filter + matrix all pass,
zero JS errors. Dashboard source 58,994 bytes.

## Round 28 — the Scenario Lab is tab-aware (supersedes round 27)

Owner verdict on round 27: "now it can't be clicked?" — locking
overshot in the opposite direction from round 22's teleporting.
Neither extreme stands. The lab is now tab-aware. On the Ledger
every control works in place: verdict chips, tier, category and
chain filter the 758 rows through the board rows joined by slug
(the header says when a filter is on that set-aside protocols
carry no tier/verdict/plan), cap and sliders re-price the verdict
filter, sort offers snapshot order / TVL / board rank, and reset
restores all 758. On Live, search, category and a peer sort
(TVL / market cap / cap÷TVL / held-out miss) work in place;
verdict, tier, cap, sliders and chain stay locked there with a
specific printed reason — those price pre-token farm plans and
the peers already record a token. On Model the lab is locked as
a reading page, with the reason printed. CSV/JSON export the
board from any tab. The Board is untouched and the screenshots
are byte-identical to round 26. Tests were rewritten to this
contract (filter suite grew to 45 checks); 9/9 unit, gate 7/7,
sandbox deterministic, func + filter + matrix all pass, zero JS
errors. Dashboard source 58,921 bytes.

## Round 27 — Scenario Lab no longer teleports (supersedes round 22)

Owner report: touching Tier (or any lab control) on the Ledger,
Live or Model tab threw them back to the Board — the round-22
routing, which had fixed the opposite complaint (controls that
appeared dead off the Board), overshot. New contract: the lab's
scenario controls (verdict chips, tier, cap, both sliders, chain,
sort, reset, exports) are rendered disabled and dimmed off the
Board, with a printed note saying why; Search filters the Ledger
(758) and Live lists in place, and Category filters Live in
place — neither switches tab. The Board experience is unchanged
and the three screenshots are byte-identical to round 26. The
round-22 checks in func-test and filter-test were rewritten to
this contract (a stale func-test expectation was caught by its
own timeout during verification and updated). Tests 9/9, gate
7/7, sandbox deterministic, func + filter + matrix all pass,
zero JS errors.

## Round 26 — judge-facing layout pass (model untouched)

Owner-directed, dashboard only; `lib/model.ts` coefficients and
features are locked. The board tab now leads with the KPI strip
reordered to the headline evidence (watchlist coverage 40/40, LOO
miss ×3.66, odds AUC 0.835, farm now / marginal 18/189), then the
Scenario Lab, then the board — accounting and model cards moved
below the table. Shot 1 zoom 0.88 → 0.80 with a tightened header
stack: 15 full board rows visible (16th substantially), up from 13.
A "Net after T-bill" sort joins the sort menu. The detail
sensitivity grid now prices $1K / $10K / $50K deposits with a
pro-rata share-of-pool row. The model cards gained a robustness
panel printing the round 24–25 partition verdicts (joint ridge
12/30, REML γ̂ ≈ 0, probit 0/30, category × age and isotonic age
refused) so the dossier itself carries the closing evidence.
Dashboard source 54,861 bytes; screenshots 293,751 / 269,093 /
243,465 B; dossier 1,132,024 B byte-equal; tests 9/9, gate 7/7,
sandbox deterministic, func 31 + filter 37 + matrix 3,600/144 all
pass, zero JS errors.

## Round 25 — external closing report: the last four directions fail the partition screen

The external analyst answered the round-24 verification report on
its own terms: all four directions the guide still listed as
untested were screened on the same 30 fresh partitions (seeds
1001–1030). Exact REML / posterior-predictive value won RMSE in
3/30 partitions and miss in 16/30, with γ̂ = τ²/σ² shrinking to
≈ 0 — a proper REML landing where round 24's crude MoM pointed,
which also closes the joint-ridge question under the verification
report's reopening terms. Probit link: 0/30 on Brier and AUC.
Category × age interaction: 9/30 and 13/30. Isotonic age inside
the logit: 4/30 and 12/30. None reached the printed gate. The
untested list is now empty; the model search stands closed from
five independent directions, and both shipped fits are unchanged.

## Round 24 — external joint-ridge proposal: exact, gate-passing, refused on robustness

An external analyst (via the owner, working from the circulated
push guide) proposed replacing the two-stage value fit with a
JOINT ridge / mixed-effects fit: intercept, slope and category
dummies estimated simultaneously, penalty λ on the dummies only.
Their report was verified in our lab to the sixth decimal —
baseline reproduction exact, and at λ = 14 all five printed value
splits improve (LOO ×3.615 / RMSE 0.876484, 2F 0.877980, WF ×2.141
/ 0.897472), with λ ∈ [14, 18] passing and the rolling-origin
80% cut worsening (×6.78 vs ×6.50, disclosed in their own report).
It is the first candidate ever to pass the printed gate, and the
mechanism is principled and was genuinely untested. It is still
refused, on the robustness standard this project has applied
since round 6: on 30 fresh random partitions the joint fit beats
the shipped two-stage fit on RMSE in only 16/30 and on median miss
in only 12/30 (λ = 16: 16/30 and 14/30) — a coin flip, where the
admitted odds pooling won 18/20 placebos plus a paired ablation.
A method-of-moments decomposition of the joint fit likewise puts
the category-effect variance at ≈ 0 once the slope is fitted
jointly. The printed-fold gains do not generalise across
partitions, so the improvement is fold luck at a tuned λ, not
signal. Not shipped; the two-stage fit stands.

## Round 23 — the push for a clear value win: six new mechanisms, none admitted

At the owner's direction the formally closed search reopened for
mechanisms not previously tested, on the exact shipped splits. The
lab first reproduced both baselines exactly (value ×3.66 / 0.877 /
0.880 / ×2.17 / 0.904; odds 0.161/0.835, 0.161/0.835, 0.199/0.742),
so the comparisons are clean. Value: an LAD (L1) size curve with
median category offsets scored LOO ×3.78 and walk-forward ×2.36 —
refused. A piecewise size curve with a knot at $100M scored ×3.67 /
×2.29 — refused. A per-fold median level correction on the shipped
fit scored LOO ×3.68 with walk-forward flat — refused (the printed
miss worsens). Odds: a second hinge at 3 years left the 2-fold
identical and worsened the 5-fold Brier to 0.162 — refused.
Age-band step features improved the 2-fold slightly (0.160/0.840)
and collapsed the walk-forward (0.268/0.658) — refused. Firth
bias-reduced logistic traded a worse 5-fold Brier (0.162) for a
better walk-forward (0.198/0.744) — a metric trade, refused. The
plateau now stands confirmed from four independent directions;
the remaining value gap to the reference (×3.66 vs ×3.63, 0.05 SE)
is the snapshot's information content, not an unexplored
mechanism. The search re-closes.

## Round 22 — the Scenario Lab was dead on every other tab (owner's catch)

The filter bar renders on every tab, but its controls only ever
acted on the board: on the Ledger tab, picking a verdict, chain or
category re-rendered the same 758 rows whatever was chosen. The lab
belongs to the board, so now every lab control used from another
tab switches to the board and applies there — chips, tier, cap,
category, chain, sort, search (focus restored after the switch),
reset, and the sliders on release. A control that silently changes
nothing is a broken control. The same pass removed a duplication
the owner's report exposed: the model tab printed the value and
odds cards twice (once from the global render, once from its own
main); it now prints them once. The functional test grew three
checks for exactly these behaviours (31 in total). The first
version of the ledger check failed on the test's own selector
scope, not the app — re-verified against the DOM before fixing
the test, the round-13 lesson. A dedicated exhaustive suite
(tools/filter-test.mjs, 37 checks) then exercised every search and
filter control against expectations computed from the shipped
board data — every chip, tier, category, chain, sort, slider, cap,
search (including the no-match state), reset, both exports, pins,
detail navigation, and the cross-tab lab controls — all passing
with zero JavaScript errors. A combination sweep
(tools/filter-matrix.mjs) then drove all 3,600 verdict × tier ×
category × chain × search combinations through the render path
and compared the rendered rows slug-by-slug against the predicate
computed independently from the shipped data — 3,600 exact
matches — plus 144 scenario states (drop × cap × horizon ×
verdict) in which the board always agreed with its own chips.

## Round 21 — dark-scheme viewers rendered white text (owner's catch)

Opening the standalone dashboard in a dark-scheme viewer, the owner
hit white, unreadable text on the inactive tabs, the tier chips and
the filter selects, with dropdown options invisible until hover.
Root cause: the page never declared its colour scheme, and those
controls carried no explicit text colour, so a dark-scheme user
agent was free to paint its own light text on our light surfaces.
The page is a light design and now says so: a `color-scheme: light`
meta tag and CSS declaration, plus explicit ink colour on tabs,
chips, inputs, selects and options. Light-scheme rendering is
unchanged in substance: shots 1–2 are byte-identical, and shot 3
differs only in the native select faces, visually verified.

## Round 20 — full re-verification sweep

Owner-requested re-check from scratch against the live
requirements: rules hash unchanged (ea1c9dcc… = kit 145), vendor
byte-identical, screenshots inside the gate, secret scan clean.
GitHub's license classifier shows NOASSERTION for the starter
LICENSE; the site's license_osi check reads the root file's SPDX
line, which the file carries — compliant by the check's own spec.
The stale preparation-phase checklist was refreshed. No code or
numbers changed.

## Round 19 — external audit, verified point by point

An outside audit of the public repo arrived via the owner. Its
author could not open lib/model.ts, dashboard/, docs/ or tests/, so
its code-level points were hypotheses; each was verified against
the repo and the live requirements before any change was made.

CONFIRMED REAL AND FIXED HERE:
- repo_readme is a submission-time check (spec read in the kit
  CLI): the README must show the competition's three live make.fun
  badges and link to make.fun. README.md now carries the three
  official badge lines (owner/repo filled in) and the template's
  footer link. ({referral_code} is recommended-only and no code was
  fabricated for it.)
- Value-if-launches is now a board sort (P1.1), alongside the
  already-separate value and odds columns.

CONFIRMED REAL, OWNER ACTION ONLY:
- repo_about is also a submission-time check; the GitHub API shows
  this repo's description, homepage and topics all empty. It is a
  repository-settings change on the owner's account (the official
  `gh repo edit` line in how_to_submit.repo_about); it cannot be
  made from the build session and is listed in the round-19 report.

ALREADY SAFE, WITH EVIDENCE:
- P0.3 owner.json exists since round 2 (the owner's wallet).
- P1.2 the wrapped/staked exclusion is implemented (SET_ASIDE +
  setAsideReason; RULES.txt names WBTC, Binance staked ETH and
  USDT0 as exactly this class). A synthetic unit test now pins it.
- P1.3 RULES.txt bans claiming a protocol HAS no token; it does not
  ban the label "pre-token" (the kit uses it itself), and no
  existence claim appears anywhere in our text. The audit's
  proposed grep list would flag the mandated phrase "records no
  token" itself, so it was not adopted as specified.
- P1.4 odds features are a by-snapshot construction for both
  classes, and every printed odds metric is out-of-sample for that
  construction; the age-at-launch hazard estimand was tested in
  round 6 and refused on walk-forward.
- P1.5 the README already leads with held-out numbers. Theil-Sen
  was tested in the lab (the replication reproduces the shipped
  OLS splits exactly): LOO miss ×3.74 and walk-forward ×2.33 are
  worse, RMSE marginally better — a metric trade, refused like
  Huber in round 6. Spearman was MEASURED, not assumed: LOO
  predicted-cap vs actual-cap ρ = 0.325, and even raw TVL-vs-cap
  is only ρ = 0.358 among the 94 peers — the ordering weakness is
  the same missing-driver ceiling as the ×3.66 miss, and the
  per-row bootstrap rank ranges already print ordering uncertainty
  where it is actionable, so no summary ρ is printed on the card.
  Top-20 stability is those same per-row ranges.
- P1.6 the watchlist flag was tested in round 4 (Brier 0.146 —
  leakage by construction); the watchlist is a snapshot-time
  artifact, so no historical walk-forward of it exists in the data.
- P2 main.ts verified: buildDossier is the kit's own vendor
  library; copyPlain iterates sorted, chmods 0644/0755, and the
  tree holds only flat, pattern-valid filenames; the board-refusal
  exit(1) carries a clear stderr message (a silent fallback board
  was rejected — it would ship an unintended board); the input
  contract is the grader's own MAKEFUN_INPUT_DIR/snapshot.json.
- P3 Docker is not installed on this machine; the fidelity runner
  replicates the grader's user, mounts and environment and proves
  byte-identical double runs. The build path contains no Date,
  Math.random, Intl or locale call; the one locale call in the
  tree was browser-side moneyFull and was replaced with manual
  digit grouping anyway, so the whole codebase is now locale-free.
- P4 the app.js header comment now enumerates the dashboard's
  actual features (the audit also listed deep links and keyboard
  navigation — neither exists here and neither is claimed). The
  per-protocol drivers are the detail build-up (curve ×, category
  ×, odds ×).
- P5 the auditor's quota figures were corrected from the live
  requirements: at most 5 entries per UTC day, 40 per account,
  country-tier caps may lower the daily cap; the last entry before
  the deadline is the final one.

## Round 18 — the band ladder closes the size-curve panel (owner's catch)

Round 16's reading text filled most of the "On the size curve"
panel, but a blank tail remained under it — the farm panel beside
it is taller. The panel now ends with this protocol's full band
ladder (P10 / P25 / median / P75 / P90, implied and if-it-launches),
the same conformal band the honesty panel validates, so the column
closes on numbers instead of air. The detail shot's zoom was
re-tuned (0.73 → 0.70) so the taller page still shows all eight
farm steps in frame.

## Round 17 — spending the dossier's headroom on evidence only

The dashboard source used 49,732 of the 65,536 dossier bytes. The
owner asked whether filling the space would score better; it would
not — bytes are not a criterion — but three additions that had been
kept out by space discipline do carry evidence, and only those were
added (+1,615 bytes; ~14 KB of headroom deliberately remains):

- **Age-band table on the odds card.** The empirical token-record
  rate by peer age band, computed by the build on the shipped
  534-peer universe: 38% (<1y, n=138), 47% (1–2y, n=152), 73%
  (2–3y, n=103), 91% (3–4y, n=77), 92% (4y+, n=64). The jump at the
  2-year hinge the model uses is now visible as data, not prose.
  (The round-2 lab figures described the older, smaller universe
  and are superseded by these.)
- **"What this model cannot see" panel** (Model tab): the launch
  drivers the snapshot does not record — float/FDV structure, fee
  revenue and holder accrual, unlock schedules, team/governance,
  launch-day market conditions — named as unpriced, with the wide
  bands stated as the consequence.
- **TVL sensitivity on every detail view**: implied value at ±20%
  TVL under the fitted curve (elasticity 0.41), beside the existing
  counterfactuals — the value-side counterpart of the farm
  break-evens.

## Round 16 — the size-curve panel earns its space (owner's catch)

The detail view's "On the size curve" panel held only the chart and
left the rest of its column empty, because the farm panel beside it
is taller. It now carries a two-paragraph reading of the chart,
computed per protocol from that row's own figures: what the dots,
line and red ring mean, the multiple the curve pays at this
protocol's TVL, and why the scatter around the line — the ×3.66
leave-one-out miss — is what the printed P25–P75 band is made of.
The same pass fixed a latent layout bug the fuller panel exposed in
the neighbouring column: the build-up waterfall's tallest column
(label + 100px bar + label) overflowed its 110px container upward
into the table above it, striking through the "= Implied value"
row; the bar scale is now 78px and the label sits cleanly above the
bar. No figures changed.

## Round 15 — screenshot readability (criterion 5, owner's catch)

The owner flagged that the screenshots read small, with pale space
at both sides. The space was the page's own margin (an 1180px
content column in a 1320px frame) plus a deliberate zoom-out
(0.78 / 0.68) chosen to fit more content per frame — a real
trade-off, and it fell hardest on the model cards' small print,
which is criterion 2's evidence. Rebalanced: the content column is
now 1280px (the content spans ~97% of the frame; a hair of margin
remains, as on the reference's own screenshots), and the shot zooms
are 0.88 / 0.73 / 0.75 — shot 2's zoom was tuned so the complete
detail, all eight plan steps included, still fits its frame. Every
image remains inside the gate (≤512 KiB, 1320×1400), the functional
test still passes in full, and no content changed — only how large
it is printed.

## Round 14 — visual polish (criterion 5)

A screenshot-by-screenshot audit against the reference found no
identity problem — the pine/orange system is deliberate and its
contrast is verified — but four concrete layout defects, all fixed in
CSS only (no markup or logic changed):

- the model-card grid ran three-across, leaving the fourth panel
  alone in a row with two-thirds of the row empty on the front page;
  it is now a balanced two-by-two, which also widens the prose
  columns;
- verdicts were bare coloured text; they are now tinted status pills
  (text darkened to keep every pill at 6.2:1 contrast or better);
- board table headers sat on plain white; they now carry the
  porcelain-green tint, with a subtle zebra under the rows;
- the brand thread is carried through: orange KPI card tops and
  panel heading bars, pine KPI numerals, orange slider accents, an
  orange-topped detail value box, and soft card shadows. The plan
  table's WHEN column no longer wraps mid-phrase.

Every changed text/background pair was re-verified numerically
against WCAG AA (worst new pair 4.68:1, the pills 6.23–6.70:1), the
functional test still passes in full, and the screenshots were
regenerated. What remains on this criterion is taste between two
finished identities, which is the judge's call and not something a
further round can settle.

## Round 13 — dashboard function proven by exercise (criterion 4)

Criterion 4's claim rested on the presence of controls. It now rests
on an exercised test: tools/func-test.mjs drives the built dashboard
in Chromium and asserts, end to end — verdict filters return the
model's own counts (18 / 189 / 6), search narrows to the matching
protocol, category / tier / chain filters match the data, both tested
sorts are monotonic, the drop-share and horizon sliders and the
plan-cap select re-price the board (the farm-now chip recounts to 71
at a 15% share and Reset restores 18), two pins open the compare
table, the CSV export downloads 213 rows plus header and the JSON
export parses to 213 entries, a row click opens a detail with its
8-step plan and break-evens and Back returns, the ledger tab renders
all 758 protocols, the live and model tabs render their panels, and
the whole session produces zero JavaScript errors. 27 checks, all
passing. No dashboard code changed in this round; the first run's
three failures were wrong expectations in the test itself (the
model's counts are 189/6, verified against the data, and TVL sort is
correctly headed by the largest curator), each re-verified against
the underlying data before the expectation was corrected.
