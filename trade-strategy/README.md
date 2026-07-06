# Trade Strategy Backtest

Backtest engine for the rules-based model portfolio specced in [CLAUDE.md](CLAUDE.md).
Python, self-contained under this directory.

## Pipeline

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

.venv/bin/python export_events.py    # DynamoDB trump-pump-events -> data/events_raw.csv (needs AWS creds)
.venv/bin/python build_signals.py    # replay -> data/signal_moments.csv (the L1-L4 archive)
.venv/bin/python fetch_prices.py     # yfinance daily OHLC -> data/prices/*.csv (cached; --refresh to redo)
.venv/bin/python backtest.py         # -> outputs/summary.csv + outputs/trades.csv
```

`data/` is committed so the backtest reproduces without AWS access; re-run the
first three steps to refresh it.

- `signals.py` — Python port of the signal-emitter level algorithm
  (outcome-ledger branch), verified: reconstructs the same 362 alertable
  moments as the TS backfill's dry run.
- `universe.py` — top-20 held names by knowable net position (tiered 8/5/3 on
  disclosure brackets) + endorsement-only names at base 3.
- `backtest.py` — daily sim: boost decay, normalization + 15% cap, 20%
  tolerance bands, next-day-open fills with spread haircuts, wash-sale
  deferral, 20% short-term tax, QQQ buy-and-hold benchmark taxed long-term at
  exit. Config in the `Config` dataclass.

## Data reality vs the spec

The spec's train-on-2025 / validate-on-2026 split (§13) is not possible yet:
trade disclosures only became publicly knowable from **2026-05-08** (first
278-T file_date). The usable window is 2026-05-08 onward — about two months —
so any result is directional at best and the §9 parameter sweep would be
overfitting noise. Re-run as history accumulates.

All 13 pre-May-2026 Trump 278-Ts on OGE (Aug 2025 – Apr 2026) were
bulk-processed on 2026-07-04 and contain **zero stock trades ≥ $100K** —
they're munis/corporate bonds/T-bills. The 2026-05-08 boundary is a fact about
the disclosures, not a pipeline gap. The June 2025 **annual** 278 does list a
small stock book; it seeds the universe from 2025-06-14 via
`data/annual_holdings.csv` (universe/net-position math only, never signal
moments).

Data notes:

- The KURA/KRUS mis-ticker found in v1 was fixed upstream in DynamoDB on
  2026-07-04; current `events_raw.csv` reflects the fix.
- Universe exclusions (spec §1): ETFs/funds, DJT, OBDC.
- Many net positions tie at the same bracket midpoint (e.g. exactly $3.0M), so
  the top-20 cutoff among ties falls back to alphabetical order.
- `data/manual_events.csv`: five hand-curated, source-verified 2025 Trump
  policy/endorsement events (BA Qatar order 5/14, MU $200B investment 6/12,
  BX Pittsburgh summit 7/15, NVDA H20 licenses 8/11, INTC gov stake 8/22) that
  the news-scanner would have caught had it been running. Backtest-local, not
  in the prod events table.
- Boost layer (spec §3) fires on every qualifying event (`boost_events.csv`:
  news events + purchase disclosures on a ticker with signal level >= 1), not
  just alertable new/upgrade moments — repeat events reset/stack the decay
  clock. `signal_moments.csv` remains the outcome-ledger replica.
- **Level algo v2 (deployed 2026-07-05): event-time convergence.** Events that
  aged out of the 60-day knowable window are revived for level computation if
  they HAPPENED within 60 days of a still-active event's happened date —
  convergence is about his actions relating to each other, not to his filing
  dates (a Feb buy + Feb endorsement disclosed in May is convergence on
  disclosure day). Decay stays on the knowable clock. Implemented identically
  in `signals.py` and the prod signal-emitter (parity: 363 reconstructed
  moments both sides). Effect on archive: NVDA's 5/8 debut L1→L2, PLTR
  upgrades to L3 on 6/25; live signals PLTR/AAPL→L3, NVDA/INTC→L2 (refreshed
  silently). Chosen config under v2: 2026 +3.28% (was +2.88%), ext +55.41%
  (was +54.50%).
- **Endorsement-entry fix (spec §1 amendment, July 2026):** endorsement-only
  entry now means "endorsed and not in the held top-20" instead of "not known
  to hold" — the old rule ejected PLTR from the universe on the very filing
  that upgraded it to L3 (small buys flipped its net positive). With the fix
  the chosen config improves again: **2026 +3.83%, ext +58.09%** — every
  L2+ signal on an endorsed name is now expressible in the portfolio.

## Results — §9 matrix (48 configs/window: 24 perms × flat vs level-scaled B)

24 permutations = 18-point factorial (B ∈ {0.5, 1.0, 1.5} × decay ∈ {60, 90,
120} × tiered/equal bases) + cap probes (10%/none) and band probes (15%/25%)
at the center point. Each run flat and level-scaled (B_eff = 0.5/1.0/1.5/2.0
for L1–L4, stack cap 2.0). Full grid in `outputs/summary.csv`.

**2026 window (honest, QQQ +1.55%) main effects:**

| lever | effect |
|---|---|
| **level-scaled vs flat** | **+0.91pp mean, wins 24/24 perms** (min +0.31, max +1.89) |
| **tiered vs equal bases** | **+1.05pp mean** |
| B (0.5/1.0/1.5) | humps at 1.0, ±0.3pp — noise |
| decay (60/90/120) | within 0.13pp — nothing |
| cap (10%/15%/none) | identical to 2 decimals — cap never binds at ~25 names |
| band (15/20/25%) | 25% slightly best, n too small to mean anything |

Best 2026 config: B1.0-D60-tier-lvl at **+3.19%**; 26/48 configs beat QQQ
(level arm 17/24, flat arm 9/24). On the extended window level-scaling is a
wash (16/24, mean +0.25pp) — reassuring, since the curated 2025 events are
all L1s and get downweighted; the ext window's favorite remains "maximum
leverage on the hindsight winners", which is the bias amplifier, not signal.

**Takeaway:** the two levers that matter both encode "trust stronger
disclosure-derived signal more" (level-scaled boosts, tiered bases). The
magnitude/timing knobs (B, decay, cap, band) are noise at this sample size.
Defaults going forward: tiered bases + level-scaled B, B=1.0, decay=90,
stack_mode=reset (stacking double-counts convergence already encoded in
levels; reset beat every stack cap on the 2026 window).

**Option B (recent-buy universe entry) — tested and rejected.** The rule
(fresh $1M+ purchase disclosure grants entry at base 3 while <90 days old,
gated on positive recent net flow) admits 6–8 extra names (MSFT, ORCL, META,
UNH…; AMZN correctly stays out — his knowable recent flow is still net
selling). Re-running the identical 96-config matrix with it on
(`RECENT_BUY_ENTRY=1`, baseline preserved in `outputs/matrix-baseline.csv`,
B-on in `outputs/matrix-optionB.csv`):

| window | option B wins | mean delta | beats QQQ |
|---|---|---|---|
| 2026 | 7/48 | −0.36pp | 26/48 → 21/48 |
| ext | 6/48 | −0.60pp | 48/48 → 48/48 |

It dilutes the convergence concentration into fresh-buy names that didn't
outperform, and adds ~14% more trades of churn. Consistent with the level-
scaling finding: concentration in strong signal wins; breadth toward
"everything he bought lately" drags toward market-minus-costs. The lever
stays in the code (`recent_buy_entry`) but defaults off. Level-scaled-beats-
flat held 24/24 under option B too — that result is robust to universe
changes.

**Level-scale shape** (best setup: tiered, reset, B=1.0, D=90):

| scale (L1/L2/L3/L4) | 2026 | ext | 2026 maxDD |
|---|---|---|---|
| 0.5/1/1.5/2 | +2.88% | +54.50% | 8.8% |
| 1/2/3/4 | +3.19% | +56.82% | 8.9% |
| 1/2/4/8 (exp) | **+3.49%** | **+57.17%** | 9.5% |

Steeper level tilt wins monotonically on both windows — the same "trust
stronger signal more" direction every other decisive test pointed. But the
exp edge rides on a handful of L3/L4 convergence names (BA, MU, DELL) — an
increasingly concentrated bet on n≈3 events — the 15% cap binds on L4 names
under exp, and drawdown creeps with steepness. **Working default stays the
original 0.5/1/1.5/2 scale**: the steeper shapes are in-sample winners on too
few convergence events to trust; revisit the shape once more L3/L4 history
accrues out-of-sample.

Both after tax and costs. **Treat the extended-2025 number as an upper bound,
not evidence**: nearly all of the outperformance comes from INTC (bought at
~$25 on the Aug 2025 gov-stake endorsement, ~5x by May 2026) and MU ($119 →
$294) — two of the five hand-backfilled events. The inclusion rule was
principled (verified Trump policy actions on universe names), but curating
2025 events from 2026 with knowledge of what mooned is selection bias; a live
scanner would also have tagged events on names that went nowhere. The 2026
window (real scanner flow) edging QQQ is the honest signal so far. Neither
window supports parameter sweeps yet; see §14.

## Live trading (phase 1)

`live.py` turns the chosen strategy (tiered bases, level-scaled B 0.5/1/1.5/2,
reset stacking, B=1.0, decay=90, 15% cap, 20% band) into daily order tickets.
Reads events live from DynamoDB (needs AWS creds); positions come from the
local fills ledger (`live/`, gitignored — always log real fills).

```bash
.venv/bin/python live.py daily      # evening: band sweep -> next-open ticket
.venv/bin/python live.py event MU   # intraday news event: buy-from-cash ticket
.venv/bin/python live.py fill MU buy 0.7498 975.56   # log a Robinhood fill
.venv/bin/python live.py status     # book vs targets
```

Routine: run `daily` after each close and execute the ticket at the next open
as Robinhood market-dollar orders (RH only supports fractional shares on
market orders; skip the first ~10 minutes when spreads are widest — the cost
on liquid large caps is within the modeled 5 bps/side). For trades larger
than one share, a whole-share limit plus fractional market remainder works.
When a signal Pushover lands intraday on a news event (endorsement/visit/
catalyst — not filings), run `event TICKER` and buy the printed dollar
amount at market; the evening sweep reconciles.
Cash is tracked from fills against `starting_cash` in `live/settings.json`
(default $20,000) — bump it when adding capital.

### Phase 2 — automation (built, pending deploy)

Two Python Lambdas in `lambdas/portfolio/` run the same strategy engine as this
backtest/CLI (the shared core was extracted into `strategy.py` so it packages
without pandas/yfinance):

- **daily-sweep** — EventBridge weekdays ~21:05 UTC: band sweep → owner
  Pushover ticket, with every run written to a Neon audit trail.
- **trade-emitter** — SQS-triggered by a new `trade-gen` queue that the
  signal-emitter feeds with L2+ news new/upgrades (filings excluded via
  `suppressEmail`); computes an intraday buy-from-cash entry.
- **Ledger → Neon** (`live_fills` etc.), migrated from `live/` by
  `lambdas/portfolio/migrate.py`.
- **Audit trail** (`live_runs`/`live_targets`/`live_orders`, server-side
  timestamps) — the tamper-evident, can't-be-retrofitted record for future
  productization. The **shadow sim is deferred**: it's reconstructable later
  from recorded intent + actual fills, so it's a reporting query, not a live
  parallel system.

Config is frozen as `live-v1` in `strategy.py::LIVE_CONFIG`. Architecture,
local dry-run, and the deploy runbook are in
[`lambdas/portfolio/README.md`](../lambdas/portfolio/README.md). Not deployed by
the phase-2 PR — deploy is a manual, reviewed step.
