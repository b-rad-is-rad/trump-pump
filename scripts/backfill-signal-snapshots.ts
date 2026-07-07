// Create the outcome ledger (signal_snapshots) and backfill reconstructed
// history.
//
// 1. Creates the signal_snapshots table and indexes if missing (idempotent DDL).
// 2. Replays every ticker's event history through determineSignalLevel to
//    reconstruct each alertable moment (first signal, level upgrades) as it
//    would have fired under today's rules, keyed on when each event became
//    publicly knowable. Rows are marked reconstructed = TRUE and kept separate
//    from live-tracked rows in any scorecard.
// 3. Entry prices use the first close on/after the reconstructed emission;
//    forward windows are left null for the nightly outcome-tracker to fill.
//
// Idempotent: deletes and re-inserts only reconstructed rows; live rows are
// never touched.
//
// Usage (from repo root):
//   npm run backfill:signal-snapshots            # uses prod DB from SSM
//   DATABASE_URL=... npm run backfill:signal-snapshots   # explicit DB override
//   npm run backfill:signal-snapshots -- --dry-run       # compute only, no writes
//
// Requires AWS credentials (DynamoDB + SSM read).

import { neon } from "@neondatabase/serverless";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { getSSMParam } from "../lambdas/shared/ssm";
import { fetchFirstCloseOnOrAfter } from "../lambdas/shared/ticker";
import {
  determineSignalLevel,
  eventInstant,
  type EventRecord,
} from "../lambdas/signal-emitter/src/handler";

const SSM_PREFIX = "/trump-pump";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";
const DRY_RUN = process.argv.includes("--dry-run");

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const DDL = [
  `CREATE TABLE IF NOT EXISTS signal_snapshots (
    id SERIAL PRIMARY KEY,
    ticker VARCHAR(10) NOT NULL,
    level INTEGER NOT NULL,
    trigger VARCHAR(50) NOT NULL,
    kind VARCHAR(10) NOT NULL,
    reconstructed BOOLEAN NOT NULL DEFAULT FALSE,
    emitted_at TIMESTAMPTZ NOT NULL,
    source_event_keys TEXT,
    entry_price DOUBLE PRECISION,
    spy_entry_price DOUBLE PRECISION,
    price_1d DOUBLE PRECISION,
    price_7d DOUBLE PRECISION,
    price_30d DOUBLE PRECISION,
    price_60d DOUBLE PRECISION,
    spy_price_1d DOUBLE PRECISION,
    spy_price_7d DOUBLE PRECISION,
    spy_price_30d DOUBLE PRECISION,
    spy_price_60d DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_snapshots_ticker ON signal_snapshots (ticker)`,
  `CREATE INDEX IF NOT EXISTS idx_snapshots_emitted_at ON signal_snapshots (emitted_at)`,
  // Speech act + conviction of the endorsement that drove the signal, so the
  // outcome ledger can regress forward return on speech act. Additive/nullable;
  // rows predating the feature (and reconstructed rows) stay null.
  `ALTER TABLE signal_snapshots ADD COLUMN IF NOT EXISTS speech_act TEXT`,
  `ALTER TABLE signal_snapshots ADD COLUMN IF NOT EXISTS conviction SMALLINT`,
];

interface ReconstructedSnapshot {
  ticker: string;
  level: number;
  trigger: string;
  kind: "new" | "upgrade";
  emittedAt: string;
  sourceEventKeys: string[];
}

async function getEventsByTicker(): Promise<Map<string, EventRecord[]>> {
  const byTicker = new Map<string, EventRecord[]>();
  let lastKey: Record<string, unknown> | undefined;

  do {
    const result = await ddb.send(
      new ScanCommand({
        TableName: EVENTS_TABLE,
        ExclusiveStartKey: lastKey,
      })
    );
    for (const item of result.Items ?? []) {
      const event = item as unknown as EventRecord;
      if (event.ticker === "_META") continue;
      if (!byTicker.has(event.ticker)) byTicker.set(event.ticker, []);
      byTicker.get(event.ticker)!.push(event);
    }
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);

  return byTicker;
}

// Replay the ticker's history: at each moment an event became publicly
// knowable, compare the level immediately after against the (decayed) level
// immediately before. New signals and upgrades are the alertable moments.
function replayTicker(ticker: string, events: EventRecord[]): ReconstructedSnapshot[] {
  const snapshots: ReconstructedSnapshot[] = [];
  const instants = [...new Set(events.map(eventInstant))].sort();

  for (const instant of instants) {
    const tMs = new Date(instant).getTime();
    const before = determineSignalLevel(events, tMs - 1)?.level ?? 0;
    const after = determineSignalLevel(events, tMs);
    if (!after || after.level <= before) continue;

    snapshots.push({
      ticker,
      level: after.level,
      trigger: after.trigger,
      kind: before === 0 ? "new" : "upgrade",
      emittedAt: instant,
      sourceEventKeys: after.sourceEventKeys,
    });
  }

  return snapshots;
}

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL ||
    (await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true));
  if (!databaseUrl) {
    throw new Error("No DATABASE_URL (set env or SSM /trump-pump/neon-database-url)");
  }

  const sql = neon(databaseUrl);

  if (DRY_RUN) {
    console.log("Dry run: skipping DDL and writes.");
  } else {
    console.log("Ensuring signal_snapshots table and indexes exist...");
    for (const stmt of DDL) {
      await sql.query(stmt);
    }
  }

  console.log("Loading events from DynamoDB...");
  const byTicker = await getEventsByTicker();
  console.log(`${byTicker.size} ticker(s) with events`);

  const all: ReconstructedSnapshot[] = [];
  for (const [ticker, events] of byTicker) {
    const snapshots = replayTicker(ticker, events);
    for (const s of snapshots) {
      console.log(`  ${s.ticker} ${s.emittedAt} L${s.level} (${s.kind}, ${s.trigger})`);
    }
    all.push(...snapshots);
  }
  console.log(`${all.length} reconstructed alertable moment(s)`);

  if (DRY_RUN) {
    console.log("Dry run complete.");
    return;
  }

  console.log("Replacing previously reconstructed rows...");
  await sql`DELETE FROM signal_snapshots WHERE reconstructed = TRUE`;

  // SPY closes repeat across snapshots on the same date; cache per date.
  const spyCache = new Map<string, number | null>();
  let inserted = 0;
  for (const s of all) {
    const dateKey = s.emittedAt.split("T")[0];
    const entryPrice = await fetchFirstCloseOnOrAfter(s.ticker, new Date(s.emittedAt));
    if (!spyCache.has(dateKey)) {
      spyCache.set(dateKey, await fetchFirstCloseOnOrAfter("SPY", new Date(s.emittedAt)));
    }
    const spyEntryPrice = spyCache.get(dateKey) ?? null;

    await sql`
      INSERT INTO signal_snapshots
        (ticker, level, trigger, kind, reconstructed, emitted_at, source_event_keys, entry_price, spy_entry_price)
      VALUES
        (${s.ticker}, ${s.level}, ${s.trigger}, ${s.kind}, TRUE, ${s.emittedAt},
         ${JSON.stringify(s.sourceEventKeys)}, ${entryPrice}, ${spyEntryPrice})
    `;
    inserted++;
  }

  console.log(`Done. Inserted ${inserted} reconstructed snapshot(s).`);
  console.log("Forward windows are filled by the nightly outcome-tracker Lambda.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
