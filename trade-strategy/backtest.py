"""Event-driven model portfolio backtest (see CLAUDE.md for the full spec).

Daily sim loop:
  1. At each trading day's close, rebuild the universe and target weights from
     everything publicly knowable by then (base tiers x event boosts,
     normalized, capped).
  2. Compare actual vs target per ticker; outside the tolerance band -> order.
  3. Fill orders at the NEXT trading day's open (no lookahead), haircut by the
     ticker's spread class, plus a slippage bump on event-triggered entries.
  4. Track average-cost basis, realized P&L, wash sales (30-day loss deferral),
     and a 20% short-term tax on net realized gains at year/window end.
  5. Mark to market daily; at end_date liquidate on paper and tax unrealized
     gains too, so configs ending long aren't flattered.

Benchmark: buy-and-hold QQQ over the identical window, taxed at long-term
rates on exit, same liquidation convention.

Outputs: outputs/summary.csv (one row per config) and outputs/trades.csv
(full trade log for the default config).

Usage: .venv/bin/python backtest.py
"""

import csv
import os
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta, timezone

import pandas as pd

from signals import Event, SignalMoment, load_events
from universe import (
    excluded_tickers,
    load_annual_holdings,
    merge_events,
    universe_asof,
)

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
PRICES_DIR = os.path.join(DATA_DIR, "prices")
OUT_DIR = os.path.join(os.path.dirname(__file__), "outputs")

BPS = 1e-4


@dataclass
class Config:
    name: str = "default"
    start: str = "2026-05-08"  # first 278-T file_date — earliest knowable trade
    end: str = "2026-07-03"
    initial_capital: float = 20_000.0

    # §3 boost layer
    boost_b: float = 1.0
    decay_days: int = 90
    decay_shape: str = "linear"  # or "exp"
    level_b_scale: dict[int, float] | None = None  # e.g. {1:0.5, 2:0.75, 3:1.0, 4:1.25}
    stack_mode: str = "stack_capped"  # or "reset"
    stack_cap_mult: float = 1.5  # total boost add-on capped at this x boost_b

    # §2 / §4
    tiered: bool = True
    max_weight: float | None = 0.15
    # option B (§1): fresh >=$1M purchase disclosure grants universe entry
    recent_buy_entry: bool = False

    # §5 / §6
    band: float = 0.20
    cash_buffer: float = 0.015
    min_trade_dollars: float = 25.0  # execution hygiene; skip dust orders

    # §7 costs
    spread_liquid_bps: float = 5.0
    spread_thin_bps: float = 20.0
    event_slippage_bps: float = 15.0
    tax_rate: float = 0.20
    qqq_tax_rate: float = 0.15  # long-term, deferred to exit
    wash_sale_days: int = 30
    wash_sale_boost_factor: float = 0.5  # reduced boost after a recent loss sale

    benchmark: str = "QQQ"


@dataclass
class Trade:
    trade_date: str
    ticker: str
    side: str  # buy | sell
    shares: float
    fill_price: float
    dollars: float
    trigger: str  # event | band | universe_exit | initial
    realized_pnl: float = 0.0
    wash_sale: bool = False


@dataclass
class Position:
    shares: float = 0.0
    cost_basis: float = 0.0  # total dollars, average-cost method


@dataclass
class Result:
    config: Config
    strategy_return: float
    benchmark_return: float
    spy_return: float
    max_drawdown: float
    turnover: float
    total_tax: float
    total_spread_cost: float
    trades: list[Trade] = field(default_factory=list)


# --- Data loading ---


def load_prices(tickers: set[str]) -> dict[str, pd.DataFrame]:
    prices = {}
    for t in tickers:
        path = os.path.join(PRICES_DIR, f"{t}.csv")
        if not os.path.exists(path):
            continue
        df = pd.read_csv(path, index_col=0, parse_dates=True)
        prices[t] = df
    return prices


def load_boost_events() -> list[SignalMoment]:
    """Boost-layer inputs (spec §3): every qualifying event on a live-signal
    ticker, so repeat events reset/stack the decay clock. Built by
    build_signals.py; kind is unused here."""
    events = []
    with open(os.path.join(DATA_DIR, "boost_events.csv"), newline="") as f:
        for row in csv.DictReader(f):
            events.append(
                SignalMoment(
                    ticker=row["ticker"],
                    emitted_at=row["emitted_at"],
                    level=int(row["level"]),
                    kind="event",
                )
            )
    return events


