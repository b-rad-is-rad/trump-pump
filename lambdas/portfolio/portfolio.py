"""Shared portfolio engine for the phase-2 Lambdas — the same target/band math
as trade-strategy/live.py, factored so daily-sweep and trade-emitter both use
it. Runs the strategy-core (signals/universe/strategy/build_signals) against
live DynamoDB events, static seeds, and live prices.

Kept identical in behavior to live.py's compute_weights + cmd_daily/cmd_event so
the automated tickets match what the CLI would have produced.
"""

import os
from datetime import date, datetime, timezone

from build_signals import boost_events as build_boost_events
from events_source import fetch_events
from signals import Event, SignalMoment, load_events
from strategy import LIVE_CONFIG, boost_factor, end_of_day_ms, normalize_with_cap
from universe import (
    excluded_tickers,
    load_annual_holdings,
    merge_events,
    universe_asof,
)

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("SEED_DIR", os.path.join(HERE, "data"))

CFG = LIVE_CONFIG


def _seed_events() -> dict[str, list[Event]]:
    """Static seeds bundled with the Lambda: 2025 policy events + annual-278
    holdings (universe/net-position only). Missing files are tolerated."""
    seeds: dict[str, list[Event]] = {}
    manual = os.path.join(DATA_DIR, "manual_events.csv")
    if os.path.exists(manual):
        seeds = merge_events(seeds, load_events(manual))
    return seeds


def _annual() -> dict[str, list[Event]]:
    path = os.path.join(DATA_DIR, "annual_holdings.csv")
    return load_annual_holdings(path) if os.path.exists(path) else {}


def compute_targets(as_of: date | None = None):
    """Return (weights, detail, boost_moments). detail[ticker] = (base, boost)."""
    as_of = as_of or date.today()
    raw_events = fetch_events()
    boost_src = merge_events(raw_events, _seed_events())
    uni_events = merge_events(boost_src, _annual())

    excluded = excluded_tickers(uni_events)
    scores = universe_asof(
        uni_events, end_of_day_ms(as_of), tiered=CFG.tiered,
        max_held=CFG.max_held, excluded=excluded, recent_buy_entry=CFG.recent_buy_entry,
    )
    moments = [
        SignalMoment(ticker=t, emitted_at=instant, level=lvl, kind="event")
        for tk, events in boost_src.items()
        for instant, t, lvl in build_boost_events(tk, events)
    ]
    raw, detail = {}, {}
    for t, score in scores.items():
        bf = boost_factor(t, moments, as_of, CFG, [])
        raw[t] = score * bf
        detail[t] = (score, bf)
    return normalize_with_cap(raw, CFG.max_weight), detail, moments


def band_sweep(weights, positions, closes, equity):
    """Full rebalance order set (the daily ticket): initial/band/universe_exit.
    Prices are last closes; ref_price = close. Mirrors live.py cmd_daily."""
    investable = equity * (1 - CFG.cash_buffer)
    orders = []
    for t in sorted(set(weights) | set(positions)):
        target = weights.get(t, 0.0) * investable
        px = closes.get(t)
        if px is None:
            continue
        actual = positions.get(t, 0.0) * px
        if target == 0 and actual > 0:
            orders.append(_order("sell", t, actual / px, actual, px, "universe_exit"))
        elif actual == 0 and target > CFG.min_trade_dollars:
            orders.append(_order("buy", t, target / px, target, px, "initial"))
        elif target > 0 and abs(actual - target) / target > CFG.band:
            delta = target - actual
            if abs(delta) < CFG.min_trade_dollars:
                continue
            side = "buy" if delta > 0 else "sell"
            orders.append(_order(side, t, abs(delta) / px, abs(delta), px, "band"))
    return orders


def event_order(ticker, weights, detail, positions, closes, equity, quote):
    """Single buy-from-cash entry for an intraday news event. Never sells; the
    daily sweep reconciles. Mirrors live.py cmd_event."""
    if ticker not in weights:
        return None
    investable = equity * (1 - CFG.cash_buffer)
    target = weights[ticker] * investable
    actual = positions.get(ticker, 0.0) * quote
    delta = target - actual
    if delta < CFG.min_trade_dollars:
        return None
    return _order("buy", ticker, delta / quote, delta, quote, "event")


def _order(side, ticker, shares, est_dollars, ref_price, trigger):
    return {
        "side": side, "ticker": ticker, "shares": shares,
        "est_dollars": est_dollars, "ref_price": ref_price, "trigger": trigger,
    }


def targets_rows(weights, detail, equity):
    """The full intended target vector for the audit trail."""
    investable = equity * (1 - CFG.cash_buffer)
    rows = []
    for t, w in weights.items():
        base, boost = detail.get(t, (None, None))
        rows.append({
            "ticker": t, "weight": w, "target_dollars": w * investable,
            "base_score": base, "boost": boost,
        })
    return rows
