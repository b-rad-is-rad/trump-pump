"""trade-emitter Lambda: intraday event-entry path.

Consumes the trade-gen SQS queue, which the signal-emitter feeds with L2+
news new/upgrades on universe names (never filings — those route to the daily
sweep). For each, computes a single buy-from-cash entry at a live quote, records
the run to the audit trail, and Pushovers the owner. Never sells; the evening
daily sweep reconciles the rest.

SQS message body: {"ticker": "PLTR", "level": 3, "trigger": "convergence"}
"""

import json
import os
from datetime import date

import boto3

from portfolio import CFG, compute_targets, event_order, targets_rows
from prices import last_price, last_prices
from pushover import send as pushover_send

SSM_PREFIX = "/trump-pump"


def _ssm(name: str) -> str:
    return boto3.client("ssm").get_parameter(
        Name=f"{SSM_PREFIX}/{name}", WithDecryption=True
    )["Parameter"]["Value"]


def _process_ticker(ledger, ticker: str, weights, detail) -> dict | None:
    positions, cash = ledger.positions_and_cash()
    closes = last_prices(set(weights) | set(positions))
    mv = {t: positions[t] * closes[t] for t in positions if t in closes}
    equity = sum(mv.values()) + cash

    quote = last_price(ticker)
    if quote is None:
        print(f"{ticker}: no quote, skipping")
        return None

    order = event_order(ticker, weights, detail, positions, closes, equity, quote)
    if order is None:
        print(f"{ticker}: in universe but already at/above target — no entry")
        return None

    run_id = ledger.record_run(
        "event", date.today().isoformat(), equity, cash, CFG.name,
        targets_rows(weights, detail, equity), [order],
        note=f"event entry {ticker}",
    )
    pushover_send(
        _ssm("pushover-owner-key"), _ssm("pushover-api-token"),
        title=f"Event buy — {ticker}",
        message=(
            f"BUY {ticker} ~${order['est_dollars']:,.0f} "
            f"({order['shares']:.3f} sh @ ${quote:,.2f})\n"
            f"Market-dollar order from cash; daily sweep reconciles."
        ),
        priority=1,
    )
    print(f"{ticker}: event entry ~${order['est_dollars']:,.2f} (run #{run_id})")
    return order


def handler(event, context):
    from ledger import Ledger

    tickers = []
    for record in event.get("Records", []):
        try:
            msg = json.loads(record["body"])
            if msg.get("ticker"):
                tickers.append(msg["ticker"])
        except (json.JSONDecodeError, KeyError):
            continue
    if not tickers:
        return {"processed": 0}

    weights, detail, _ = compute_targets()
    ledger = Ledger(os.environ.get("DATABASE_URL") or _ssm("neon-database-url"))
    processed = 0
    for ticker in dict.fromkeys(tickers):  # dedupe, preserve order
        if _process_ticker(ledger, ticker, weights, detail):
            processed += 1
    ledger.close()
    return {"processed": processed, "seen": len(tickers)}