# --- Spread classes (§7 / §12) ---
# Hand-maintained: liquid large caps 5 bps/side, small/thin names more.
# Everything in the current universe is a liquid large cap or major ETF except
# the names listed here; extend as thin names enter the universe.
THIN_TICKERS = {"KRUS"}


def spread_bps(ticker: str, cfg: Config) -> float:
    return cfg.spread_thin_bps if ticker in THIN_TICKERS else cfg.spread_liquid_bps


# --- Boost layer (§3) ---


def boost_factor(
    ticker: str,
    moments: list[SignalMoment],
    as_of: date,
    cfg: Config,
    loss_sale_dates: list[date],
) -> float:
    contributions = []
    for m in moments:
        if m.ticker != ticker:
            continue
        m_date = datetime.fromisoformat(m.emitted_at).date()
        days_since = (as_of - m_date).days
        if days_since < 0 or days_since >= cfg.decay_days:
            continue
        b = cfg.boost_b
        if cfg.level_b_scale:
            b *= cfg.level_b_scale.get(m.level, 1.0)
        if cfg.decay_shape == "exp":
            remaining = 0.5 ** (days_since / (cfg.decay_days / 3))
        else:
            remaining = 1 - days_since / cfg.decay_days
        # §6 wash-sale rule: a moment firing within 30 days of a loss sale on
        # this ticker gets a reduced boost so we don't buy the loss right back.
        if any(0 <= (m_date - d).days <= cfg.wash_sale_days for d in loss_sale_dates):
            b *= cfg.wash_sale_boost_factor
        contributions.append((m_date, b * remaining))

    if not contributions:
        return 1.0
    if cfg.stack_mode == "reset":
        # only the most recent event's clock counts
        return 1.0 + max(contributions, key=lambda c: c[0])[1]
    total = min(sum(c[1] for c in contributions), cfg.stack_cap_mult * cfg.boost_b)
    return 1.0 + total


# --- Normalization & caps (§4) ---


def normalize_with_cap(raw: dict[str, float], cap: float | None) -> dict[str, float]:
    total = sum(raw.values())
    if total <= 0:
        return {}
    weights = {t: w / total for t, w in raw.items()}
    if cap is None:
        return weights
    # Iteratively cap and redistribute excess to uncapped names.
    for _ in range(50):
        over = {t for t, w in weights.items() if w > cap + 1e-12}
        if not over:
            break
        excess = sum(weights[t] - cap for t in over)
        for t in over:
            weights[t] = cap
        under_total = sum(w for t, w in weights.items() if t not in over)
        if under_total <= 0:
            break  # everything capped; weights sum < 1, remainder stays cash
        for t in weights:
            if t not in over:
                weights[t] += excess * weights[t] / under_total
    return weights


# --- Sim ---


def end_of_day_ms(d: date) -> int:
    return int(
        datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=timezone.utc).timestamp()
        * 1000
    )


