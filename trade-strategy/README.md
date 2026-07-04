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

Known data-quality issues found while building (upstream, in the events
table — the backtest consumes the archive as-is):

- The 2026-02-02 Kura Sushi purchase ($1M–$5M) is tickered **KURA** (Kura
  Oncology) instead of **KRUS** — the model portfolio buys the wrong company.
- A 2026-07-01 "endorsement" event is tagged on **SPY**, which pulls the index
  ETF into the universe as an endorsement-only name.
- Many net positions tie at the same bracket midpoint (e.g. exactly $3.0M), so
  the top-20 cutoff among ties falls back to alphabetical order.

## Initial result (default config, 2026-05-08 → 2026-07-03)

B=1.0, decay=90d linear, band=20%, tiered bases, 15% cap:

| | after-tax return |
|---|---|
| Strategy | **+2.36%** |
| QQQ buy-and-hold | +1.55% |

Max drawdown 6.3%, 53 trades, $118 tax, $49 spread cost. Beats the benchmark
over the window, but two months of history is far too short to conclude
anything — see §14: proceed to sweeps only as more event history accrues.
