"""Pandas-free strategy core: the config, boost layer, and normalization math
shared by the backtest (backtest.py), the live CLI (live.py), and the phase-2
Lambdas. Kept dependency-light (stdlib only) so it packages into a Lambda
without pandas/yfinance.

The signal-level algorithm lives in signals.py and the universe construction in
universe.py — both are already stdlib-only. This module holds everything else
the weighting needs.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timezone

from signals import SignalMoment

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
    max_held: int = 20  # top-N held names in the universe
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


# The chosen live strategy (v1), locked July 2026. Single source of truth for
# the config the CLI and Lambdas all run — versioned so any parameter change is
# an explicit, disclosed bump (see README "Phase 2 scope").
LIVE_CONFIG = Config(
    name="live-v1",
    level_b_scale={1: 0.5, 2: 1.0, 3: 1.5, 4: 2.0},
    stack_mode="reset",
)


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


def end_of_day_ms(d: date) -> int:
    return int(
        datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=timezone.utc).timestamp()
        * 1000
    )