def run_backtest(
    cfg: Config,
    by_ticker: dict[str, list[Event]],
    moments: list[SignalMoment],
    prices: dict[str, pd.DataFrame],
) -> Result:
    start = date.fromisoformat(cfg.start)
    end = date.fromisoformat(cfg.end)
    excluded = excluded_tickers(by_ticker)

    calendar = [
        d.date()
        for d in prices[cfg.benchmark].index
        if start <= d.date() <= end
    ]

    def px(ticker: str, d: date, col: str) -> float | None:
        df = prices.get(ticker)
        if df is None:
            return None
        ts = pd.Timestamp(d)
        if ts in df.index:
            return float(df.loc[ts, col])
        return None

    def last_close(ticker: str, d: date) -> float | None:
        df = prices.get(ticker)
        if df is None:
            return None
        sub = df.loc[: pd.Timestamp(d)]
        if sub.empty:
            return None
        return float(sub["Close"].iloc[-1])

    cash = cfg.initial_capital
    positions: dict[str, Position] = {}
    trades: list[Trade] = []
    equity_curve: list[float] = []
    realized_gains = 0.0  # net, current tax year
    total_tax = 0.0
    total_spread = 0.0
    total_traded = 0.0
    # ticker -> list of (sale_date, deferred_loss) awaiting possible wash-sale rebuy
    recent_loss_sales: dict[str, list[tuple[date, float]]] = {}

    # orders decided at day d close, filled at d+1 open: (ticker, target_dollars, trigger)
    pending: list[tuple[str, float, str]] = []

    def mark_equity(d: date) -> float:
        value = cash
        for t, pos in positions.items():
            c = last_close(t, d)
            if c is not None:
                value += pos.shares * c
        return value

    for i, today in enumerate(calendar):
        # --- 1. Fill orders queued at yesterday's close, at today's open ---
        sells = [o for o in pending if o[1] < positions.get(o[0], Position()).shares * (last_close(o[0], today) or 0)]
        buys = [o for o in pending if o not in sells]
        for order_list in (sells, buys):  # sells first to free cash
            for ticker, target_dollars, trigger in order_list:
                open_px = px(ticker, today, "Open")
                if open_px is None:
                    continue  # no trading today; band will re-trigger
                pos = positions.setdefault(ticker, Position())
                current_dollars = pos.shares * open_px
                delta = target_dollars - current_dollars
                if abs(delta) < cfg.min_trade_dollars:
                    continue

                half_spread = spread_bps(ticker, cfg) * BPS
                if trigger == "event":
                    half_spread += cfg.event_slippage_bps * BPS

                if delta > 0:
                    spend = min(delta, cash)
                    if spend < cfg.min_trade_dollars:
                        continue
                    fill = open_px * (1 + half_spread)
                    shares = spend / fill
                    spread_cost = spend * half_spread / (1 + half_spread)
                    wash = False
                    # wash-sale deferral: rebuy within 30d of a loss sale rolls
                    # the deferred loss into the new basis
                    basis = spend
                    for sale_date, loss in recent_loss_sales.get(ticker, []):
                        if 0 <= (today - sale_date).days <= cfg.wash_sale_days and loss > 0:
                            basis += loss
                            realized_gains += loss  # undo the deducted loss
                            wash = True
                    if wash:
                        recent_loss_sales[ticker] = []
                    pos.shares += shares
                    pos.cost_basis += basis
                    cash -= spend
                    total_spread += spread_cost
                    total_traded += spend
                    trades.append(
                        Trade(today.isoformat(), ticker, "buy", shares, fill, spend, trigger, wash_sale=wash)
                    )
                else:
                    sell_dollars_gross = min(-delta, pos.shares * open_px)
                    shares = sell_dollars_gross / open_px
                    if shares <= 0:
                        continue
                    fill = open_px * (1 - half_spread)
                    proceeds = shares * fill
                    avg_cost = pos.cost_basis / pos.shares if pos.shares else 0
                    pnl = proceeds - avg_cost * shares
                    realized_gains += pnl
                    if pnl < 0:
                        recent_loss_sales.setdefault(ticker, []).append((today, -pnl))
                    pos.cost_basis -= avg_cost * shares
                    pos.shares -= shares
                    if pos.shares < 1e-9:
                        positions.pop(ticker, None)
                    cash += proceeds
                    total_spread += shares * open_px * half_spread
                    total_traded += proceeds
                    trades.append(
                        Trade(today.isoformat(), ticker, "sell", shares, fill, proceeds, trigger, realized_pnl=pnl)
                    )
        pending = []

        # --- 2. Mark to market at close ---
        equity = mark_equity(today)
        equity_curve.append(equity)

        # --- 3. Year-end tax on net realized gains ---
        is_last_day = i == len(calendar) - 1
        year_ends = not is_last_day and calendar[i + 1].year != today.year
        if year_ends and realized_gains > 0:
            tax = realized_gains * cfg.tax_rate
            cash -= tax
            total_tax += tax
            realized_gains = 0.0
        elif year_ends:
            realized_gains = 0.0  # net losses don't carry forward (crude, per spec)

        if is_last_day:
            break

        # --- 4. Compute targets at close; queue orders for tomorrow's open ---
        as_of_ms = end_of_day_ms(today)
        scores = universe_asof(
            by_ticker,
            as_of_ms,
            tiered=cfg.tiered,
            excluded=excluded,
            recent_buy_entry=cfg.recent_buy_entry,
        )
        loss_dates = {
            t: [d for d, _ in sales] for t, sales in recent_loss_sales.items()
        }
        raw = {}
        for t, score in scores.items():
            if last_close(t, today) is None:
                continue  # no price data — can't trade it
            raw[t] = score * boost_factor(t, moments, today, cfg, loss_dates.get(t, []))
        weights = normalize_with_cap(raw, cfg.max_weight)

        investable = equity * (1 - cfg.cash_buffer)
        # tickers with a signal moment since the previous trading day are
        # event entries (market-order semantics, extra slippage)
        prev_day = calendar[i - 1] if i > 0 else today - timedelta(days=1)
        event_tickers = {
            m.ticker
            for m in moments
            if prev_day < datetime.fromisoformat(m.emitted_at).date() <= today
        }

        held = set(positions) | set(weights)
        for t in sorted(held):
            target = weights.get(t, 0.0) * investable
            c = last_close(t, today)
            actual = positions.get(t, Position()).shares * (c or 0)
            if target == 0 and actual > 0:
                pending.append((t, 0.0, "universe_exit"))
            elif actual == 0 and target > 0:
                trigger = "event" if t in event_tickers else "initial"
                pending.append((t, target, trigger))
            elif target > 0 and abs(actual - target) / target > cfg.band:
                trigger = "event" if t in event_tickers else "band"
                pending.append((t, target, trigger))

    # --- End-of-window liquidation convention (§13) ---
    final_equity = equity_curve[-1]
    unrealized = 0.0
    last_day = calendar[-1]
    for t, pos in positions.items():
        c = last_close(t, last_day)
        if c is not None:
            unrealized += pos.shares * c - pos.cost_basis
    final_tax = max(0.0, (realized_gains + unrealized)) * cfg.tax_rate
    total_tax += final_tax
    strategy_final = final_equity - final_tax
    strategy_return = strategy_final / cfg.initial_capital - 1

    # --- Benchmarks: buy-and-hold, taxed long-term at exit ---
    def buy_and_hold_return(symbol: str) -> float:
        entry = px(symbol, calendar[0], "Open")
        exit_ = last_close(symbol, last_day)
        half_spread = cfg.spread_liquid_bps * BPS
        gross = cfg.initial_capital * (exit_ * (1 - half_spread)) / (entry * (1 + half_spread))
        gain = gross - cfg.initial_capital
        final = gross - max(0.0, gain) * cfg.qqq_tax_rate
        return final / cfg.initial_capital - 1

    benchmark_return = buy_and_hold_return(cfg.benchmark)
    spy_return = buy_and_hold_return("SPY")

    # --- Risk metrics ---
    peak, max_dd = equity_curve[0], 0.0
    for v in equity_curve:
        peak = max(peak, v)
        max_dd = max(max_dd, 1 - v / peak)
    avg_equity = sum(equity_curve) / len(equity_curve)
    years = max((last_day - calendar[0]).days / 365.25, 1e-9)
    turnover = total_traded / avg_equity / years  # annualized, both sides

    return Result(
        config=cfg,
        strategy_return=strategy_return,
        benchmark_return=benchmark_return,
        spy_return=spy_return,
        max_drawdown=max_dd,
        turnover=turnover,
        total_tax=total_tax,
        total_spread_cost=total_spread,
        trades=trades,
    )


