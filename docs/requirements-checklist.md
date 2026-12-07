# Requirements Checklist — token-radar-01 (v2)

Verified: 2026-12-07 (WIB), re-verified end-to-end in round 20 against the
live requirements. Sources are live/official, re-fetched in this session.
Hard rules (owner): NEVER SUBMIT. Push authorized via the repo's deploy
key only. No connected accounts, no API key / login.
Build, test, audit, package, stop, report.

## Sources used as evidence

| Source | What was checked | Result |
|---|---|---|
| https://make.fun/bounty/token-radar-01 | prize, deadline, prerequisites, deliverables summary | $1,325 total; 1st $1,000, 2nd-5th $50, 6th-10th $25; ends 2026-12-14 10:00 UTC; escrow funded 2026-11-14 |
| https://make.fun/api/competitions/token-radar-01/requirements | authoritative checks, deadlines, quota, escrow hashes | `entries_close: 2026-12-14T10:00:00.000Z`; `handed_over_places: none`; quota max 5/day (informed only, never executed); finalist_review places 1-5, 60 min; escrow.hashes.rules_sha256 = ea1c9dccab78e6846655e81b921a79465c7267677ea2e0908624ddbc8a012d43 |
| https://make.fun/skill.md | agent guide version | version **1.5.357** — same as previous session's fetch (2026-12-07 02:24 UTC crawl) |
| Kit local `~/workspace/token-radar-kit/token-radar-01-kit/kit.json` + RULES.txt | kit integrity, gate, judge, sandbox, transcript gate | see Kit verification below |
| Reference screenshots `~/workspace/user/media_library/image/preview{,2,3}.webp` | visual baseline | read in this session: board / Steakhouse Financial detail / filtered Farm-now, model "radar-3", 198 rows — their numbers, NOT ours |

## Kit verification

- kit.json: format `agent-fun/kit/v1`, competition `token-radar-01`, phase `dev`,
  bundle_sha256 `ea1c9dccab78e6846655e81b921a79465c7267677ea2e0908624ddbc8a012d43`.
