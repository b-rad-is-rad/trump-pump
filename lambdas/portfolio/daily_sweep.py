"""daily-sweep Lambda: the evening band sweep (EventBridge ~21:05 UTC weekdays).

Reads live events (DynamoDB) + ledger (Neon), computes targets and the band
sweep, records the run + full target vector + orders to Neon (the audit trail),
and Pushovers the owner the order ticket. Fills are logged separately after you
execute (phase-1 CLI or a future endpoint).

Dry run (no Neon writes, no Pushover) for local validation against the
phase-1 CSV ledger:
  SEED_DIR=trade-strategy/data PYTHONPATH=trade-strategy:lambdas/portfolio \
    python lambdas/portfolio/daily_sweep.py --dry-run
"""

import os
import sys
from datetime import date

import boto3

from portfolio import CFG, band_sweep, compute_targets, targets_rows
from prices import last_prices
from pushover import send as pushover_send

SSM_PREFIX = "/trump-pump"
SITE_URL = "https://trump-pump.lol"


def _ssm(name: str) -> str:
    return boto3.client("ssm").get_parameter(
        Name=f"{SSM_PREFIX}/{name}", WithDecryption=True
    )["Parameter"]["Value"]


def _format_ticket(orders, equity, cash) -> str:
    lines = [f"Equity ${equity:,.0f} · cash ${cash:,.0f}", ""]
    for o in orders:
        lines.append(
            f"{o['side'].upper()} {o['ticker']} ~${o['est_dollars']:,.0f} "
            f"({o['shares']:.3f} sh @ ${o['ref_price']:,.2f}) [{o['trigger']}]"
        )
    lines += ["", "Execute at next open (market-dollar orders), then log fills."]
    return "\n".join(lines)


def run(dry_run: bool = False) -> dict:
    as_of = date.today()
    weights, detail, _ = compute_targets(as_of)

    if dry_run:
        # phase-1 CSV ledger, so the dry run reproduces `live.py daily` exactly
        sys.path.insert(0, os.path.join("trade-strategy"))
        import live as cli  # noqa: E402
        positions, cash = cli.load_positions()
        settings = cli.load_settings()
        starting = float(settings.get("starting_cash", 0.0))
    else:
        from ledger import Ledger
        ledger = Ledger(os.environ.get("DATABASE_URL") or _ssm("neon-database-url"))
        positions, cash = ledger.positions_and_cash()
        starting = ledger.settings()["starting_cash"]

    closes = last_prices(set(weights) | set(positions))
    mv = {t: positions[t] * closes[t] for t in positions if t in closes}
    equity = sum(mv.values()) + cash
    orders = band_sweep(weights, positions, closes, equity)
    targets = targets_rows(weights, detail, equity)

    print(f"daily sweep {as_of}: equity ${equity:,.2f}, cash ${cash:,.2f}, "
          f"{len(orders)} order(s)")
    for o in orders:
        print(f"  {o['side'].upper()} {o['ticker']} ~${o['est_dollars']:,.2f} [{o['trigger']}]")

    if dry_run:
        print("dry run — no Neon writes, no Pushover.")
        return {"orders": len(orders), "equity": equity}

    run_id = ledger.record_run(
        "daily", as_of.isoformat(), equity, cash, CFG.name, targets, orders,
        note=f"{len(orders)} orders",
    )
    print(f"recorded run #{run_id} with {len(targets)} targets, {len(orders)} orders")

    if orders:
        pushover_send(
            _ssm("pushover-owner-key"), _ssm("pushover-api-token"),
            title=f"Portfolio ticket — {len(orders)} order(s)",
            message=_format_ticket(orders, equity, cash),
        )
    ledger.close()
    return {"run_id": run_id, "orders": len(orders), "equity": equity}


def handler(event, context):
    return run(dry_run=False)


if __name__ == "__main__":
    run(dry_run="--dry-run" in sys.argv)
