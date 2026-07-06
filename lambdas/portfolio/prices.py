"""Price fetch via the Yahoo chart API over urllib — no yfinance/pandas, so it
packages cleanly into a Lambda. Mirrors the endpoint the TS lambdas already use
(lambdas/shared/ticker.ts)."""

import json
import urllib.request

_UA = {"User-Agent": "TrumpPump/1.0"}
_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=1d&interval=1d"


def _fetch_meta(ticker: str) -> dict | None:
    url = _CHART.format(urllib.request.quote(ticker))
    try:
        with urllib.request.urlopen(
            urllib.request.Request(url, headers=_UA), timeout=10
        ) as resp:
            data = json.load(resp)
        return data["chart"]["result"][0]["meta"]
    except Exception:
        return None


def last_price(ticker: str) -> float | None:
    """Most recent price — regular-market price if live, else previous close."""
    meta = _fetch_meta(ticker)
    if not meta:
        return None
    px = meta.get("regularMarketPrice")
    if px is None:
        px = meta.get("previousClose") or meta.get("chartPreviousClose")
    return float(px) if px is not None else None


def last_prices(tickers) -> dict[str, float]:
    out: dict[str, float] = {}
    for t in tickers:
        px = last_price(t)
        if px is not None:
            out[t] = px
    return out