# --- Outputs (§14) ---


def write_outputs(results: list[Result], trades_config: str) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)

    with open(os.path.join(OUT_DIR, "summary.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            ["config", "strategy_after_tax_return", "qqq_after_tax_return",
             "spy_after_tax_return", "max_drawdown", "annualized_turnover",
             "total_tax", "total_spread_cost", "num_trades"]
        )
        for r in results:
            w.writerow(
                [r.config.name, f"{r.strategy_return:.4f}", f"{r.benchmark_return:.4f}",
                 f"{r.spy_return:.4f}", f"{r.max_drawdown:.4f}", f"{r.turnover:.2f}",
                 f"{r.total_tax:.2f}", f"{r.total_spread_cost:.2f}", len(r.trades)]
            )

    chosen = next(r for r in results if r.config.name == trades_config)
    with open(os.path.join(OUT_DIR, "trades.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "ticker", "side", "shares", "fill_price", "dollars",
                    "trigger", "realized_pnl", "wash_sale"])
        for t in chosen.trades:
            w.writerow([t.trade_date, t.ticker, t.side, f"{t.shares:.4f}",
                        f"{t.fill_price:.2f}", f"{t.dollars:.2f}", t.trigger,
                        f"{t.realized_pnl:.2f}", t.wash_sale])


