import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getSSMParam } from "../../shared/ssm";
import { neon } from "@neondatabase/serverless";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const SSM_PREFIX = "/trump-pump";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";
const EVENTS_DATE_INDEX = process.env.EVENTS_DATE_INDEX || "ticker-event-date-index";

interface SQSEvent {
  Records: Array<{
    body: string;
  }>;
}

interface MacroDetails {
  reasoning: string;
  quote: string;
  event_date: string;
  source: string;
  url: string | null;
}

interface SignalGenMessage {
  ticker: string;
  macro?: MacroDetails;
}

interface EventRecord {
  ticker: string;
  sort_key: string;
  event_type: string;
  event_date: string;
  event_details: Record<string, unknown>;
}

interface SourceEvent {
  type: string;
  date: string;
  summary: string;
  source: string;
  url: string | null;
  price: number | null;
}

interface SignalResult {
  level: number;
  trigger: string;
  title: string;
  details: string;
  triggerDate: string;
  triggerEventDate: string;
  sourceEventKeys: string[];
  sourceEvents: SourceEvent[];
  companyName: string | null;
}

// --- Event Fetching ---

async function getRecentEvents(ticker: string): Promise<EventRecord[]> {
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
  const sinceDate = sixMonthsAgo.toISOString().split("T")[0];

  const result = await ddb.send(
    new QueryCommand({
      TableName: EVENTS_TABLE,
      IndexName: EVENTS_DATE_INDEX,
      KeyConditionExpression: "ticker = :ticker AND event_date >= :since",
      ExpressionAttributeValues: {
        ":ticker": ticker,
        ":since": sinceDate,
      },
      ScanIndexForward: false,
    })
  );

  return (result.Items ?? []) as EventRecord[];
}

// --- Signal Level Algorithm ---

function calculateNetPosition(events: EventRecord[]): number {
  let net = 0;
  for (const e of events) {
    const details = e.event_details;
    const min = Number(details.amount_range_min ?? 0);
    const max = Number(details.amount_range_max ?? 0);
    const avg = (min + max) / 2;

    if (e.event_type === "stock_purchase") {
      net += avg;
    } else if (e.event_type === "stock_sell") {
      net -= avg;
    }
  }
  return net;
}

function determineSignalLevel(events: EventRecord[]): SignalResult | null {
  if (events.length === 0) return null;

  const ticker = events[0].ticker;

  // Categorize events
  const endorsements = events.filter((e) => e.event_type === "endorsement");
  const visits = events.filter((e) => e.event_type === "visit");
  const catalysts = events.filter((e) => e.event_type === "catalyst");
  const tradeEvents = events.filter(
    (e) => e.event_type === "stock_purchase" || e.event_type === "stock_sell"
  );

  const hasEndorsement = endorsements.length > 0;
  const multipleEndorsements = endorsements.length > 1;
  const hasVisit = visits.length > 0;
  const netPosition = calculateNetPosition(events);
  const hasBuy = netPosition > 0;

  // Determine level
  let level = 0;

  if (hasBuy && hasEndorsement && hasVisit) {
    level = 4;
  } else if (hasBuy && hasEndorsement) {
    level = 3;
  } else if (hasBuy && hasVisit) {
    level = 3;
  } else if (multipleEndorsements && hasVisit) {
    level = 3;
  } else if (hasEndorsement && hasVisit) {
    level = 2;
  } else if (hasBuy) {
    level = 1;
  } else if (hasEndorsement) {
    level = 1;
  } else if (hasVisit) {
    level = 1;
  }

  // Catalysts boost signal level by +1 (max 4)
  if (catalysts.length > 0 && level > 0) {
    level = Math.min(4, level + 1);
  }

  if (level === 0) return null;

  // Determine trigger type based on what drove the signal
  let trigger: string;
  if (level >= 3 && hasBuy) {
    trigger = "convergence";
  } else if (level >= 2) {
    trigger = "convergence";
  } else if (hasBuy) {
    trigger = "stock_purchase";
  } else if (hasEndorsement) {
    trigger = "endorsement";
  } else {
    trigger = "visit";
  }

  // Build title and details
  const parts: string[] = [];
  if (hasBuy) {
    const formatted = formatAmount(netPosition);
    parts.push(`Net stock purchases: ${formatted}`);
  }
  if (hasEndorsement) {
    parts.push(
      `${endorsements.length} endorsement(s)` +
        (endorsements[0].event_details.reasoning
          ? `: "${endorsements[0].event_details.reasoning}"`
          : "")
    );
  }
  if (hasVisit) {
    parts.push(
      `${visits.length} visit(s)` +
        (visits[0].event_details.reasoning
          ? `: "${visits[0].event_details.reasoning}"`
          : "")
    );
  }
  if (catalysts.length > 0) {
    parts.push(
      `${catalysts.length} catalyst(s)` +
        (catalysts[0].event_details.reasoning
          ? `: "${catalysts[0].event_details.reasoning}"`
          : "")
    );
  }

  const title = buildTitle(ticker, level, hasEndorsement, hasVisit, hasBuy);
  const details = parts.join("\n");

  // Use the most recent event date as trigger date
  const allRelevant = [...endorsements, ...visits, ...tradeEvents, ...catalysts];
  const latestDate = allRelevant
    .map((e) => e.event_date)
    .sort()
    .reverse()[0] ?? events[0].event_date;

  const sourceEventKeys = allRelevant.map((e) => `${e.ticker}#${e.sort_key}`);
  const sourceEvents = allRelevant.map(buildSourceEvent);

  // Extract company name from any event that has it
  const companyName = allRelevant
    .map((e) => e.event_details.company_name ?? e.event_details.description)
    .find((n) => n != null) as string | null ?? null;

  return {
    level,
    trigger,
    title,
    details,
    triggerDate: latestDate,
    triggerEventDate: latestDate,
    sourceEventKeys,
    sourceEvents,
    companyName,
  };
}

