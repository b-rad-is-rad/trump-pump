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

## Results — boost sweep (decay=90d linear, band=20%, tiered bases, 15% cap)

| B | ext-2025 (QQQ +29.74%) | 2026 (QQQ +1.55%) |
|---|---|---|
| 0.5 | +53.60% | +1.49% |
| 1.0 | +54.22% | **+1.87%** |
| 1.5 | +58.68% | +1.49% |
| 2.0 | +60.97% | +1.29% |

On the extended window, bigger B is monotonically better (and drawdown falls) —
that is the selection-bias amplifier at work, not evidence: the boosted names
are the hindsight winners (INTC, MU), so leaning harder into them always
"wins". On the honest 2026 window the curve humps at B=1.0 and decays, but the
spread (±0.4pp over ~2 months, ~60 trades) is noise-level.

Decay sweep (B=1.0):

| DECAY_DAYS | ext-2025 | 2026 |
|---|---|---|
| 30 | +53.89% | +1.58% |
| 60 | +53.16% | +1.32% |
| 90 | +54.22% | **+1.87%** |
| 120 | +57.88% | +1.80% |

Same story: the extended window prefers longer decay (hold the hindsight
winners longer), the 2026 window mildly favors 90–120 but the spread is noise.
Neither sweep moves the defaults (B=1.0, decay=90).

Flat vs level-scaled B (B_eff = 0.5/1.0/1.5/2.0 for L1–L4, stack cap 2.0):

| variant | ext-2025 | 2026 |
|---|---|---|
| flat B=1.0 | +54.22% | +1.87% |
| level-scaled | +55.07% | **+2.44%** |

Level-scaling is the first lever that helps on the *honest* window — best 2026
result so far, with fewer trades and lower turnover. Mechanically it
downweights the noisy L1s (single filings) and leans into L2+ convergence
names, which matches the product thesis. Still a two-month sample; promising,
not proven.

Both after tax and costs. **Treat the extended-2025 number as an upper bound,
not evidence**: nearly all of the outperformance comes from INTC (bought at
~$25 on the Aug 2025 gov-stake endorsement, ~5x by May 2026) and MU ($119 →
$294) — two of the five hand-backfilled events. The inclusion rule was
principled (verified Trump policy actions on universe names), but curating
2025 events from 2026 with knowledge of what mooned is selection bias; a live
scanner would also have tagged events on names that went nowhere. The 2026
window (real scanner flow) edging QQQ is the honest signal so far. Neither
window supports parameter sweeps yet; see §14.