- **All 20 files in kit.json verified OK** (sha256 + size match, computed in this session):
  RULES.txt, cli/makefun.mjs, cli/site.json, competition.yaml, harness/* (4),
  input/README.md, input/snapshot.json (42a71213…), starter/* (9 incl.
  vendor/makefun-board.ts 9ca51b6e…).
- **Is it the latest?** bundle_sha256 in local kit.json **equals** live requirements
  `escrow.hashes.rules_sha256` (ea1c9dcc…). Per RULES.txt, bundle_sha256 covers
  competition.yaml / the competition bundle; cli/ and harness/ can be rebuilt under
  the same bundle_sha256. Conclusion: competition content is current; no newer
  competition bundle is evidenced.
- Kit level: the dev kit was re-downloaded officially
  (`GET /c/token-radar-01/kit`) — **level 145** is in force and is what
  bundle/check run with. Against 143 only `cli/makefun.mjs` and
  `kit.json` differ; every competition file is byte-identical, and the
  bundle hash still equals the live escrow rules hash (re-verified in
  round 20 from a fresh requirements fetch). Re-check the level once
  more on submit day.
- Snapshot facts: as_of 2026-11-14, source DefiLlama https://api.llama.fi/protocols
  fetched 2026-11-14T01:18:33.201Z, floor_usd $50,000,000, protocols 758, watchlist 40.

## Prerequisites

| Item | Evidence | Test |
|---|---|---|
| Node.js >= 22.18 | Bounty page + requirements prerequisite. Local: `node --version` = **v24.22.1** (newer major counts). Sandbox grader pins node22 image — code must not use Node 24-only APIs. | `node --version`; sandbox-fidelity run without Docker (exact Node 22 behaviour where feasible, as in v1 docs) |
| Browser for screenshots | Playwright chromium present: `~/.cache/ms-playwright/chromium-1254` + headless shell, playwright 1.65.2 | open dashboard from disk, capture 3 screenshots |
| Repo created after 2026-11-14T10:00:00Z | requirements check `repo_created_after_open` | `urmainstays/token-radar`, created 2026-12-07T03:00:08Z (GitHub API); owner's wallet in `.makefun/owner.json` |
| OSI license | `license_osi` decides from the root licence file carrying an OSI-approved SPDX-License-Identifier | LICENSE is byte-identical to the kit starter's and opens with `SPDX-License-Identifier: MIT`. (GitHub's own classifier shows NOASSERTION for this file; the site's check reads the SPDX line, not GitHub's badge.) |

## Deliverables (from RULES.txt + requirements, live wins on conflict)

- [x] `main.ts` at repo root, Node 22, reads `/input/snapshot.json` (via MAKEFUN_* env / own location, never relative cwd), writes `/output/board.json`, dashboard data, copies `dashboard/` + `screenshots/` to `/output`, writes `/output/dossier.json` via `buildDossier` from `vendor/makefun-board.ts`.
- [x] `vendor/makefun-board.ts` byte-identical to kit starter (sha256 9ca51b6e…).
- [x] `dashboard/` static, renders with **no network**: no http:// / https:// in any HTML attribute, CSS, or JS import.
- [x] `board.json`: object with `rows`, 100-4,000 rows, <= 8 MiB. (213 rows.)
- [x] `screenshots/`: 3-4 PNG/JPEG. (3 JPEG, 1320×1400, each ≤ 512 KiB.)
- [x] `dossier.json` via buildDossier.
- [x] Transcript bundle (kit CLI `bundle`) — regenerated at every commit; the final one is made at submit time, see Transcript gate.
- [x] Submission-time branding checks (round 19): `repo_readme` — the three
  live make.fun badges are in README.md at HEAD; `repo_about` — the owner
  set description/homepage/topics on GitHub, API-verified exact.

## Gate — 7 sealed scorer checks (RULES.txt, verbatim thresholds)

| # | Check | Threshold | How we test |
|---|---|---|---|
| 1 | dashboard_files | index.html + >=1 .css + >=1 .js; <=400 files, <=4 MiB; no network address in HTML/CSS/JS | local gate simulator replicating scorer + grep for `https?://` in dashboard source |
| 2 | board_file | rows 100-4,000; slug in snapshot; name non-empty; rank positive int; implied_value_usd positive int <= 1e14; farm_steps array; <=8 MiB; not all values equal | simulator + unit tests |
| 3 | sorted_by_value | ranks exactly 1..N once each; implied_value_usd non-increasing with rank | simulator + unit test |
| 4 | coverage | watchlist coverage = 1.0 (all 40 slugs) | simulator vs snapshot watchlist |
| 5 | farm_steps | every row: 3-12 strings, each 20-600 chars trimmed | simulator + unit test |
| 6 | screenshots | 3-4 images, each <=512 KiB, whole PNG/JPEG, long side <=1440, short side >=800; target 300-350 KB each (3 at cap would blow dossier) | image dimension/size check script |
| 7 | dossier_matches | dossier.json byte-equal to `buildDossier('/output', {text_max_bytes: 65536})`, <=1.5 MiB | run buildDossier from vendor file and byte-compare |

Dashboard source budget: dossier text cap 65,536 bytes — keep total dashboard
source **< 63,000 bytes**, not minified (judge reads source; v1 was 62,940).

## Sandbox grader (requirements `run_completes` / `run_deterministic`)

- `node /bot/main.ts`, node22 pinned image, no network, user 65534:65534,
  repo read-only at /bot (files 0444 / dirs 0555), /input read-only,
  /output empty writable (files left 0644, dirs 0755, names `[A-Za-z0-9._-]` starting alnum/_),
  /tmp 256m tmpfs, cwd `/`, TZ=UTC, 120 s / 1 CPU / 1024 MB / 64 pids, exit 0.
- Two runs must be byte-identical (deterministic): no wall-clock, no unseeded
  randomness, no unordered iteration affecting output.
- Test: sandbox-fidelity harness without Docker (as v1): read-only copy, nobody
  user, env vars set, two runs diffed byte-for-byte.

## Judge (RULES.txt, sealed instructions quoted in kit)

AI pairwise, no tie, margin 1-5, two calls per game with order swapped.
Judge sees **only the dossier**: 3 screenshots + dashboard source text.
Criteria, in order — first differing criterion decides unless a later one differs by much more:
1. Working radar / coverage — board covers whole watchlist, ranks pre-token by stated implied value, screenshots and code agree.
2. Value model — from snapshot's own figures (TVL, 7d growth, no-token age), not hardcoded names; token vs pre-token separated.
3. Farm plans — concrete steps with cost + time, not slogans.
4. Dashboard as a page — sortable/filterable, readable at a glance, detail per protocol.
5. Looks made — chosen palette, consistent spacing, readable type.

Other judge facts: byte-identical dossier to a house dashboard = plays as that
dashboard, never enters playoff. Distinct-entrant / near-duplicate scan in final.
Finalist review: places 1-5 held, 60 min. Dev screening line at place 40 for final.

## Transcript gate (requirements, applies to this competition)

- Bundle **all** sessions that built the entry (top-level + every subagent), whole, unchanged, via kit CLI bundle from inside the unpacked kit.
- System prompt: Muse app's own copy at `~/workspace/system/system_prompt.md` (bundle takes it beside a Muse session; a substitute file fails).
- Instruction files collected (AGENTS.md etc.); run record must match sessions:
  harness muse-app, provider meta, model muse-spark-1.3, `--mcp none` —
  **verify from `bundle --dry-run --json`, do not assume.**
- Checks incl.: transcripts_present, thinking_wellformed, thinking_reproduces
  (code must be accounted for by sessions; files must be written in-session,
  revised >=2 writes for at least one counted file), thinking_own_work
  (no copied/downloaded deliverable lines over thresholds), transcripts_run_record.
- handed_over_places = none: a handed-over session takes no paid place — must use recorded Muse sessions.
- Test: `bundle --dry-run --json`, then `check --kit . --repo <repo> --transcripts <bundle>` in packaging phase. NEVER submit.

## Still open / blockers

1. Nothing blocks the build. Submit-time only (owner's actions): set the
   final commit, regenerate the transcript bundle at that commit with the
   newest kit, re-check the kit level that day, run the official check
   once more, then submit before 2026-12-14 10:00 UTC. The last entry
   before the deadline is the final one.
2. Docker not installed on this machine (known from v1) — sandbox fidelity proven without it.
