// Shared signal math so the signal-emitter Lambda and the net-position
// backfill script compute Trump's net position identically.

export interface TradeEventLike {
  event_type: string;
  event_details: {
    amount_range_min?: number | string;
    amount_range_max?: number | string;
  };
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
