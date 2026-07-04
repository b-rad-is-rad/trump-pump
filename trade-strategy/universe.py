"""Universe construction (spec §1-2): held names + endorsement-only names.

Everything is keyed on when events became publicly knowable (file_date for
trades), so the universe at any backtest date only reflects information that
was available then. Membership changes only when a disclosure or endorsement
lands — mechanical, no discretion.
"""

import csv
import re

from signals import Event, event_instant_ms

# Spec §1 exclusions: his own company and the Blue Owl BDC are ownership, not
# trade signals; funds carry no stock-selection signal.
EXCLUDED_TICKERS = {"DJT", "OBDC"}

# Fund detection: description keywords plus a hand-maintained ticker list for
# funds whose disclosure descriptions don't self-identify. Extend as needed.
FUND_DESCRIPTION = re.compile(
    r"\bETF\b|ISHARES|SPDR|VANGUARD|INVESCO|SELECT SECTOR|INDEX FUND", re.I
)
FUND_TICKERS = {"SPY", "QQQ", "VOO", "IWB", "RSP", "XLI", "COMT", "IEMG", "IOO", "VYM", "VCIT", "GLD"}


def excluded_tickers(by_ticker: dict[str, list[Event]]) -> set[str]:
    """Tickers barred from the universe: explicit exclusions, known fund
    tickers, and anything whose disclosure description reads like a fund."""
    excluded = set(EXCLUDED_TICKERS) | set(FUND_TICKERS)
    for ticker, events in by_ticker.items():
        for e in events:
            if e.description and FUND_DESCRIPTION.search(e.description):
                excluded.add(ticker)
                break
    return excluded


# Fixed federal disclosure brackets drive the tier cutoffs (spec §2).
TIER_5M_SCORE = 8
TIER_1M_SCORE = 5
TIER_UNDER_1M_SCORE = 3
ENDORSEMENT_ONLY_SCORE = 3
EQUAL_WEIGHT_SCORE = 5

# Holdings below the bottom disclosure bracket ($250K) are excluded.
MIN_HOLDING = 250_000

MAX_HELD_NAMES = 20


def base_score(net: float, tiered: bool) -> int:
    if not tiered:
        return EQUAL_WEIGHT_SCORE
    if net >= 5_000_000:
        return TIER_5M_SCORE
    if net >= 1_000_000:
        return TIER_1M_SCORE
    return TIER_UNDER_1M_SCORE


def net_positions_asof(
    by_ticker: dict[str, list[Event]], as_of_ms: int
) -> dict[str, float]:
    """Ticker -> net disclosed position from trades knowable by as_of_ms."""
    nets: dict[str, float] = {}
    for ticker, events in by_ticker.items():
        net = 0.0
        for e in events:
            if e.event_type not in ("stock_purchase", "stock_sell"):
                continue
            if event_instant_ms(e) > as_of_ms:
                continue
            avg = (e.amount_range_min + e.amount_range_max) / 2
            net += avg if e.event_type == "stock_purchase" else -avg
        if net != 0:
            nets[ticker] = net
    return nets


def universe_asof(
    by_ticker: dict[str, list[Event]],
    as_of_ms: int,
    tiered: bool = True,
    max_held: int = MAX_HELD_NAMES,
    excluded: set[str] | None = None,
) -> dict[str, int]:
    """Ticker -> base score for the universe at as_of_ms.

    Held names: top max_held tickers by knowable net position (>= MIN_HOLDING),
    scored by disclosure-bracket tier. Endorsement-only names: endorsed tickers
    with no known positive holding, at a flat synthetic base. Excluded tickers
    (funds, DJT, OBDC) never enter either way.
    """
    if excluded is None:
        excluded = excluded_tickers(by_ticker)
    nets = net_positions_asof(by_ticker, as_of_ms)

    held = sorted(
        (
            (t, n)
            for t, n in nets.items()
            if n >= MIN_HOLDING and t not in excluded
        ),
        key=lambda x: (-x[1], x[0]),
    )[:max_held]

    scores = {t: base_score(n, tiered) for t, n in held}

    for ticker, events in by_ticker.items():
        if ticker in excluded:
            continue
        if nets.get(ticker, 0) > 0:
            continue  # known holder — either in held set or excluded entirely
        if any(
            e.event_type == "endorsement" and event_instant_ms(e) <= as_of_ms
            for e in events
        ):
            scores[ticker] = ENDORSEMENT_ONLY_SCORE if tiered else EQUAL_WEIGHT_SCORE

    return scores


def candidate_tickers(by_ticker: dict[str, list[Event]]) -> set[str]:
    """Every ticker that could ever enter the universe: union of the held
    top-N at each disclosure instant, plus all endorsed tickers."""
    excluded = excluded_tickers(by_ticker)
    instants = sorted(
        {
            event_instant_ms(e)
            for events in by_ticker.values()
            for e in events
            if e.event_type in ("stock_purchase", "stock_sell", "endorsement")
        }
    )
    candidates: set[str] = set()
    for ms in instants:
        candidates.update(universe_asof(by_ticker, ms, excluded=excluded).keys())
    return candidates


def load_annual_holdings(csv_path: str) -> dict[str, list[Event]]:
    """Annual 278 holdings as synthetic purchase events, knowable from the
    annual's file_date. They feed the universe/net-position math only — the
    caller must NOT feed them into signal-moment replay (a holdings snapshot
    is not an alertable trade event)."""
    by_ticker: dict[str, list[Event]] = {}
    with open(csv_path, newline="") as f:
        for row in csv.DictReader(f):
            e = Event(
                ticker=row["ticker"],
                event_type="stock_purchase",
                event_date=row["file_date"],
                file_date=row["file_date"],
                amount_range_min=float(row["amount_range_min"]),
                amount_range_max=float(row["amount_range_max"]),
                description=row.get("description") or None,
            )
            by_ticker.setdefault(e.ticker, []).append(e)
    return by_ticker


def merge_events(
    a: dict[str, list[Event]], b: dict[str, list[Event]]
) -> dict[str, list[Event]]:
    merged = {t: list(evs) for t, evs in a.items()}
    for t, evs in b.items():
        merged.setdefault(t, []).extend(evs)
    return merged
