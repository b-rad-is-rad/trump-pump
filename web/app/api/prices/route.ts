import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rate-limit";

interface PriceResult {
  price: number;
  change: number;
  changePercent: number;
}

const cache = new Map<string, { data: PriceResult; ts: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function fetchPrices(tickers: string[]): Promise<Record<string, PriceResult>> {
  const results: Record<string, PriceResult> = {};
  const now = Date.now();

  // Split into cached and uncached
  const toFetch: string[] = [];
  for (const ticker of tickers) {
    const cached = cache.get(ticker);
    if (cached && now - cached.ts < CACHE_TTL) {
      results[ticker] = cached.data;
    } else {
      toFetch.push(ticker);
    }
  }

  if (toFetch.length === 0) return results;

  // Fetch uncached tickers from Yahoo Finance
  const fetches = toFetch.map(async (ticker) => {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`;
      const res = await fetch(url, {
        headers: { "User-Agent": "TrumpPump/1.0" },
      });
      if (!res.ok) return;

      const data = (await res.json()) as any;
      const meta = data?.chart?.result?.[0]?.meta;
      if (!meta?.regularMarketPrice) return;

      const price = Number(meta.regularMarketPrice);
      const prevClose = Number(meta.chartPreviousClose ?? meta.previousClose ?? price);
      const change = price - prevClose;
      const changePercent = prevClose !== 0 ? (change / prevClose) * 100 : 0;

      const entry: PriceResult = {
        price: Math.round(price * 100) / 100,
        change: Math.round(change * 100) / 100,
        changePercent: Math.round(changePercent * 100) / 100,
      };

      cache.set(ticker, { data: entry, ts: now });
      results[ticker] = entry;
    } catch {
      // skip failed tickers
    }
  });

  await Promise.all(fetches);
  return results;
}

// GET /api/prices?tickers=DELL,INTC,TMO — public feed. Rate limited and
// CDN-cached so public traffic doesn't hammer the (unofficial) Yahoo endpoint.
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "prices", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;

  const tickersParam = request.nextUrl.searchParams.get("tickers");
  if (!tickersParam) {
    return NextResponse.json({ error: "tickers parameter required" }, { status: 400 });
  }

  const tickers = tickersParam
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 20); // cap at 20 tickers

  const prices = await fetchPrices(tickers);

  return NextResponse.json(prices, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
    },
  });
}
