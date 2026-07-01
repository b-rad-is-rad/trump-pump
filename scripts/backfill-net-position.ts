// Migrate + backfill signals.net_position.
//
// 1. Adds the net_position column and its index if missing (idempotent DDL).
// 2. For every ticker in the signals table, reads its trade events from
//    DynamoDB, computes Trump's net position, and writes it back to Neon.
//
// Usage (from repo root):
//   npm run backfill:net-position            # uses prod DB from SSM
//   DATABASE_URL=... npm run backfill:net-position   # explicit DB override
//   npm run backfill:net-position -- --dry-run       # compute only, no writes
//
// Requires AWS credentials (DynamoDB + SSM read).

import { neon } from "@neondatabase/serverless";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getSSMParam } from "../lambdas/shared/ssm";
import { calculateNetPosition, type TradeEventLike } from "../lambdas/shared/signals";

const SSM_PREFIX = "/trump-pump";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";
const DRY_RUN = process.argv.includes("--dry-run");

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

async function getTradeEvents(ticker: string): Promise<TradeEventLike[]> {
  const events: TradeEventLike[] = [];
  let lastKey: Record<string, unknown> | undefined;

  do {
    const result = await ddb.send(
      new QueryCommand({
        TableName: EVENTS_TABLE,
        KeyConditionExpression: "ticker = :ticker",
        ExpressionAttributeValues: { ":ticker": ticker },
        ExclusiveStartKey: lastKey,
      })
    );
    for (const item of result.Items ?? []) {
      events.push(item as TradeEventLike);
    }
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);

  return events;
}

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL ||
    (await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true));
  if (!databaseUrl) {
    throw new Error("No DATABASE_URL (set env or SSM /trump-pump/neon-database-url)");
  }

  const sql = neon(databaseUrl);

  // 1. Idempotent migration. Skipped in dry-run so the run stays read-only —
  //    computing net position doesn't require the column to exist.
  if (DRY_RUN) {
    console.log("Dry run: skipping DDL (no schema changes).");
  } else {
    console.log("Ensuring net_position column and index exist...");
    await sql`ALTER TABLE signals ADD COLUMN IF NOT EXISTS net_position BIGINT`;
    await sql`CREATE INDEX IF NOT EXISTS idx_signals_net_position ON signals (net_position)`;
  }

  // 2. Backfill every ticker.
  const rows = (await sql`SELECT ticker FROM signals ORDER BY ticker`) as { ticker: string }[];
  console.log(`Backfilling net_position for ${rows.length} signal(s)${DRY_RUN ? " (dry run)" : ""}...`);

  let updated = 0;
  for (const { ticker } of rows) {
    const events = await getTradeEvents(ticker);
    const netPosition = calculateNetPosition(events);

    if (DRY_RUN) {
      console.log(`  ${ticker}: ${netPosition} (${events.length} events)`);
      continue;
    }

    await sql`UPDATE signals SET net_position = ${netPosition} WHERE ticker = ${ticker}`;
    updated++;
    console.log(`  ${ticker}: ${netPosition}`);
  }

  console.log(DRY_RUN ? "Dry run complete." : `Done. Updated ${updated} signal(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
