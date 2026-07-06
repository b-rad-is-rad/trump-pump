// Nightly filler for the outcome ledger (signal_snapshots). For every
// snapshot with a matured-but-unfilled measurement window, fetches the first
// close on or after emitted_at + N days and records it, alongside SPY for the
// same window so signal classes can be graded on excess return. Also
// backfills entry prices the signal-emitter failed to capture at emission.
// Idempotent: only writes columns that are still null, so re-runs are safe.

import { neon } from "@neondatabase/serverless";
import { getSSMParam } from "../../shared/ssm";
import { fetchFirstCloseOnOrAfter } from "../../shared/ticker";

const SSM_PREFIX = "/trump-pump";

// 60d matches SIGNAL_WINDOW_DAYS in the signal-emitter, so the last window
// grades a signal over exactly the period the ranking considered it alive.
const WINDOWS = [1, 7, 30, 60] as const;
type WindowDays = (typeof WINDOWS)[number];

interface SnapshotRow {
  id: number;
  ticker: string;
  emitted_at: string;
  entry_price: number | null;
  spy_entry_price: number | null;
  price_1d: number | null;
  price_7d: number | null;
  price_30d: number | null;
  price_60d: number | null;
  spy_price_1d: number | null;
  spy_price_7d: number | null;
  spy_price_30d: number | null;
  spy_price_60d: number | null;
}

function windowTarget(emittedAt: string, days: number): Date {
  return new Date(new Date(emittedAt).getTime() + days * 24 * 60 * 60 * 1000);
}

// SPY closes get re-requested for every snapshot sharing a date; cache per run.
const spyCache = new Map<string, number | null>();

async function fetchSpyClose(date: Date): Promise<number | null> {
  const key = date.toISOString().split("T")[0];
  if (!spyCache.has(key)) {
    spyCache.set(key, await fetchFirstCloseOnOrAfter("SPY", date));
  }
  return spyCache.get(key) ?? null;
}

export async function handler(): Promise<void> {
  const databaseUrl = await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true);
  if (!databaseUrl) {
    throw new Error("DATABASE_URL not found in SSM");
  }
  const sql = neon(databaseUrl);
  spyCache.clear();

  const rows = (await sql`
    SELECT id, ticker, emitted_at, entry_price, spy_entry_price,
           price_1d, price_7d, price_30d, price_60d,
           spy_price_1d, spy_price_7d, spy_price_30d, spy_price_60d
    FROM signal_snapshots
    WHERE entry_price IS NULL
       OR spy_entry_price IS NULL
       OR (price_1d IS NULL AND emitted_at <= NOW() - INTERVAL '1 day')
       OR (price_7d IS NULL AND emitted_at <= NOW() - INTERVAL '7 days')
       OR (price_30d IS NULL AND emitted_at <= NOW() - INTERVAL '30 days')
       OR (price_60d IS NULL AND emitted_at <= NOW() - INTERVAL '60 days')
    ORDER BY emitted_at
  `) as SnapshotRow[];

  console.log(`${rows.length} snapshot(s) with unfilled windows`);
  const now = Date.now();
  let updated = 0;

  for (const row of rows) {
    // Only the values fetched this run; COALESCE in the UPDATE keeps existing
    // non-null columns untouched.
    let entryPrice: number | null = null;
    let spyEntryPrice: number | null = null;
    const prices: Record<WindowDays, number | null> = { 1: null, 7: null, 30: null, 60: null };
    const spyPrices: Record<WindowDays, number | null> = { 1: null, 7: null, 30: null, 60: null };

    if (row.entry_price == null) {
      entryPrice = await fetchFirstCloseOnOrAfter(row.ticker, new Date(row.emitted_at));
    }
    if (row.spy_entry_price == null) {
      spyEntryPrice = await fetchSpyClose(new Date(row.emitted_at));
    }

    for (const days of WINDOWS) {
      const priceCol = row[`price_${days}d` as keyof SnapshotRow];
      const target = windowTarget(row.emitted_at, days);
      if (priceCol != null || target.getTime() > now) continue;

      prices[days] = await fetchFirstCloseOnOrAfter(row.ticker, target);
      if (row[`spy_price_${days}d` as keyof SnapshotRow] == null) {
        spyPrices[days] = await fetchSpyClose(target);
      }
    }

    const hasUpdate =
      entryPrice != null ||
      spyEntryPrice != null ||
      WINDOWS.some((d) => prices[d] != null || spyPrices[d] != null);
    if (!hasUpdate) {
      console.log(`  #${row.id} ${row.ticker}: no prices available yet`);
      continue;
    }

    await sql`
      UPDATE signal_snapshots SET
        entry_price     = COALESCE(entry_price, ${entryPrice}),
        spy_entry_price = COALESCE(spy_entry_price, ${spyEntryPrice}),
        price_1d        = COALESCE(price_1d, ${prices[1]}),
        price_7d        = COALESCE(price_7d, ${prices[7]}),
        price_30d       = COALESCE(price_30d, ${prices[30]}),
        price_60d       = COALESCE(price_60d, ${prices[60]}),
        spy_price_1d    = COALESCE(spy_price_1d, ${spyPrices[1]}),
        spy_price_7d    = COALESCE(spy_price_7d, ${spyPrices[7]}),
        spy_price_30d   = COALESCE(spy_price_30d, ${spyPrices[30]}),
        spy_price_60d   = COALESCE(spy_price_60d, ${spyPrices[60]})
      WHERE id = ${row.id}
    `;
    updated++;
    console.log(
      `  #${row.id} ${row.ticker}: filled ${WINDOWS.filter((d) => prices[d] != null)
        .map((d) => `+${d}d`)
        .join(", ") || "entry"}`
    );
  }

  console.log(`Outcome fill complete. Updated ${updated}/${rows.length} snapshot(s).`);
}
