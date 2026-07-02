const TICKER_REGEX = /^[A-Z]{1,5}$/;

/**
 * Validates a ticker symbol: checks format and verifies it exists on Yahoo Finance.
 * Returns the ticker if valid, or null if invalid.
 */
export async function validateTicker(ticker: string | null): Promise<string | null> {
  if (!ticker) return null;

  const cleaned = ticker.trim().toUpperCase();
  if (!TICKER_REGEX.test(cleaned)) {
    console.log(`Ticker "${ticker}" failed regex validation`);
    return null;
  }

  // Check Yahoo Finance for ticker existence
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleaned)}?range=1d&interval=1d`;
    const response = await fetch(url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) {
      console.log(`Ticker "${cleaned}" not found on Yahoo Finance (${response.status})`);
      return null;
    }
    const data = (await response.json()) as any;
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (price == null) {
      console.log(`Ticker "${cleaned}" returned no price data from Yahoo Finance`);
      return null;
    }
    return cleaned;
  } catch {
    console.log(`Yahoo Finance lookup failed for "${cleaned}"`);
    return null;
  }
}

/**
 * Fetches the first available daily close on or after the given date, looking
 * ahead up to maxDays. Handles weekends/holidays where the exact date has no
 * close. Returns null if no trading day with data exists in the window.
 */
export async function fetchFirstCloseOnOrAfter(
  ticker: string,
  date: string | Date,
  maxDays = 5
): Promise<number | null> {
  try {
    const period1 = Math.floor(new Date(date).getTime() / 1000);
    const period2 = period1 + maxDays * 86400;
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${period1}&period2=${period2}&interval=1d`;
    const response = await fetch(url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as any;
    const closes: Array<number | null> = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
    const first = closes.find((c) => c != null);
    return first != null ? Math.round(first * 100) / 100 : null;
  } catch {
    return null;
  }
}

/**
 * Fetches the stock price for a ticker. If date is provided, fetches historical close price.
 * Otherwise returns current market price.
 */
export async function fetchPrice(ticker: string, date?: string): Promise<number | null> {
  try {
    let url: string;
    if (date) {
      const d = new Date(date);
      const period1 = Math.floor(d.getTime() / 1000);
      const period2 = period1 + 86400;
      url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${period1}&period2=${period2}&interval=1d`;
    } else {
      url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`;
    }

    const response = await fetch(url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as any;
    if (date) {
      const close = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close?.[0];
      return close != null ? Math.round(close * 100) / 100 : null;
    }
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    return price != null ? Math.round(Number(price) * 100) / 100 : null;
  } catch {
    return null;
  }
}
