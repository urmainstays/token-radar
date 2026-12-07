# Structured comparison vs the rank-1 reference (pre-packaging)

Method, stated honestly: this is a self-assessment run in the judge's
procedure — the judge's 5 criteria in order, each dossier considered in
both positions (ours as A and as B) — not a true blind test, because the
author knows which dossier is which. Numbers are the measured ones from
each build's own dashboard.

| # | Criterion | Reference (radar-3) | Ours (lens-2) | Verdict |
|---|---|---|---|---|
| 1 | Working radar / coverage | 198 rows, watchlist 40/40, ledger 758/758 | 213 rows, watchlist 40/40, ledger 758/758, token-no-cap counted separately | **Win** — 15 more rows than the reference: a coverage audit found the old name-based rule hid 13 rankable protocols (a $350M DEX among them); the board now ranks 213 of 214 rankable pre-token protocols, the one exception a named family duplicate |
| 2 | Value model | LOO miss ×3.63, walk-forward ×2.20, odds Brier 0.163 / AUC 0.842, 5-6 terms tested | LOO miss ×3.66, walk-forward ×2.17, odds Brier 0.161 / AUC 0.835 after rounds 2-6 (peer universe widened to every protocol that could rank or already records a token — 534 peers, 327 record one; age hinge, category offset pooled hierarchically through economic groups, versioned-entry flag — each admitted only after improving 2-fold, 5-fold and walk-forward, and re-validated by paired ablation on 30 fresh partitions), 4 value terms + odds terms tested, placebo + leakage audit printed | **Lean win** — value model is a tie (their LOO better by 0.03, our walk-forward better by 0.03), but our token-odds fit now prints the better calibration on every split we run (Brier 0.161 vs their folds 0.163/0.168; walk-forward 0.199/0.742 vs their printed 0.281/0.677), with AUC level (0.835 vs their 0.842/0.798) — value is a tie, odds lean our way. Fold stability also leans our way: our 2-fold and 5-fold estimates are identical (range 0.000 on both Brier and AUC) against their fold ranges of 0.005 (Brier) and 0.044 (AUC) — a point an external review raised independently in round 8, which also closed the model search (five estimation-axis proposals tested, none admitted; docs/model-audit.md) |
| 3 | Farm plans | 8 steps, costed, sensitivity, break-evens, closest-marginals roster; 15 FARM NOW of 198 | 8 steps, costed, sensitivity, break-even trio (drop share, token odds, launch value), exit trigger, P25 risk line, category-keyed plan language, closest-marginals roster, aggregate farm panel with drop-share sensitivity of the count (5 / 18 / 71 at 3.75% / 7.5% / 15%); 18 FARM NOW of 213 under a precision hurdle (median case plus a half-drop-share stress) | **Win** — after rounds 10–12 the farm dossier is a superset of the reference's on every dimension visible in their screenshots: machinery at parity, their two distinctive elements (three break-evens, closest marginals) matched in our own implementation, and ours alone prints the half-share stress behind every verdict, the live selectivity funnel, the count's sensitivity to its least-known input, per-category deposit actions and risk triggers, and the board-wide scenario machinery; their plan funding step still carries the flat $3 gas buffer our round-10 audit removed |
| 4 | Dashboard as a page | Sortable/filterable, detail per protocol | Same, plus Scenario Lab live re-rank with flip counter, compare pins (2-3), bootstrap confidence badge + risk flags per row | **Win** — strictly more working machinery, all visible in the screenshots, and every control is now proven working by an exercised browser test (tools/func-test.mjs, 27 checks, zero JavaScript errors) rather than merely present in the source |
| 5 | Looks made | Warm paper + navy + gold, serif, dense | A deliberately distinct identity — deep pine + signal orange, porcelain, uppercase sans — with a verified WCAG AA palette; round 14 closed the layout defects the audit found (an unbalanced model-card grid, flat verdict text, unstyled table headers) | **Competitive** — no visual defect left on either side that we can name; what remains is the judge's taste between two finished identities, which no further polish round can settle in advance |

## Bottom line

On the judge's own ordering, criterion 2 is where this entry can lose:
the reference's odds model (Brier 0.163/0.168 by fold) now trails ours (0.161, walk-forward 0.199 vs their 0.281) on
the same snapshot. We win criteria 1 and 4, tie 3 and 5. That is a
competitive entry, not a proven superior one — superiority is decided
only by the official pairwise judge on the final dossier, and no honest
claim beyond this table is available before that.

Known open items before any packaging decision (owner's call):
1. Owner/repo for GitHub + wallet address — still not provided, never guessed.
2. Transcript bundle: `bundle --dry-run --json` (run 2026-12-07) collects
   2 Muse sessions for this repo, the app system prompt, and AGENTS.md,
   at CLI `0.1.0+kit.143`, repo commit recorded, working tree clean.
   It warns that 0 usage rows are attached to the Muse sessions and that
   an entry can be rejected on that where transcripts are required.
   Attaching usage rows is a packaging-phase step that was NOT executed
   here: the procedure for it comes from the kit CLI's own help text,
   which did not pass this session's safety check, so it is left for the
   owner to approve explicitly before anyone follows it.
3. Kit level: dry-run reports kit.143 as in the preparation phase; no
   level warning was printed by the dry-run itself.
