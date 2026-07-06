# Trump Portfolio Strategy — Design Spec

Rules-based model portfolio for trump-pump.lol. Event-driven weighting over a universe of Trump-linked tickers, executed in a personal Robinhood account (~$20K initial). This doc captures settled design decisions; implementation target is a backtest engine first, live execution tooling second.

## 1. Universe Construction

- **Held names:** Trump's top ~20 stock holdings by disclosed size, sourced from federal financial disclosures (278-T transactions and annual 278 holdings schedules).
- **Endorsement-only names:** Tickers Trump has publicly endorsed that are not in the held top-20 (e.g., $C at time of endorsement, or a small sub-cutoff holding like PLTR). These enter the universe with a synthetic base score (see §2). (Amended July 2026: originally "not known to hold," which perversely ejected endorsed names the moment a small buy pushed their net positive — the strategy sold PLTR on its L3 upgrade.)
- Universe membership changes only when a new disclosure drops or a new endorsement occurs. Mechanical rule, no discretion.
- **Exclusions (settled July 2026):**
  - **ETFs and index/bond funds** — money parked in SPY/VOO/etc. carries no stock-selection signal.
  - **DJT** — his own company; ownership, not a trade signal, and it would dwarf the tiers.
  - **OBDC** (Blue Owl Capital Corp BDC) — credit vehicle, same reasoning as funds.
  - Fund detection is description-based (ETF/iShares/SPDR/Vanguard/Invesco/Select Sector) plus a hand-maintained ticker list; extend the list as new fund names enter disclosures.

## 2. Base Weights (Tiered Scores)

Raw scores assigned by disclosed holding size. Tiers MUST align to the fixed federal disclosure brackets ($250K–$500K, $500K–$1M, $1M–$5M, $5M–$25M, ...), never mid-bracket cutoffs:

| Disclosed holding | Base score |
|---|---|
| $5M+ | 8 |
| $1M–$5M | 5 |
| Under $1M | 3 |
| Endorsement-only (no known holding) | 3 (or 2 — sweep) |

- Scores are arbitrary points; only ratios matter. Normalization (§4) converts to percentages.
- Holdings below the bottom bracket: excluded from universe (decide once, apply mechanically).
- Tier assignments update only on new filings (~annually) — near-zero turnover from this layer.
- **Alternative to test:** pure equal weight (all bases = 5). Prior: tiering is second-order vs. the boost layer. If equal weight performs comparably in backtest, prefer it for simplicity/defensibility.

## 3. Event Boost Layer

Multiplicative boost on base score when a qualifying event fires on a ticker (events = the L1–L4 convergence signals from trump-pump.lol):

```
boost(t) = 1 + B × (days_remaining / DECAY_DAYS)
raw_weight(t) = base(t) × boost(t)
```

- **B** = max boost magnitude. Starting point: 1.0 (doubles weight on event day). Sweep parameter.
- **DECAY_DAYS** = 90 default. Sweep 30 / 60 / 90.
- Linear decay by default; exponential decay is a variant worth one test run.
- **Repeat events on same ticker:** reset the decay clock, OR stack with a cap (two events in a week must not quadruple a name). Implement cap-on-stack; make behavior configurable.
- Optionally scale B by event level (L1–L4) — an L4 convergence event could carry a larger B than an L1. Sweep flat-B vs level-scaled-B.

## 4. Normalization & Caps

1. Compute raw_weight for all tickers.
2. Divide each by the sum → target percentage weights summing to 100%.
3. Apply per-ticker max weight cap of 10–15% post-normalization (sweep). Redistribute excess proportionally to uncapped names, re-check cap, iterate.

Note the intended mechanic: boosting one name proportionally de-weights all others via normalization; decay reverses it. This drift is expected and slow.

## 5. Rebalancing — Tolerance Bands (no fixed calendar)

- Recompute target weights **daily** (pure math, no trading).
- Trade a position only when |actual − target| / target > **BAND** (relative band). Default 20%, sweep 15–25%.
- Events blow through the band → event-triggered trades happen naturally same-day. No separate event-rebalance rule needed.
- Decay drift accumulates slowly → band triggers a trim every few weeks per boosted name at most.
- This replaces the earlier "rebalance every 2 vs 4 weeks" question entirely.

## 6. Execution Rules (Robinhood, live)

- Fractional shares available; average position ~$800–1,000 on $20K across 20+ names.
- **Limit orders at/near midpoint** for all calendar/band trades — captures back ~half the spread. Market orders acceptable only for time-sensitive event entries (accept worse fills, model it).
- **Cash buffer of 1–2%** so event-day buys don't force same-day sells across the book. Buy the boosted name from cash; let bands sell down overweights over subsequent days.
- **Wash-sale avoidance rule:** if a ticker was sold at a loss within the last 30 days, an event re-trigger on that ticker applies a reduced boost or a delayed entry. Configurable; must be in both live logic and backtest.

