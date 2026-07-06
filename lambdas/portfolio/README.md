# Portfolio Automation (phase 2)

Automates the live trading system that `trade-strategy/live.py` runs by hand.
Two Python Lambdas that run the **same strategy engine** as the backtest and CLI
(vendored from `trade-strategy/`: `signals.py`, `universe.py`, `strategy.py`,
`build_signals.py`), against live events (DynamoDB) and the Neon ledger.

## Components

- **`daily_sweep.py`** — EventBridge, weekdays ~21:05 UTC (after the US close).
  Reads events + ledger, computes targets and the tolerance-band sweep, writes
  the run to the audit trail, and Pushovers the owner the order ticket. The
  single source of truth for rebalancing and all sells.
- **`trade_emitter.py`** — SQS-triggered by the `trade-gen` queue, which the
  signal-emitter feeds with **L2+ news new/upgrades on universe names** (filings
  are excluded — they carry `suppressEmail` and route to the daily sweep).
  Computes a single buy-from-cash entry per event and Pushovers the owner. Never
  sells; the evening sweep reconciles.
- **`ledger.py`** — Neon access (pg8000). Positions/cash derive from
  `live_fills`; audit rows go to `live_runs` / `live_targets` / `live_orders`.
- **`portfolio.py`** — shared target/band math, identical to `live.py`.
- **`prices.py`** (Yahoo via urllib), **`events_source.py`** (DynamoDB scan),
  **`pushover.py`** — dependency-light helpers so the whole thing packages
  without pandas/yfinance. Only extra dep is `pg8000` (pure Python).

## Audit trail (the piece that can't be retrofitted)

Every generation of a ticket writes an immutable `live_runs` row with a
server-side `generated_at`, plus the full intended target vector
(`live_targets`) and the emitted orders (`live_orders`). This is the
contemporaneous, tamper-evident record a marketable track record needs — and
it makes the shadow-sim (model-with-perfect-fills vs. actual fills)
reconstructable after the fact from recorded intent + `live_fills`, so that
comparison is a later reporting query, not a live parallel system.

## Local validation (read-only)

The daily sweep has a dry-run that reads the Neon ledger but skips all writes /
Pushover — it prints exactly the ticket `live.py daily` produces:

```bash
cd trade-strategy
SEED_DIR=data PYTHONPATH=.:../lambdas/portfolio \
  .venv/bin/python ../lambdas/portfolio/daily_sweep.py --dry-run
```

## Deploy runbook (run in order — NOT done by this PR)

Config version is frozen as `live-v1` (tiered + level-scaled 0.5/1/1.5/2 +
reset, B=1.0, D=90, 15% cap, 20% band). Any change is a disclosed version bump.

1. **Migrate the ledger** (creates tables, imports `trade-strategy/live/fills.csv`):
   ```bash
   VENV=trade-strategy/.venv/bin/python
   PYTHONPATH=trade-strategy:lambdas/portfolio $VENV lambdas/portfolio/migrate.py --dry-run
   PYTHONPATH=trade-strategy:lambdas/portfolio $VENV lambdas/portfolio/migrate.py
   ```
   Idempotent; refuses to double-import fills. (pg8000 must be in the venv.)
2. **Package** the python lambdas + repackage the signal-emitter (TS fan-out):
   ```bash
   scripts/package-python-lambdas.sh
   npm run package:signal-emitter
   ```
3. **Apply** terraform (adds trade-gen queue, both lambdas, schedule, SQS
   trigger; updates signal-emitter env + policy):
   ```bash
   terraform -chdir=terraform apply
   ```
4. **Verify**: invoke `trump-pump-daily-sweep` manually once (it will Pushover a
   ticket only if the book is outside bands), confirm a `live_runs` row lands,
   then let the schedule take over. From then on, log fills as before (phase-1
   CLI still works, or add a fill endpoint).

To stage everything without going live, set
`-var enable_portfolio_automation=false` (the queue still deploys so the
signal-emitter env resolves; the lambdas/schedule/trigger do not).