def main() -> None:
    # Annual 278 holdings seed the universe/net-position math but never the
    # signal-moment archive (a holdings snapshot is not an alertable event).
    # Manual events are reconstructed 2025 news events (see build_signals.py).
    by_ticker = merge_events(
        merge_events(
            load_events(os.path.join(DATA_DIR, "events_raw.csv")),
            load_events(os.path.join(DATA_DIR, "manual_events.csv")),
        ),
        load_annual_holdings(os.path.join(DATA_DIR, "annual_holdings.csv")),
    )
    moments = load_boost_events()
    all_tickers = set(by_ticker) | {"QQQ", "SPY"}
    prices = load_prices(all_tickers)

    # §9 matrix: 24 permutations x {flat, level-scaled} x both windows.
    # Set RECENT_BUY_ENTRY=1 to enable the option-B universe rule on all
    # configs (fresh >=$1M purchase disclosure grants universe entry).
    recent_buy = os.environ.get("RECENT_BUY_ENTRY") == "1"
    level_scale = {1: 0.5, 2: 1.0, 3: 1.5, 4: 2.0}

    perms: list[tuple[str, dict]] = []
    for b in (0.5, 1.0, 1.5):
        for d in (60, 90, 120):
            for tiered in (True, False):
                perms.append(
                    (
                        f"B{b}-D{d}-{'tier' if tiered else 'eq'}",
                        {"boost_b": b, "decay_days": d, "tiered": tiered},
                    )
                )
    for cap, cap_tag in ((0.10, "C10"), (None, "Cnone")):
        for tiered in (True, False):
            perms.append(
                (
                    f"B1.0-D90-{'tier' if tiered else 'eq'}-{cap_tag}",
                    {"max_weight": cap, "tiered": tiered},
                )
            )
    for band in (0.15, 0.25):
        perms.append((f"B1.0-D90-tier-BND{int(band * 100)}", {"band": band}))

    configs = []
    for window_tag, start in (("2026", None), ("ext", "2025-06-16")):
        for tag, kw in perms:
            base = dict(kw, recent_buy_entry=recent_buy)
            if start:
                base["start"] = start
            configs.append(Config(name=f"{window_tag}-{tag}-flat", **base))
            configs.append(
                Config(
                    name=f"{window_tag}-{tag}-lvl",
                    level_b_scale=level_scale,
                    stack_cap_mult=2.0,
                    **base,
                )
            )

    results = []
    for cfg in configs:
        r = run_backtest(cfg, by_ticker, moments, prices)
        results.append(r)
        print(
            f"{cfg.name}: strategy {r.strategy_return:+.2%} | QQQ "
            f"{r.benchmark_return:+.2%} | SPY {r.spy_return:+.2%} | "
            f"{len(r.trades)} trades"
        )

    # Paired readout: level-scaled minus flat, per window.
    by_name = {r.config.name: r for r in results}
    for window_tag in ("2026", "ext"):
        deltas = [
            by_name[f"{window_tag}-{tag}-lvl"].strategy_return
            - by_name[f"{window_tag}-{tag}-flat"].strategy_return
            for tag, _ in perms
        ]
        wins = sum(1 for d in deltas if d > 0)
        print(
            f"\n{window_tag}: level-scaled beats flat in {wins}/{len(deltas)} "
            f"perms | mean delta {sum(deltas) / len(deltas):+.2%}"
        )

    write_outputs(results, trades_config="2026-B1.0-D90-tier-lvl")
    print(f"\nWrote {OUT_DIR}/summary.csv and trades.csv (recent_buy_entry={recent_buy})")


if __name__ == "__main__":
    main()
