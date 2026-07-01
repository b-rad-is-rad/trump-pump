// Shared signal math so the signal-emitter Lambda and the net-position
// backfill script compute Trump's net position identically.

export interface TradeEventLike {
  event_type: string;
  event_details: {
    amount_range_min?: number | string;
    amount_range_max?: number | string;
  };
}

// Short dollar label for a single bound, e.g. 1_000_000 -> "$1M", 250_000 -> "$250K".
function shortDollars(n: number): string {
  const v = Math.max(0, n);
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `$${m % 1 === 0 ? m : m.toFixed(1)}M`;
  }
  return `$${Math.round(v / 1_000)}K`;
}

// Format a disclosed 278-T amount range, e.g. (1_000_001, 5_000_000) -> "$1M–$5M".
// The lower bound is disclosed as base+1 (e.g. 1_000_001), so drop the +1 for a
// clean label. Used for per-trade display in both the disclosure email and the
// web card so they never diverge.
export function formatTradeRange(min: number, max: number): string {
  return `${shortDollars(min - 1)}–${shortDollars(max)}`;
}

// Trump's net position for a ticker: sum of purchase midpoints minus sale
// midpoints across all disclosed trades, rounded to whole dollars.
// Positive = net buyer, negative = net seller.
export function calculateNetPosition(events: TradeEventLike[]): number {
  let net = 0;
  for (const e of events) {
    const min = Number(e.event_details.amount_range_min ?? 0);
    const max = Number(e.event_details.amount_range_max ?? 0);
    const avg = (min + max) / 2;

    if (e.event_type === "stock_purchase") {
      net += avg;
    } else if (e.event_type === "stock_sell") {
      net -= avg;
    }
  }
  return Math.round(net);
}
