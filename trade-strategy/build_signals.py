"""Replay events into the signal-moment archive the backtest consumes.

Inputs: data/events_raw.csv (the prod events table export) merged with
data/manual_events.csv (hand-curated 2025 events the news-scanner would have
caught had it been running then — backtest-local, not in prod).

Writes data/signal_moments.csv: emitted_at, ticker, level, kind — one row per
alertable moment (new signal or level upgrade), matching the reconstruction in
scripts/backfill-signal-snapshots.ts.

Usage: .venv/bin/python build_signals.py
"""

import csv
import os

from signals import determine_level, event_instant, load_events, replay_ticker
from signals import _parse_iso_ms as parse_iso_ms
from universe import merge_events

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")

# Spec §3: the boost layer fires on each qualifying EVENT (repeat events
# reset/stack the decay clock), not only on alertable new/upgrade moments.
# Qualifying = news-type events and purchase disclosures — never sells — on a
# ticker whose signal level is >= 1 once the event lands.
QUALIFYING_TYPES = {"endorsement", "visit", "macro_bullish", "catalyst", "stock_purchase"}


def boost_events(ticker, events):
    rows = []
    instants = sorted(
        {event_instant(e) for e in events if e.event_type in QUALIFYING_TYPES}
    )
    for instant in instants:
        level = determine_level(events, parse_iso_ms(instant))
        if level >= 1:
            rows.append((instant, ticker, level))
    return rows


def main() -> None:
    by_ticker = merge_events(
        load_events(os.path.join(DATA_DIR, "events_raw.csv")),
        load_events(os.path.join(DATA_DIR, "manual_events.csv")),
    )

    moments = []
    boosts = []
    for ticker, events in sorted(by_ticker.items()):
        moments.extend(replay_ticker(ticker, events))
        boosts.extend(boost_events(ticker, events))
    moments.sort(key=lambda m: (m.emitted_at, m.ticker))
    boosts.sort()

    out_path = os.path.join(DATA_DIR, "signal_moments.csv")
    with open(out_path, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["emitted_at", "ticker", "level", "kind"])
        for m in moments:
            writer.writerow([m.emitted_at, m.ticker, m.level, m.kind])

    boost_path = os.path.join(DATA_DIR, "boost_events.csv")
    with open(boost_path, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["emitted_at", "ticker", "level"])
        writer.writerows(boosts)

    by_level: dict[int, int] = {}
    for m in moments:
        by_level[m.level] = by_level.get(m.level, 0) + 1
    print(f"Wrote {len(moments)} moments to {out_path}")
    print(f"By level: {dict(sorted(by_level.items()))}")
    if moments:
        print(f"Range: {moments[0].emitted_at} .. {moments[-1].emitted_at}")
    print(f"Wrote {len(boosts)} boost events to {boost_path}")


if __name__ == "__main__":
    main()