function buildSourceEvent(event: EventRecord): SourceEvent {
  const d = event.event_details;
  const source = String(d.source ?? d.source_feed ?? "unknown");

  // Determine URL
  const url = (d.post_url ?? d.article_url ?? null) as string | null;

  // Build summary based on event type
  let summary: string;
  switch (event.event_type) {
    case "stock_purchase": {
      const min = Number(d.amount_range_min ?? 0);
      const max = Number(d.amount_range_max ?? 0);
      summary = `Stock purchase: ${formatAmount((min + max) / 2)}`;
      if (d.description) summary += ` — ${d.description}`;
      break;
    }
    case "stock_sell": {
      const min = Number(d.amount_range_min ?? 0);
      const max = Number(d.amount_range_max ?? 0);
      summary = `Stock sale: ${formatAmount((min + max) / 2)}`;
      if (d.description) summary += ` — ${d.description}`;
      break;
    }
    case "endorsement":
      summary = String(d.reasoning ?? d.article_title ?? "Endorsement");
      break;
    case "visit":
      summary = String(d.reasoning ?? d.article_title ?? "Visit");
      break;
    case "catalyst":
      summary = String(d.reasoning ?? d.article_title ?? "Catalyst");
      break;
    default:
      summary = String(d.reasoning ?? d.article_title ?? event.event_type);
  }

  const price = d.ticker_price_on_transaction_date != null
    ? Number(d.ticker_price_on_transaction_date)
    : null;

  return {
    type: event.event_type,
    date: event.event_date,
    summary,
    source,
    url,
    price,
  };
}

function buildTitle(
  ticker: string,
  level: number,
  hasEndorsement: boolean,
  hasVisit: boolean,
  hasBuy: boolean
): string {
  const parts: string[] = [];
  if (hasBuy) parts.push("Stock Purchase");
  if (hasEndorsement) parts.push("Endorsement");
  if (hasVisit) parts.push("Visit");

  const convergence = level >= 2 ? " Convergence" : "";
  return `${ticker} — ${parts.join(" + ")}${convergence} [L${level}]`;
}

