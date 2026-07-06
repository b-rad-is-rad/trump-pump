-- Phase 2 live-portfolio ledger + audit trail (Neon).
-- Idempotent: safe to run repeatedly.

-- Per-portfolio settings. One row for the live book ('live').
CREATE TABLE IF NOT EXISTS live_settings (
  portfolio       TEXT PRIMARY KEY,
  starting_cash   DOUBLE PRECISION NOT NULL,
  cash_buffer     DOUBLE PRECISION NOT NULL DEFAULT 0.015,
  config_version  TEXT NOT NULL DEFAULT 'live-v1',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Executed fills — the source of truth for positions and cash. Cash =
-- starting_cash - sum(buy dollars) + sum(sell dollars). Mirrors the phase-1
-- live/fills.csv exactly (source labels: initial | daily | event | manual).
CREATE TABLE IF NOT EXISTS live_fills (
  id          SERIAL PRIMARY KEY,
  portfolio   TEXT NOT NULL DEFAULT 'live',
  logged_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ticker      TEXT NOT NULL,
  side        TEXT NOT NULL CHECK (side IN ('buy','sell')),
  shares      DOUBLE PRECISION NOT NULL,
  price       DOUBLE PRECISION NOT NULL,
  dollars     DOUBLE PRECISION NOT NULL,
  source      TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_live_fills_portfolio ON live_fills (portfolio, logged_at);

-- Audit trail: one immutable row per generation of a ticket (daily sweep or
-- event entry), with a server-side timestamp. This is the tamper-evident
-- record required before the strategy can be marketed — it cannot be
-- retrofitted, so it is captured from the first Lambda run.
CREATE TABLE IF NOT EXISTS live_runs (
  id             SERIAL PRIMARY KEY,
  portfolio      TEXT NOT NULL DEFAULT 'live',
  run_type       TEXT NOT NULL,          -- 'daily' | 'event'
  generated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  as_of_date     DATE NOT NULL,
  equity         DOUBLE PRECISION NOT NULL,
  cash           DOUBLE PRECISION NOT NULL,
  config_version TEXT NOT NULL,
  note           TEXT
);
CREATE INDEX IF NOT EXISTS idx_live_runs_portfolio ON live_runs (portfolio, generated_at);

-- The full intended target vector at a run (audit of the allocation the
-- strategy wanted, independent of what got executed). Enables the shadow-sim
-- comparison to be reconstructed later from recorded intent + actual fills.
CREATE TABLE IF NOT EXISTS live_targets (
  run_id         INTEGER NOT NULL REFERENCES live_runs(id) ON DELETE CASCADE,
  ticker         TEXT NOT NULL,
  weight         DOUBLE PRECISION NOT NULL,
  target_dollars DOUBLE PRECISION NOT NULL,
  base_score     INTEGER,
  boost          DOUBLE PRECISION,
  PRIMARY KEY (run_id, ticker)
);

-- The order ticket emitted by a run (what you were told to trade).
CREATE TABLE IF NOT EXISTS live_orders (
  id          SERIAL PRIMARY KEY,
  run_id      INTEGER NOT NULL REFERENCES live_runs(id) ON DELETE CASCADE,
  ticker      TEXT NOT NULL,
  side        TEXT NOT NULL,
  shares      DOUBLE PRECISION NOT NULL,
  est_dollars DOUBLE PRECISION NOT NULL,
  trigger     TEXT NOT NULL,             -- initial | band | universe_exit | event
  ref_price   DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_orders_run ON live_orders (run_id);
