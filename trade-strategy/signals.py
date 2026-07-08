"""Python port of the signal-emitter level algorithm (outcome-ledger branch).

Must stay semantically identical to lambdas/signal-emitter/src/handler.ts:
- event_instant(): when an event became publicly knowable (trades use
  file_date, posts use posted_at, everything else event_date at UTC midnight).
- compute_level(): the L0-L4 flag ladder including the catalyst +1 bump.
- determine_level(events, as_of_ms): windowed decay (SIGNAL_WINDOW_DAYS) with
  an all-time floor of L1, replayable at any historical instant.
- replay_ticker(): the alertable-moment reconstruction from
  scripts/backfill-signal-snapshots.ts (new signals and level upgrades).
"""

from dataclasses import dataclass
from datetime import datetime, timezone

SIGNAL_WINDOW_DAYS = 60


@dataclass
class Event:
    ticker: str
    event_type: str
    event_date: str
    file_date: str | None = None
    posted_at: str | None = None
    amount_range_min: float = 0.0
    amount_range_max: float = 0.0
    description: str | None = None
    speech_act: str | None = None
    conviction: int | None = None


# Speech acts that carry a tradeable directive, a concrete policy action, or a
# firm forward commitment. Mirrors STRONG_SPEECH_ACTS in the signal-emitter.
STRONG_SPEECH_ACTS = {"directive", "policy_action", "commitment"}

# Spec §3: the boost layer's decay clock is anchored by a qualifying EVENT —
# news-type events and purchase disclosures, never sells. Single source of
# truth (build_signals and strategy both import this).
QUALIFYING_TYPES = {"endorsement", "visit", "macro_bullish", "catalyst", "stock_purchase"}


def is_strong_endorsement(e: Event) -> bool:
    """Whether an endorsement's speech act historically moves the stock — a
    directive, a concrete policy action, or a firm commitment. Vague praise and
    credit-taking are weak. Mirrors isStrongEndorsement in the signal-emitter.

    Newer events carry speech_act; if absent, fall back to conviction (>= 2 is
    strong). Legacy events predate both — treated as strong to preserve prior
    behavior until re-scored.
    """
    if isinstance(e.speech_act, str):
        return e.speech_act in STRONG_SPEECH_ACTS
    if e.conviction is not None and e.conviction > 0:
        return e.conviction >= 2
    return True


def _parse_iso_ms(s: str) -> int:
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


def event_instant(e: Event) -> str:
    """ISO instant when the event became publicly knowable."""
    if e.event_type in ("stock_purchase", "stock_sell"):
        if e.file_date and len(e.file_date) >= 10:
            return f"{e.file_date[:10]}T00:00:00+00:00"
    if e.posted_at and len(e.posted_at) > 10:
        return e.posted_at.replace("Z", "+00:00")
    return f"{e.event_date}T00:00:00+00:00"


def event_instant_ms(e: Event) -> int:
    return _parse_iso_ms(event_instant(e))


def event_happened_ms(e: Event) -> int:
    """When the action itself occurred (transaction date for trades, post time
    for posts) — as opposed to when it became publicly knowable. Convergence
    is judged on this clock; alerting/decay stay on the knowable clock."""
    if e.posted_at and len(e.posted_at) > 10:
        return _parse_iso_ms(e.posted_at.replace("Z", "+00:00"))
    return _parse_iso_ms(f"{e.event_date}T00:00:00+00:00")


def net_position(events: list[Event]) -> float:
    """Sum of purchase midpoints minus sale midpoints (shared/signals.ts)."""
    net = 0.0
    for e in events:
        avg = (e.amount_range_min + e.amount_range_max) / 2
        if e.event_type == "stock_purchase":
            net += avg
        elif e.event_type == "stock_sell":
            net -= avg
    return round(net)


def compute_level(
    has_buy: bool,
    has_trades: bool,
    has_endorsement: bool,
    multiple_endorsements: bool,
    has_visit: bool,
    has_macro: bool,
    has_catalyst: bool,
) -> int:
    if has_buy and has_endorsement and has_visit:
        level = 4
    elif has_buy and has_endorsement:
        level = 3
    elif has_buy and has_visit:
        level = 3
    elif multiple_endorsements and has_visit:
        level = 3
    elif has_endorsement and has_visit:
        level = 2
    elif multiple_endorsements:
        level = 2
    elif has_buy:
        level = 1
    elif has_trades:
        level = 1
    elif has_endorsement:
        level = 1
    elif has_visit:
        level = 1
    elif has_macro:
        level = 1
    else:
        level = 0

    if has_catalyst and level > 0:
        level = min(4, level + 1)

    return level


