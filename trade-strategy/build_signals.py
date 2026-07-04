"""Replay events_raw.csv into the signal-moment archive the backtest consumes.

Writes data/signal_moments.csv: emitted_at, ticker, level, kind — one row per
alertable moment (new signal or level upgrade), matching the reconstruction in
scripts/backfill-signal-snapshots.ts.

Usage: .venv/bin/python build_signals.py
"""

import csv
import os

from signals import load_events, replay_ticker

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")


def main() -> None:
    by_ticker = load_events(os.path.join(DATA_DIR, "events_raw.csv"))

    moments = []
    for ticker, events in sorted(by_ticker.items()):
        moments.extend(replay_ticker(ticker, events))
    moments.sort(key=lambda m: (m.emitted_at, m.ticker))

    out_path = os.path.join(DATA_DIR, "signal_moments.csv")
    with open(out_path, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["emitted_at", "ticker", "level", "kind"])
        for m in moments:
            writer.writerow([m.emitted_at, m.ticker, m.level, m.kind])

    by_level: dict[int, int] = {}
    for m in moments:
        by_level[m.level] = by_level.get(m.level, 0) + 1
    print(f"Wrote {len(moments)} moments to {out_path}")
    print(f"By level: {dict(sorted(by_level.items()))}")
    if moments:
        print(f"Range: {moments[0].emitted_at} .. {moments[-1].emitted_at}")


if __name__ == "__main__":
    main()
