"""Universe construction (spec §1-2): held names + endorsement-only names.

Everything is keyed on when events became publicly knowable (file_date for
trades), so the universe at any backtest date only reflects information that
was available then. Membership changes only when a disclosure or endorsement
lands — mechanical, no discretion.
"""

import csv
import re

from signals import Event, event_instant_ms, is_strong_endorsement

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
# A weak endorsement (vague praise / credit-taking) still earns a universe slot
# — tier-not-drop, mirroring the signal L1 floor — but at a reduced base so the
# book underweights it vs a directive/policy/commitment. Swept parameter; the
# outcome-ledger regression on speech act should eventually set it (or fold it
# into the base entirely). A legacy endorsement (no speech_act) reads as strong.
WEAK_ENDORSEMENT_SCORE = 2
EQUAL_WEIGHT_SCORE = 5

# Holdings below the bottom disclosure bracket ($250K) are excluded.
MIN_HOLDING = 250_000

MAX_HELD_NAMES = 20

# Option B (spec §1 extension, under test): a fresh purchase disclosure in the
# $1M+ brackets grants universe entry at the synthetic base — mirroring the
# endorsement-only rule — while the disclosure is recent, provided his recent
# net flow in the name is positive (buying while net-dumping doesn't qualify).
RECENT_BUY_DAYS = 90
RECENT_BUY_MIN = 1_000_000  # bracket lower bound of a single purchase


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
    recent_buy_entry: bool = False,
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

    # Endorsement entry: endorsed names not already in the held top-20 get the
    # synthetic base — including small holders below the cutoff (e.g. a +$375K
    # net with an L3 convergence). Requiring "not known to hold" perversely
    # ejected names the moment a small buy pushed their net positive.
    for ticker, events in by_ticker.items():
        if ticker in scores or ticker in excluded:
            continue
        endorsements = [
            e
            for e in events
            if e.event_type == "endorsement" and event_instant_ms(e) <= as_of_ms
        ]
        if not endorsements:
            continue
        if not tiered:
            scores[ticker] = EQUAL_WEIGHT_SCORE
        elif any(is_strong_endorsement(e) for e in endorsements):
            scores[ticker] = ENDORSEMENT_ONLY_SCORE
        else:
            scores[ticker] = WEAK_ENDORSEMENT_SCORE

    if recent_buy_entry:
        synth = ENDORSEMENT_ONLY_SCORE if tiered else EQUAL_WEIGHT_SCORE
        cutoff = as_of_ms - RECENT_BUY_DAYS * 24 * 60 * 60 * 1000
        for ticker, events in by_ticker.items():
            if ticker in scores or ticker in excluded:
                continue
            recent_net = 0.0
            big_buy = False
            for e in events:
                if e.event_type not in ("stock_purchase", "stock_sell"):
                    continue
                instant = event_instant_ms(e)
                if not (cutoff <= instant <= as_of_ms):
                    continue
                mid = (e.amount_range_min + e.amount_range_max) / 2
                if e.event_type == "stock_purchase":
                    recent_net += mid
                    if e.amount_range_min >= RECENT_BUY_MIN:
                        big_buy = True
                else:
                    recent_net -= mid
            if big_buy and recent_net > 0:
                scores[ticker] = synth

    return scores


def candidate_tickers(
    by_ticker: dict[str, list[Event]], max_held: int = MAX_HELD_NAMES
) -> set[str]:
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
        # recent_buy_entry=True yields the superset (option B may be on)
        candidates.update(
            universe_asof(
                by_ticker,
                ms,
                max_held=max_held,
                excluded=excluded,
                recent_buy_entry=True,
            ).keys()
        )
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