function formatAmount(amount: number): string {
  if (amount >= 25_000_000) return `$${(amount / 1_000_000).toFixed(0)}M+`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M+`;
  return `$${(amount / 1_000).toFixed(0)}K+`;
}

// --- Neon Upsert ---

async function upsertSignal(
  databaseUrl: string,
  ticker: string,
  signal: SignalResult
): Promise<{ isNew: boolean; upgraded: boolean; updated: boolean }> {
  const sql = neon(databaseUrl);

  // Check for existing signal with same ticker + trigger + date
  const existing = await sql`
    SELECT id, level, source_events, company_name FROM signals
    WHERE ticker = ${ticker}
      AND trigger = ${signal.trigger}
      AND trigger_date::date = ${signal.triggerDate}::date
    ORDER BY level DESC
    LIMIT 1
  `;

  if (existing.length > 0) {
    const prev = existing[0];
    const levelUpgrade = signal.level > Number(prev.level);
    const needsBackfill = !prev.source_events || (!prev.company_name && signal.companyName);

    if (levelUpgrade || needsBackfill) {
      await sql`
        UPDATE signals
        SET level = ${Math.max(signal.level, Number(prev.level))},
            title = ${signal.title},
            details = ${signal.details},
            source_event_keys = ${JSON.stringify(signal.sourceEventKeys)},
            source_events = ${JSON.stringify(signal.sourceEvents)},
            company_name = COALESCE(${signal.companyName}, company_name)
        WHERE id = ${prev.id}
      `;
      return { isNew: false, upgraded: levelUpgrade, updated: needsBackfill && !levelUpgrade };
    }
    return { isNew: false, upgraded: false, updated: false };
  }

  // Insert new signal
  await sql`
    INSERT INTO signals (ticker, trigger, trigger_date, title, details, level, trigger_event_date, source_event_keys, source_events, company_name)
    VALUES (
      ${ticker},
      ${signal.trigger},
      ${signal.triggerDate},
      ${signal.title},
      ${signal.details},
      ${signal.level},
      ${signal.triggerEventDate},
      ${JSON.stringify(signal.sourceEventKeys)},
      ${JSON.stringify(signal.sourceEvents)},
      ${signal.companyName}
    )
  `;
  return { isNew: true, upgraded: false, updated: false };
}

// --- Pushover ---

async function sendPushoverAlert(
  ticker: string,
  signal: SignalResult
): Promise<void> {
  const testMode = process.env.TEST_MODE === "true";
  const userKeyParam = testMode ? "pushover-owner-key" : "pushover-group-key";
  const groupKey = await getSSMParam(`${SSM_PREFIX}/${userKeyParam}`, true);
  const apiToken = await getSSMParam(`${SSM_PREFIX}/pushover-api-token`, true);
  if (!groupKey || !apiToken) {
    console.log("Pushover credentials not found, skipping alert");
    return;
  }

  const priority = signal.level >= 3 ? 1 : 0; // L3-4 high priority, L2 normal

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: apiToken,
      user: groupKey,
      title: signal.title,
      message: signal.details,
      priority,
      sound: "persistent",
    }),
  });

  if (!response.ok) {
    console.error(`Pushover failed: ${response.status} ${await response.text()}`);
  } else {
    console.log(`Pushover alert sent for ${ticker} [L${signal.level}]`);
  }
}

// --- Main ---

async function evaluateSignal(ticker: string, databaseUrl: string): Promise<void> {
  const events = await getRecentEvents(ticker);
  console.log(`${ticker}: ${events.length} events in last 6 months`);

  if (events.length === 0) {
    console.log(`${ticker}: no events, skipping`);
    return;
  }

  const signal = determineSignalLevel(events);
  if (!signal) {
    console.log(`${ticker}: no signal generated`);
    return;
  }

  console.log(`${ticker}: signal level ${signal.level} — ${signal.trigger}`);

  // Upsert to Neon
  const { isNew, upgraded, updated } = await upsertSignal(databaseUrl, ticker, signal);

  if (isNew) {
    console.log(`${ticker}: new signal created`);
  } else if (upgraded) {
    console.log(`${ticker}: signal upgraded to L${signal.level}`);
  } else if (updated) {
    console.log(`${ticker}: signal updated (events backfilled)`);
    return;
  } else {
    console.log(`${ticker}: signal unchanged, skipping notification`);
    return;
  }

  // Send Pushover for L2+
  if (signal.level >= 2) {
    await sendPushoverAlert(ticker, signal);
  }
}

async function emitMacroSignal(macro: MacroDetails, databaseUrl: string): Promise<void> {
  const signal: SignalResult = {
    level: 1,
    trigger: "macro_bullish",
    title: `SPY — Macro Bullish [L1]`,
    details: `${macro.reasoning}\n\n"${macro.quote}"`,
    triggerDate: macro.event_date,
    triggerEventDate: macro.event_date,
    sourceEventKeys: [`SPY#macro_bullish#${macro.event_date}`],
    sourceEvents: [{
      type: "macro_bullish",
      date: macro.event_date,
      summary: macro.reasoning,
      source: macro.source,
      url: macro.url,
      price: null,
    }],
    companyName: null,
  };

  const { isNew, upgraded, updated } = await upsertSignal(databaseUrl, "SPY", signal);

  if (isNew) {
    console.log("SPY: new macro signal created");
  } else if (upgraded) {
    console.log("SPY: macro signal upgraded");
  } else {
    console.log(`SPY: macro signal unchanged${updated ? " (events backfilled)" : ""}, skipping`);
    return;
  }
}

export async function handler(event: SQSEvent): Promise<void> {
  console.log(`Processing ${event.Records.length} SQS message(s)`);

  const databaseUrl = await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true);
  if (!databaseUrl) {
    throw new Error("DATABASE_URL not found in SSM");
  }

  // Parse messages, separate macro from regular
  const tickersToEvaluate = new Set<string>();
  const macroMessages: MacroDetails[] = [];

  for (const record of event.Records) {
    const message: SignalGenMessage = JSON.parse(record.body);
    if (message.macro) {
      macroMessages.push(message.macro);
    } else {
      tickersToEvaluate.add(message.ticker);
    }
  }

  // Handle macro signals directly — no DynamoDB query needed
  for (const macro of macroMessages) {
    await emitMacroSignal(macro, databaseUrl);
  }

  // Evaluate regular ticker signals
  if (tickersToEvaluate.size > 0) {
    console.log(`Evaluating tickers: ${[...tickersToEvaluate].join(", ")}`);
    for (const ticker of tickersToEvaluate) {
      await evaluateSignal(ticker, databaseUrl);
    }
  }
}