def _flags(events: list[Event], strong_only: bool = False) -> dict:
    endorsements = [e for e in events if e.event_type == "endorsement"]
    if strong_only:
        endorsements = [e for e in endorsements if is_strong_endorsement(e)]
    trades = [e for e in events if e.event_type in ("stock_purchase", "stock_sell")]
    return {
        "has_buy": net_position(trades) > 0,
        "has_trades": len(trades) > 0,
        "has_endorsement": len(endorsements) > 0,
        "multiple_endorsements": len(endorsements) > 1,
        "has_visit": any(e.event_type == "visit" for e in events),
        "has_macro": any(e.event_type == "macro_bullish" for e in events),
        "has_catalyst": any(e.event_type == "catalyst" for e in events),
    }


def determine_level(events: list[Event], as_of_ms: int) -> int:
    """Signal level at as_of_ms, counting only events knowable by then.

    Levels 2+ require events inside the trailing SIGNAL_WINDOW_DAYS window on
    the knowable clock — plus REVIVED events: ones that aged out of that
    window but HAPPENED within SIGNAL_WINDOW_DAYS of a still-active event's
    happened date. Convergence is about his actions relating to each other,
    not to his filing dates (e.g. buy Feb 10 + endorse Feb 19, disclosed
    May 8, is convergence on disclosure day even though the endorsement is
    stale on the knowable clock by then). Tickers with any older history keep
    an all-time floor of L1.
    """
    window_ms = SIGNAL_WINDOW_DAYS * 24 * 60 * 60 * 1000
    knowable = [e for e in events if event_instant_ms(e) <= as_of_ms]
    if not knowable:
        return 0

    cutoff = as_of_ms - window_ms
    active = [e for e in knowable if event_instant_ms(e) >= cutoff]
    active_happened = [event_happened_ms(e) for e in active]
    revived = [
        e
        for e in knowable
        if event_instant_ms(e) < cutoff
        and any(abs(event_happened_ms(e) - h) <= window_ms for h in active_happened)
    ]

    # Only STRONG endorsements escalate the active level (directive/policy/
    # commitment); weak praise still holds the all-time L1 floor but never drives
    # L2+ or convergence on its own. Mirrors the signal-emitter's countedStrong
    # split: active uses strong-only, the floor uses all endorsements.
    active_level = compute_level(**_flags(active + revived, strong_only=True))
    all_time_level = compute_level(**_flags(knowable))
    return max(active_level, min(all_time_level, 1))


@dataclass
class SignalMoment:
    ticker: str
    emitted_at: str  # ISO instant
    level: int
    kind: str  # "new" | "upgrade"


def replay_ticker(ticker: str, events: list[Event]) -> list[SignalMoment]:
    """Reconstruct alertable moments: first signal and level upgrades."""
    moments: list[SignalMoment] = []
    instants = sorted({event_instant(e) for e in events})

    for instant in instants:
        t_ms = _parse_iso_ms(instant)
        before = determine_level(events, t_ms - 1)
        after = determine_level(events, t_ms)
        if after <= before:
            continue
        moments.append(
            SignalMoment(
                ticker=ticker,
                emitted_at=instant,
                level=after,
                kind="new" if before == 0 else "upgrade",
            )
        )

    return moments


def load_events(csv_path: str) -> dict[str, list[Event]]:
    """Load export_events.py output grouped by ticker."""
    import csv as _csv

    by_ticker: dict[str, list[Event]] = {}
    with open(csv_path, newline="") as f:
        for row in _csv.DictReader(f):
            e = Event(
                ticker=row["ticker"],
                event_type=row["event_type"],
                event_date=row["event_date"],
                file_date=row["file_date"] or None,
                posted_at=row["posted_at"] or None,
                amount_range_min=float(row["amount_range_min"] or 0),
                amount_range_max=float(row["amount_range_max"] or 0),
                description=row.get("description") or None,
                speech_act=row.get("speech_act") or None,
                conviction=int(row["conviction"]) if row.get("conviction") else None,
            )
            by_ticker.setdefault(e.ticker, []).append(e)
    return by_ticker
