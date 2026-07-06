"""Live order-ticket CLI (phase 1) for the chosen strategy.

Strategy (locked July 2026): tiered bases + level-scaled B (0.5/1/1.5/2) +
reset stacking, B=1.0, decay=90d linear, 15% cap, 20% band.

Commands:
  daily                     evening run — full band sweep, prints the order
                            ticket to execute at the NEXT open
  event TICKER              intraday news-event entry — prints a single
                            buy-from-cash ticket at a live quote
  fill TICKER buy|sell SHARES PRICE
                            log an executed Robinhood fill to the ledger
  status                    current book vs targets

The ledger (live/fills.csv) is the source of truth for positions — always log
real fills. Events are read live from DynamoDB (needs AWS creds), merged with
the static seeds (data/manual_events.csv, data/annual_holdings.csv).

Rules carried from the design discussion:
- The event path only accelerates ENTRIES (buys from cash, one ticker); the
  daily sweep is the single source of truth for rebalancing and all sells.
- Cash is externally guaranteed (not modeled); live/settings.json "cash" is a
  nominal line used only for the equity/weight math.
"""

import csv
import json
import os
import sys
from datetime import date, datetime, timezone

import boto3
import yfinance as yf

from backtest import Config, boost_factor, end_of_day_ms, normalize_with_cap
from build_signals import boost_events as build_boost_events
from signals import Event, SignalMoment
from universe import (
    excluded_tickers,
    load_annual_holdings,
    merge_events,
    universe_asof,
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
LIVE_DIR = os.path.join(BASE_DIR, "live")
FILLS_PATH = os.path.join(LIVE_DIR, "fills.csv")
SETTINGS_PATH = os.path.join(LIVE_DIR, "settings.json")

EVENTS_TABLE = os.environ.get("EVENTS_TABLE", "trump-pump-events")

CFG = Config(
    name="live",
    level_b_scale={1: 0.5, 2: 1.0, 3: 1.5, 4: 2.0},
    stack_mode="reset",
)


# --- ledger ---


def load_settings() -> dict:
    if not os.path.exists(SETTINGS_PATH):
        os.makedirs(LIVE_DIR, exist_ok=True)
        with open(SETTINGS_PATH, "w") as f:
            json.dump({"starting_cash": 20_000.0}, f, indent=2)
    with open(SETTINGS_PATH) as f:
        return json.load(f)


def load_positions() -> tuple[dict[str, float], float]:
    """(ticker -> shares, cash) derived from the fills ledger. Cash starts at
    settings starting_cash; buys deduct, sells add. Top-ups = bump the
    setting."""
    settings = load_settings()
    cash = float(settings.get("starting_cash", 0.0))
    positions: dict[str, float] = {}
    if not os.path.exists(FILLS_PATH):
        return positions, cash
    with open(FILLS_PATH, newline="") as f:
        for row in csv.DictReader(f):
            shares = float(row["shares"])
            dollars = float(row["dollars"])
            if row["side"] == "buy":
                positions[row["ticker"]] = positions.get(row["ticker"], 0.0) + shares
                cash -= dollars
            else:
                positions[row["ticker"]] = positions.get(row["ticker"], 0.0) - shares
                cash += dollars
    return {t: s for t, s in positions.items() if s > 1e-9}, cash


def append_fill(ticker: str, side: str, shares: float, price: float) -> None:
    os.makedirs(LIVE_DIR, exist_ok=True)
    new = not os.path.exists(FILLS_PATH)
    with open(FILLS_PATH, "a", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["logged_at", "ticker", "side", "shares", "price", "dollars"])
        w.writerow(
            [
                datetime.now(timezone.utc).isoformat(timespec="seconds"),
                ticker,
                side,
                f"{shares:.6f}",
                f"{price:.4f}",
                f"{shares * price:.2f}",
            ]
        )


# --- data ---


def fetch_events_live() -> dict[str, list[Event]]:
    """Scan the prod events table into Event objects (same fields as the
    export used by the backtest)."""
    table = boto3.resource("dynamodb").Table(EVENTS_TABLE)
    by_ticker: dict[str, list[Event]] = {}
    kwargs: dict = {}
    while True:
        resp = table.scan(**kwargs)
        for item in resp.get("Items", []):
            if item.get("ticker") == "_META":
                continue
            d = item.get("event_details") or {}
            e = Event(
                ticker=item["ticker"],
                event_type=item["event_type"],
                event_date=item["event_date"],
                file_date=str(d["file_date"]) if d.get("file_date") else None,
                posted_at=str(d["posted_at"]) if d.get("posted_at") else None,
                amount_range_min=float(d.get("amount_range_min") or 0),
                amount_range_max=float(d.get("amount_range_max") or 0),
                description=str(d["description"]) if d.get("description") else None,
            )
            by_ticker.setdefault(e.ticker, []).append(e)
        if "LastEvaluatedKey" not in resp:
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    return by_ticker


def load_manual_events() -> dict[str, list[Event]]:
    from signals import load_events

    path = os.path.join(DATA_DIR, "manual_events.csv")
    return load_events(path) if os.path.exists(path) else {}


def last_closes(tickers: set[str]) -> dict[str, float]:
    if not tickers:
        return {}
    df = yf.download(sorted(tickers), period="5d", auto_adjust=True, progress=False)
    closes = df["Close"]
    if len(tickers) == 1:  # yfinance drops the ticker level for single names
        return {next(iter(tickers)): float(closes.dropna().iloc[-1])}
    out = {}
    for t in tickers:
        if t in closes.columns:
            series = closes[t].dropna()
            if len(series):
                out[t] = float(series.iloc[-1])
    return out


def live_quote(ticker: str) -> float:
    info = yf.Ticker(ticker).fast_info
    px = getattr(info, "last_price", None)
    if px:
        return float(px)
    return last_closes({ticker})[ticker]


# --- strategy ---


def compute_weights(as_of: date) -> tuple[dict[str, float], dict[str, tuple[int, float]]]:
    """Target weights as-of a date, plus per-ticker (base, boost) detail."""
    raw_events = fetch_events_live()
    manual = load_manual_events()
    boost_src = merge_events(raw_events, manual)
    uni_events = merge_events(
        boost_src, load_annual_holdings(os.path.join(DATA_DIR, "annual_holdings.csv"))
    )

    excluded = excluded_tickers(uni_events)
    scores = universe_asof(
        uni_events, end_of_day_ms(as_of), tiered=CFG.tiered, excluded=excluded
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
    return normalize_with_cap(raw, CFG.max_weight), detail


def format_order(side, ticker, shares, dollars, ref_px, reason) -> str:
    return (
        f"  {side.upper():4s} {ticker:6s} {shares:>9.4f} sh  ~${dollars:>8,.2f}"
        f"  ref ${ref_px:,.2f}  [{reason}]"
    )


def cmd_daily() -> None:
    today = date.today()
    weights, detail = compute_weights(today)
    positions, cash = load_positions()
    closes = last_closes(set(weights) | set(positions))
    mv = {t: positions[t] * closes[t] for t in positions if t in closes}
    equity = sum(mv.values()) + cash
    investable = equity * (1 - CFG.cash_buffer)

    print(f"daily run {today} | equity ${equity:,.2f} "
          f"(positions ${sum(mv.values()):,.2f} + cash ${cash:,.2f})")

    orders = []
    for t in sorted(set(weights) | set(positions)):
        target = weights.get(t, 0.0) * investable
        actual = mv.get(t, 0.0)
        px = closes.get(t)
        if px is None:
            continue
        if target == 0 and actual > 0:
            orders.append(("sell", t, actual / px, actual, px, "universe_exit"))
        elif actual == 0 and target > CFG.min_trade_dollars:
            orders.append(("buy", t, target / px, target, px, "initial"))
        elif target > 0 and abs(actual - target) / target > CFG.band:
            delta = target - actual
            if abs(delta) < CFG.min_trade_dollars:
                continue
            side = "buy" if delta > 0 else "sell"
            orders.append((side, t, abs(delta) / px, abs(delta), px, "band"))

    if not orders:
        print("no orders — book is within bands.")
        return
    print(f"\nORDER TICKET — execute at NEXT market open (avoid the first ~10 min;")
    print("RH fractional = market-dollar orders; whole-share limits optional for the integer part):")
    for o in orders:
        print(format_order(*o))
    print("\nlog fills with: live.py fill TICKER buy|sell SHARES PRICE")


def cmd_event(ticker: str) -> None:
    ticker = ticker.upper()
    today = date.today()
    weights, detail = compute_weights(today)
    if ticker not in weights:
        print(f"{ticker} is not in the current universe — no action.")
        return

    positions, cash = load_positions()
    closes = last_closes(set(weights) | set(positions))
    mv = {t: positions[t] * closes[t] for t in positions if t in closes}
    equity = sum(mv.values()) + cash
    investable = equity * (1 - CFG.cash_buffer)

    quote = live_quote(ticker)
    target = weights[ticker] * investable
    actual = positions.get(ticker, 0.0) * quote
    delta = target - actual

    base, boost = detail[ticker]
    print(f"event entry {ticker} @ ~${quote:,.2f} | base {base} boost {boost:.2f} "
          f"-> target {weights[ticker]:.2%} (${target:,.2f}), held ${actual:,.2f}")

    if delta < CFG.min_trade_dollars:
        print("already at/above target — no action (daily sweep handles trims).")
        return
    print(f"\n  BUY {ticker} ~${delta:,.2f} (market-dollar order; "
          f"~{delta / quote:.4f} sh at ${quote:,.2f})")
    print("\nbuy from cash; tonight's daily sweep reconciles the rest.")


def cmd_fill(ticker: str, side: str, shares: str, price: str) -> None:
    side = side.lower()
    if side not in ("buy", "sell"):
        sys.exit("side must be buy or sell")
    append_fill(ticker.upper(), side, float(shares), float(price))
    positions, cash = load_positions()
    held = positions.get(ticker.upper(), 0.0)
    print(f"logged. {ticker.upper()} position now {held:.4f} sh, cash ${cash:,.2f}.")


def load_cost_basis() -> dict[str, float]:
    """Ticker -> open-position cost basis (average-cost method: sells reduce
    basis proportionally, matching the backtest's accounting)."""
    shares: dict[str, float] = {}
    basis: dict[str, float] = {}
    if not os.path.exists(FILLS_PATH):
        return basis
    with open(FILLS_PATH, newline="") as f:
        for row in csv.DictReader(f):
            t = row["ticker"]
            qty, dollars = float(row["shares"]), float(row["dollars"])
            if row["side"] == "buy":
                shares[t] = shares.get(t, 0.0) + qty
                basis[t] = basis.get(t, 0.0) + dollars
            elif shares.get(t, 0.0) > 1e-9:
                frac = min(qty / shares[t], 1.0)
                basis[t] = basis.get(t, 0.0) * (1 - frac)
                shares[t] -= qty
    return basis


def cmd_status() -> None:
    today = date.today()
    weights, detail = compute_weights(today)
    positions, cash = load_positions()
    basis = load_cost_basis()
    settings = load_settings()
    closes = last_closes(set(weights) | set(positions))
    mv = {t: positions[t] * closes[t] for t in positions if t in closes}
    equity = sum(mv.values()) + cash
    investable = equity * (1 - CFG.cash_buffer)
    contributed = float(settings.get("starting_cash", 0.0))
    total_pnl = equity - contributed

    print(f"status {today} | equity ${equity:,.2f} | cash ${cash:,.2f} | "
          f"P&L {total_pnl:+,.2f} ({(total_pnl / contributed) if contributed else 0:+.2%}) | "
          f"{len(positions)} positions\n")
    print(f"{'ticker':7s}{'held $':>10s}{'held %':>8s}{'target %':>9s}{'gap':>8s}{'P&L $':>10s}   base/boost")
    for t in sorted(set(weights) | set(positions), key=lambda x: -weights.get(x, 0)):
        actual = mv.get(t, 0.0)
        w_target = weights.get(t, 0.0)
        target = w_target * investable
        gap = (actual - target) / target if target else float("inf")
        pnl = actual - basis.get(t, 0.0) if t in positions else 0.0
        b = detail.get(t)
        bstr = f"{b[0]}/{b[1]:.2f}" if b else "-"
        flag = " *BAND*" if target and abs(gap) > CFG.band else ("  exit" if not target and actual else "")
        print(f"{t:7s}{actual:>10,.0f}{actual / equity:>8.2%}{w_target:>9.2%}"
              f"{(f'{gap:+.1%}' if target else '—'):>8s}"
              f"{(f'{pnl:+,.0f}' if t in positions else '—'):>10s}   {bstr}{flag}")


def main() -> None:
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(1)
    cmd = args[0]
    if cmd == "daily":
        cmd_daily()
    elif cmd == "event" and len(args) == 2:
        cmd_event(args[1])
    elif cmd == "fill" and len(args) == 5:
        cmd_fill(args[1], args[2], args[3], args[4])
    elif cmd == "status":
        cmd_status()
    else:
        print(__doc__)
        sys.exit(1)


if __name__ == "__main__":
    main()
