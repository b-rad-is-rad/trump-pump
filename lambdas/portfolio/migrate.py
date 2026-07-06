"""One-time migration: create the phase-2 ledger tables and import the phase-1
local ledger (trade-strategy/live/) into Neon.

Usage (from repo root, needs AWS creds for SSM + a trade-strategy venv with
pg8000 installed):
  python lambdas/portfolio/migrate.py                 # prod DB from SSM
  DATABASE_URL=... python lambdas/portfolio/migrate.py
  python lambdas/portfolio/migrate.py --dry-run       # print what it would do

Idempotent DDL. Fills import is guarded: it refuses to run if live_fills
already has rows for the portfolio (so it can't double-import).
"""

import csv
import json
import os
import sys

import boto3
from ledger import _connect

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
LIVE_DIR = os.path.join(REPO, "trade-strategy", "live")
SCHEMA = os.path.join(HERE, "schema.sql")
PORTFOLIO = "live"
DRY = "--dry-run" in sys.argv


def database_url() -> str:
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    return boto3.client("ssm").get_parameter(
        Name="/trump-pump/neon-database-url", WithDecryption=True
    )["Parameter"]["Value"]


def main() -> None:
    settings_path = os.path.join(LIVE_DIR, "settings.json")
    fills_path = os.path.join(LIVE_DIR, "fills.csv")
    starting_cash = 20_000.0
    if os.path.exists(settings_path):
        starting_cash = float(json.load(open(settings_path)).get("starting_cash", starting_cash))

    fills = []
    if os.path.exists(fills_path):
        with open(fills_path, newline="") as f:
            fills = list(csv.DictReader(f))

    print(f"portfolio '{PORTFOLIO}': starting_cash ${starting_cash:,.2f}, {len(fills)} local fills")
    if DRY:
        print("dry run — no DDL, no writes.")
        return

    con = _connect(database_url())
    for stmt in filter(str.strip, open(SCHEMA).read().split(";")):
        con.run(stmt)
    print("schema applied.")

    con.run(
        "INSERT INTO live_settings (portfolio, starting_cash, config_version) "
        "VALUES (:p, :sc, 'live-v1') "
        "ON CONFLICT (portfolio) DO UPDATE SET starting_cash = EXCLUDED.starting_cash, "
        "updated_at = NOW()",
        p=PORTFOLIO, sc=starting_cash,
    )

    existing = con.run("SELECT count(*) FROM live_fills WHERE portfolio = :p", p=PORTFOLIO)[0][0]
    if existing:
        print(f"live_fills already has {existing} rows for '{PORTFOLIO}' — skipping import.")
    else:
        for row in fills:
            con.run(
                "INSERT INTO live_fills (portfolio, logged_at, ticker, side, shares, price, dollars, source) "
                "VALUES (:p, :ts, :t, :s, :sh, :pr, :d, 'initial')",
                p=PORTFOLIO, ts=row["logged_at"], t=row["ticker"], s=row["side"],
                sh=float(row["shares"]), pr=float(row["price"]), d=float(row["dollars"]),
            )
        print(f"imported {len(fills)} fills.")
    con.close()
    print("done.")


if __name__ == "__main__":
    main()