## 7. Cost Model (backtest MUST include all of these)

- **Spreads:** 5 bps per side for liquid large caps; 15–25 bps per side for small/thin names; classify each ticker once by observed typical spread. Additional slippage bump on event-day entries (spreads widen exactly when the signal fires) — e.g., +10–20 bps on event trades. 
- **Taxes:** 20% effective rate applied to net realized gains annually. All gains are short-term by construction.
- **Wash sales:** flag losses where the same ticker is re-bought within 30 days; defer the loss (roll into new cost basis) rather than deducting it in-period. Crude implementation acceptable.
- **Ignore:** commissions (none), SEC/FINRA sell fees (sub-bp).

## 8. Benchmark & Success Criterion

The bar is NOT "positive after-tax return." It is:

> **After-tax, after-cost strategy return must beat after-tax buy-and-hold QQQ over the same period.**

- QQQ benchmark: model as buy-and-hold with tax deferred to exit at long-term rates (materially lower effective drag than the strategy's annual short-term 20%).
- Rough hurdle: if QQQ does 10% gross, the strategy likely needs ~13–14% gross to tie after-tax, more to justify concentration risk and effort.
- Output both equity curves and risk-adjusted metrics (Sharpe, max drawdown, turnover, total tax paid, total spread paid).

## 9. Parameter Sweeps (priority order)

1. **DECAY_DAYS** (30/60/90) and **B** (0.5/1.0/1.5) — expected to matter most.
2. Flat-B vs L-level-scaled B.
3. Tiered bases (8/5/3) vs equal weight.
4. Per-ticker cap (10% / 15% / none).
5. Band width (15% / 20% / 25%) — expected second-order.
6. Linear vs exponential decay.

## 10. Variant to Test (stretch)

**Event-only portfolio:** neutral state = cash or QQQ; hold ONLY names with live boosts, sized by boost magnitude. Higher turnover, more concentrated. Compare against the base strategy — if backtests show alpha lives entirely in boost windows and the resting equal-weight basket just tracks the market, this variant is the natural evolution.

## 11. Known Data Issues

- Disclosure position sizes are wide ranges, filed ~annually, potentially very stale. This is why bases are coarse tiers, not proportional weights.
- Event history for backtesting must come from the trump-pump.lol L1–L4 signal archive; backtest quality is bounded by how far back and how consistently events were logged.

## 12. Data Sourcing

- **Prices:** daily OHLC via **yfinance** for all universe tickers + QQQ, dumped to CSVs once and cached locally. No API key needed. Fallbacks if yfinance breaks: Stooq CSVs, or Alpha Vantage / Tiingo free tiers.
- **Fill price convention:** trades execute at **next-day open** after a signal (event or band trigger). Never same-day open (lookahead bias). Apply consistently everywhere.
- **Spreads:** do NOT source historical bid-ask data. Use a hand-maintained lookup table `ticker → spread class` (liquid = 5 bps/side, thin = 15–25 bps/side), classified once by eyeballing each ticker's live quote during market hours. Applied as a constant haircut on every simulated fill, plus the event-day slippage bump from §7.
- **Events:** from the trump-pump.lol L1–L4 archive — date, ticker, level. This is the binding constraint on backtest length.

## 13. Backtest Window & Validation

- `start_date` / `end_date` are config inputs; the sim filters prices and events to the window.
- **Training window: 2025 full year.** All parameter tuning/sweeping happens here only.
- **Validation window: 2026 YTD.** Run the chosen config ONCE on this window as out-of-sample confirmation. Do not iterate on parameters based on 2026 results — doing so converts the validation set into training data and invalidates it.
- **End-of-window handling:** mark open positions to market at `end_date` and apply the 20% tax to unrealized gains as if liquidated, so configs ending with large unrealized gains aren't flattered relative to ones that realized them.
- QQQ benchmark computed over the identical window with the same liquidation convention.

## 14. Script Outputs (keep minimal)

1. **`summary.csv`** — one row per config: config name, strategy after-tax return, QQQ after-tax return, max drawdown. This is the decision output.
2. **`trades.csv`** — for the winning (or single default) config only: date, ticker, side, size, fill price, trigger reason (event / band), realized P&L, wash-sale flag. Sanity-check output.

No daily-weights dumps, no plots, no Sharpe in v1. All summary metrics fall out of the daily sim loop (portfolio value series → return and drawdown; trade log → tax and spread totals); they are end-of-run arithmetic, not subsystems. Add diagnostics only when a summary number looks wrong.

Initial run: single config (B=1.0, decay=90, band=20%, tiered bases, 15% cap). Only proceed to the §9 sweep if this is in the neighborhood of beating after-tax QQQ. When sweeping, keep the grid small and distrust isolated winners (overfitting risk is high given short event history).
