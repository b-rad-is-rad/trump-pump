"""Download and cache daily OHLC for all universe candidates + benchmark.

One CSV per ticker under data/prices/ (Date, Open, High, Low, Close, Volume).
Cached: existing files are skipped unless --refresh is passed. Tickers that
yfinance can't resolve are logged and skipped — the backtest excludes any
universe name without price data.

Usage: .venv/bin/python fetch_prices.py [--refresh]
"""

import os
import sys

import yfinance as yf

from signals import load_events
from universe import candidate_tickers, load_annual_holdings, merge_events

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
PRICES_DIR = os.path.join(DATA_DIR, "prices")

START = "2025-01-01"
BENCHMARKS = ["QQQ", "SPY"]


def main() -> None:
    refresh = "--refresh" in sys.argv
    os.makedirs(PRICES_DIR, exist_ok=True)

    by_ticker = merge_events(
        merge_events(
            load_events(os.path.join(DATA_DIR, "events_raw.csv")),
            load_events(os.path.join(DATA_DIR, "manual_events.csv")),
        ),
        load_annual_holdings(os.path.join(DATA_DIR, "annual_holdings.csv")),
    )
    # fetch the top-30 superset so wider-universe configs have prices
    tickers = sorted(candidate_tickers(by_ticker, max_held=30) | set(BENCHMARKS))
    print(f"{len(tickers)} candidate tickers")

    fetched, cached, failed = 0, 0, []
    for ticker in tickers:
        path = os.path.join(PRICES_DIR, f"{ticker}.csv")
        if os.path.exists(path) and not refresh:
            cached += 1
            continue
        try:
            df = yf.download(
                ticker, start=START, auto_adjust=True, progress=False
            )
        except Exception as err:
            print(f"  {ticker}: download error: {err}")
            failed.append(ticker)
            continue
        if df is None or df.empty:
            print(f"  {ticker}: no data")
            failed.append(ticker)
            continue
        if hasattr(df.columns, "levels"):  # flatten yfinance MultiIndex columns
            df.columns = df.columns.get_level_values(0)
        df = df[["Open", "High", "Low", "Close", "Volume"]]
        df.to_csv(path)
        fetched += 1

    print(f"Fetched {fetched}, cached {cached}, failed {len(failed)}")
    if failed:
        print(f"Failed tickers: {', '.join(failed)}")


if __name__ == "__main__":
    main()
