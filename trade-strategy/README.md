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

## Results (B=1.0, decay=90d linear, band=20%, tiered bases, 15% cap)

| config | window | strategy | QQQ | max DD | trades |
|---|---|---|---|---|---|
| extended-2025 | 2025-06-16 → 2026-07-03 | +28.76% | **+29.74%** | 14.5% | 109 |
| default-2026 | 2026-05-08 → 2026-07-03 | **+1.75%** | +1.55% | 8.6% | 56 |

Both after tax and costs. The extended window is mostly a static-basket test —
the annual-278 names held equal-weight until the May 2026 disclosures land,
with almost no boost-layer activity in 2025 (5 seeded news events) — and it
slightly **loses** to QQQ. The short 2026 window (real event flow) edges QQQ.
Neither window is long enough to conclude anything; see §14 on sweeps.
