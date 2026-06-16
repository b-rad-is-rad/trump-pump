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
