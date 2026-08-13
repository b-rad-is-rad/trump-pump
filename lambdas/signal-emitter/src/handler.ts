import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { getSSMParam } from "../../shared/ssm";
import { neon } from "@neondatabase/serverless";
import {
  resolveEmailRecipients,
  sendBulkEmail,
  escapeHtml,
} from "../../shared/email";
import { calculateNetPosition, formatTradeRange } from "../../shared/signals";
import { fetchPrice } from "../../shared/ticker";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sqs = new SQSClient({});

const SSM_PREFIX = "/trump-pump";
const SITE_URL = "https://trump-pump.lol";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";
// Phase-2 trade automation: when set, L2+ non-filing new/upgrades are forwarded
// to the trade-gen queue so the trade-emitter Lambda can compute an intraday
// buy-from-cash entry. Filing-driven signals (suppressEmail) route to the
// daily sweep instead, and never reach here.
const TRADE_QUEUE_URL = process.env.TRADE_QUEUE_URL;

// Events older than this (measured from when they became publicly knowable)
// stop counting toward levels 2+, so convergence means events actually
// clustered in time and levels decay instead of ratcheting up forever.
const SIGNAL_WINDOW_DAYS = parseInt(process.env.SIGNAL_WINDOW_DAYS || "60", 10);

interface SQSEvent {
  Records: Array<{
    body: string;
  }>;
}

interface SignalGenMessage {
  ticker: string;
  test?: boolean;
  // Set by the filing-processor, which sends its own consolidated disclosure
  // email. When true, upsert the signal but skip the per-ticker email so a
  // multi-stock filing doesn't produce one email per stock.
  suppressEmail?: boolean;
}

export interface EventRecord {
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
  fileDate: string | null;
}

interface SignalResult {
  level: number;
  trigger: string;
  title: string;
  details: string;
  lastEventDate: string;
  sourceEventKeys: string[];
  sourceEvents: SourceEvent[];
  companyName: string | null;
  hasStock: boolean;
  hasEndorsement: boolean;
  netPosition: number;
  // Speech act + conviction of the endorsement that drove the signal (null when
  // the signal is not endorsement-driven, or for legacy events predating them).
  speechAct: string | null;
  conviction: number | null;
}

// --- Event Fetching ---

async function getAllEvents(ticker: string): Promise<EventRecord[]> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: EVENTS_TABLE,
      KeyConditionExpression: "ticker = :ticker",
      ExpressionAttributeValues: {
        ":ticker": ticker,
      },
      ScanIndexForward: false,
    })
  );

  return (result.Items ?? []) as EventRecord[];
}

// --- Signal Level Algorithm ---

// asOfMs makes the algorithm replayable: the outcome-ledger backfill evaluates
// past moments, so events not yet publicly knowable at asOf are excluded and
// the decay window is measured from asOf instead of now.
export function determineSignalLevel(
  allEvents: EventRecord[],
  asOfMs: number = Date.now()
): SignalResult | null {
  const events = allEvents.filter(
    (e) => new Date(eventInstant(e)).getTime() <= asOfMs
  );
  if (events.length === 0) return null;

  const ticker = events[0].ticker;

  // Categorize events
  const endorsements = events.filter((e) => e.event_type === "endorsement");
  const visits = events.filter((e) => e.event_type === "visit");
  const catalysts = events.filter((e) => e.event_type === "catalyst");
  const macroEvents = events.filter((e) => e.event_type === "macro_bullish");
  const tradeEvents = events.filter(
    (e) => e.event_type === "stock_purchase" || e.event_type === "stock_sell"
  );

  // All-time flags drive the descriptive fields (title, trigger, details,
  // net position). The level itself only counts events inside the signal
  // window — keyed on eventInstant, i.e. when each event became publicly
  // knowable — with an all-time floor of L1 so tickers with history stay in
  // the feed as a record instead of vanishing when their events age out.
  const hasEndorsement = endorsements.length > 0;
  const multipleEndorsements = endorsements.length > 1;
  const hasVisit = visits.length > 0;
  const hasMacro = macroEvents.length > 0;
  const netPosition = calculateNetPosition(events);
  const hasBuy = netPosition > 0;
  const hasTrades = tradeEvents.length > 0;

  const windowMs = SIGNAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const cutoff = asOfMs - windowMs;
  const isActive = (e: EventRecord) => new Date(eventInstant(e)).getTime() >= cutoff;

  // Event-time convergence: an event that aged out of the knowable window is
  // REVIVED if it HAPPENED within the window of a still-active event's
  // happened date. Convergence is about his actions relating to each other,
  // not to his filing dates — e.g. a Feb 10 buy + Feb 19 endorsement,
  // disclosed May 8, is convergence on disclosure day even though the
  // endorsement is stale on the knowable clock by then. Decay still runs on
  // the knowable clock: the convergence is fresh when it becomes public.
  const activeHappened = events.filter(isActive).map((e) => eventHappenedMs(e));
  const isCounted = (e: EventRecord) =>
    isActive(e) ||
    activeHappened.some((h) => Math.abs(eventHappenedMs(e) - h) <= windowMs);
  const countedEndorsements = endorsements.filter(isCounted);
  const countedTrades = tradeEvents.filter(isCounted);

  // Only STRONG endorsements (a directive, concrete policy action, or firm
  // commitment) escalate a signal's level. Weak endorsements — vague praise and
  // credit-taking — still keep the ticker in the feed at the all-time L1 floor,
  // but never drive it to L2+ or convergence on their own. See isStrongEndorsement.
  const countedStrongEndorsements = countedEndorsements.filter(isStrongEndorsement);

  const activeLevel = computeLevel({
    hasBuy: calculateNetPosition(countedTrades) > 0,
    hasTrades: countedTrades.length > 0,
    hasEndorsement: countedStrongEndorsements.length > 0,
    multipleEndorsements: countedStrongEndorsements.length > 1,
    hasVisit: visits.some(isCounted),
    hasMacro: macroEvents.some(isCounted),
    hasCatalyst: catalysts.some(isCounted),
  });
  const allTimeLevel = computeLevel({
    hasBuy,
    hasTrades,
    hasEndorsement,
    multipleEndorsements,
    hasVisit,
    hasMacro,
    hasCatalyst: catalysts.length > 0,
  });
  const level = Math.max(activeLevel, Math.min(allTimeLevel, 1));

  if (level === 0) return null;

  // Determine trigger type based on what drove the signal
  let trigger: string;
  if (level >= 3 && hasBuy) {
    trigger = "convergence";
  } else if (level >= 2) {
    trigger = "convergence";
  } else if (hasBuy) {
    trigger = "stock_purchase";
  } else if (hasTrades) {
    trigger = "stock_sell";
  } else if (hasEndorsement) {
    trigger = "endorsement";
  } else if (hasVisit) {
    trigger = "visit";
  } else if (hasMacro) {
    trigger = "macro_bullish";
  } else {
    trigger = "catalyst";
  }

  // Build title and details
  const parts: string[] = [];
  if (hasTrades) {
    const formatted = formatAmount(Math.abs(netPosition));
    if (netPosition > 0) {
      parts.push(`Net stock purchases: ${formatted}`);
    } else if (netPosition < 0) {
      parts.push(`Net stock sales: ${formatted}`);
    } else {
      parts.push(`Stock trades (net neutral)`);
    }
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
  if (hasMacro) {
    parts.push(
      `${macroEvents.length} macro event(s)` +
        (macroEvents[0].event_details.reasoning
          ? `: "${macroEvents[0].event_details.reasoning}"`
          : "")
    );
  }

  const title = buildTitle(ticker, level, hasEndorsement, hasVisit, hasBuy, hasTrades, hasMacro);
  const details = parts.join("\n");

  // Use the most recent event as last event date. Prefer a full timestamp
  // (posted_at, from the Truth Social scanner) over the date-only event_date so
  // same-day events sort by actual time; date-only events fall back to midnight.
  const allRelevant = [...endorsements, ...visits, ...tradeEvents, ...catalysts, ...macroEvents];
  const latestDate =
    [...allRelevant, ...(allRelevant.length === 0 ? [events[0]] : [])]
      .map(eventInstant)
      .sort()
      .reverse()[0];

  const sourceEventKeys = allRelevant.map((e) => `${e.ticker}#${e.sort_key}`);
  const sourceEvents = allRelevant.map(buildSourceEvent);

  // Attribute the snapshot to the DRIVING endorsement: the highest-conviction
  // counted endorsement, tie-broken by recency. Weak praise is included on
  // purpose — the ledger needs those rows to learn whether praise ever pays.
  const drivingEndorsement = [...countedEndorsements].sort((a, b) => {
    const ca = Number((a.event_details as any).conviction) || 0;
    const cb = Number((b.event_details as any).conviction) || 0;
    if (cb !== ca) return cb - ca;
    return new Date(eventInstant(b)).getTime() - new Date(eventInstant(a)).getTime();
  })[0];
  const speechAct =
    (drivingEndorsement?.event_details as any)?.speech_act ?? null;
  const conviction = drivingEndorsement
    ? Number((drivingEndorsement.event_details as any).conviction) || null
    : null;

  // Extract company name from any event that has it
  const companyName = allRelevant
    .map((e) => e.event_details.company_name ?? e.event_details.description)
    .find((n) => n != null) as string | null ?? null;

  return {
    level,
    trigger,
    title,
    details,
    lastEventDate: latestDate,
    sourceEventKeys,
    sourceEvents,
    companyName,
    hasStock: hasTrades,
    hasEndorsement,
    netPosition,
    speechAct,
    conviction,
  };
}

interface LevelFlags {
  hasBuy: boolean;
  hasTrades: boolean;
  hasEndorsement: boolean;
  multipleEndorsements: boolean;
  hasVisit: boolean;
  hasMacro: boolean;
  hasCatalyst: boolean;
}

// Speech acts that carry a tradeable directive, a concrete policy action, or a
// firm forward commitment. Set by the scanner on each endorsement event.
const STRONG_SPEECH_ACTS = new Set(["directive", "policy_action", "commitment"]);

// A "strong" endorsement is one whose speech act historically moves the stock:
// a directive ("go buy a Dell"), a concrete policy action, or a firm commitment.
// Vague praise and credit-taking ("thanks Micron", "tariffs at work") are weak —
// they keep the ticker in the feed but must not escalate a signal on their own.
//
// Newer events carry `speech_act`; if absent we fall back to `conviction` (>= 2
// is strong). Legacy events predate both fields — those are treated as strong to
// preserve prior behavior until they are re-scored by a backfill.
function isStrongEndorsement(e: EventRecord): boolean {
  const d = e.event_details as Record<string, unknown>;
  const act = d.speech_act;
  if (typeof act === "string") return STRONG_SPEECH_ACTS.has(act);
  const conviction = Number(d.conviction);
  if (Number.isFinite(conviction) && conviction > 0) return conviction >= 2;
  return true;
}

// `signals.source_event_keys` is a JSON array stored in a text column. Returns
// null when the value is absent or unparseable, which callers must treat as
// "unknown" rather than "empty" — an empty set would make every current key
// look brand new and alert on the entire universe at once.
function parseEventKeys(raw: unknown): Set<string> | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return new Set(parsed.filter((k): k is string => typeof k === "string"));
  } catch {
    return null;
  }
}

// Event types whose arrival is newsworthy on its own: a fresh Trump action
// aimed at this specific ticker. Excludes macro_bullish (market-wide, lands
// almost daily on SPY) and filing trades (disclosed in bulk, and already
// covered by the consolidated disclosure email from the filing-processor).
const ALERTABLE_NEW_EVENT_TYPES = new Set(["endorsement", "visit", "catalyst"]);

// Source event keys are `TICKER#event_type#date[#amount]`.
function isAlertableNewEvent(key: string): boolean {
  return ALERTABLE_NEW_EVENT_TYPES.has(key.split("#")[1] ?? "");
}

function computeLevel(f: LevelFlags): number {
  let level = 0;

  if (f.hasBuy && f.hasEndorsement && f.hasVisit) {
    level = 4;
  } else if (f.hasBuy && f.hasEndorsement) {
    level = 3;
  } else if (f.hasBuy && f.hasVisit) {
    level = 3;
  } else if (f.multipleEndorsements && f.hasVisit) {
    level = 3;
  } else if (f.hasEndorsement && f.hasVisit) {
    level = 2;
  } else if (f.multipleEndorsements) {
    level = 2;
  } else if (f.hasBuy) {
    level = 1;
  } else if (f.hasTrades) {
    level = 1;
  } else if (f.hasEndorsement) {
    level = 1;
  } else if (f.hasVisit) {
    level = 1;
  } else if (f.hasMacro) {
    level = 1;
  }

  // Catalysts boost signal level by +1 (max 4)
  if (f.hasCatalyst && level > 0) {
    level = Math.min(4, level + 1);
  }

  return level;
}

// Comparable ISO instant for when the event became publicly knowable. Trade
// events use file_date — the transaction date is days/weeks earlier and wasn't
// public until the 278-T was filed, so freshness keyed on it would backdate
// brand-new disclosures. Posts use the full posted_at timestamp; everything
// else falls back to event_date at UTC midnight.
export function eventInstant(e: EventRecord): string {
  if (e.event_type === "stock_purchase" || e.event_type === "stock_sell") {
    const fileDate = e.event_details?.file_date;
    if (typeof fileDate === "string" && fileDate.length >= 10) {
      return `${fileDate.slice(0, 10)}T00:00:00.000Z`;
    }
  }
  const postedAt = e.event_details?.posted_at;
  if (typeof postedAt === "string" && postedAt.length > 10) return postedAt;
  return `${e.event_date}T00:00:00.000Z`;
}

// When the action itself occurred — transaction date for trades (event_date),
// post time for posts — as opposed to when it became publicly knowable
// (eventInstant, which uses file_date for trades). Convergence is judged on
// this clock; alerting/decay stay on the knowable clock.
export function eventHappenedMs(e: EventRecord): number {
  const postedAt = e.event_details?.posted_at;
  if (typeof postedAt === "string" && postedAt.length > 10) {
    return new Date(postedAt).getTime();
  }
  return new Date(`${e.event_date}T00:00:00.000Z`).getTime();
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
      summary = `Stock purchase: ${formatTradeRange(min, max)}`;
      if (d.description) summary += ` — ${d.description}`;
      break;
    }
    case "stock_sell": {
      const min = Number(d.amount_range_min ?? 0);
      const max = Number(d.amount_range_max ?? 0);
      summary = `Stock sale: ${formatTradeRange(min, max)}`;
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
    case "macro_bullish":
      summary = String(d.reasoning ?? d.article_title ?? "Macro bullish event");
      break;
    default:
      summary = String(d.reasoning ?? d.article_title ?? event.event_type);
  }

  const price = d.price_at_event != null ? Number(d.price_at_event) : null;

  const fileDate = d.file_date != null ? String(d.file_date) : null;

  return {
    type: event.event_type,
    date: event.event_date,
    summary,
    source,
    url,
    price,
    fileDate,
  };
}

function buildTitle(
  ticker: string,
  level: number,
  hasEndorsement: boolean,
  hasVisit: boolean,
  hasBuy: boolean,
  hasTrades: boolean,
  hasMacro: boolean = false
): string {
  const parts: string[] = [];
  if (hasBuy) {
    parts.push("Stock Purchase");
  } else if (hasTrades) {
    parts.push("Stock Trade");
  }
  if (hasEndorsement) parts.push("Endorsement");
  if (hasVisit) parts.push("Visit");
  if (hasMacro) parts.push("Macro");

  const convergence = level >= 2 ? " Convergence" : "";
  return `${ticker} — ${parts.join(" + ")}${convergence} [L${level}]`;
}

function formatAmount(amount: number): string {
  if (amount >= 25_000_000) return `$${(amount / 1_000_000).toFixed(0)}M+`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M+`;
  return `$${(amount / 1_000).toFixed(0)}K+`;
}

// --- Neon Signal Upsert ---

async function upsertSignal(
  databaseUrl: string,
  ticker: string,
  signal: SignalResult
): Promise<{ isNew: boolean; upgraded: boolean; newEventKeys: string[] }> {
  const sql = neon(databaseUrl);

  const sourceEventKeysJson = JSON.stringify(signal.sourceEventKeys);
  const sourceEventsJson = JSON.stringify(signal.sourceEvents);

  // Capture the previous level and event keys before the upsert overwrites
  // them, so we can detect upgrades and freshly-arrived events. A null level
  // means the ticker has no existing signal row.
  const prevRows = await sql`SELECT level, source_event_keys FROM signals WHERE ticker = ${ticker}`;
  const prevLevel: number | null = prevRows[0]?.level ?? null;
  const prevKeys = parseEventKeys(prevRows[0]?.source_event_keys);

  // True upsert: INSERT on new ticker, UPDATE on conflict
  const result = await sql`
    INSERT INTO signals (ticker, trigger, last_event_date, title, details, level, source_event_keys, source_events, company_name, has_stock, has_endorsement, net_position, updated_at)
    VALUES (
      ${ticker},
      ${signal.trigger},
      ${signal.lastEventDate},
      ${signal.title},
      ${signal.details},
      ${signal.level},
      ${sourceEventKeysJson},
      ${sourceEventsJson},
      ${signal.companyName},
      ${signal.hasStock},
      ${signal.hasEndorsement},
      ${signal.netPosition},
      NOW()
    )
    ON CONFLICT (ticker) DO UPDATE SET
      trigger = EXCLUDED.trigger,
      last_event_date = EXCLUDED.last_event_date,
      title = EXCLUDED.title,
      details = EXCLUDED.details,
      level = EXCLUDED.level,
      source_event_keys = EXCLUDED.source_event_keys,
      source_events = EXCLUDED.source_events,
      company_name = EXCLUDED.company_name,
      has_stock = EXCLUDED.has_stock,
      has_endorsement = EXCLUDED.has_endorsement,
      net_position = EXCLUDED.net_position,
      updated_at = NOW()
    RETURNING id, (xmax = 0) AS is_insert
  `;

  const isNew = result[0]?.is_insert === true;

  // An update counts as an upgrade when the level increased over the previous row.
  const upgraded = !isNew && prevLevel != null && signal.level > prevLevel;

  // Keys present now that weren't on the stored row. Skipped when the ticker is
  // brand new (isNew already alerts) or when the previous keys are unreadable —
  // see parseEventKeys: unknown must never be treated as "everything is new".
  const newEventKeys =
    isNew || prevKeys === null
      ? []
      : signal.sourceEventKeys.filter((k) => !prevKeys.has(k));

  return { isNew, upgraded, newEventKeys };
}

// --- Outcome Ledger ---

// Immutable snapshot of the signal at each alertable moment (a new ticker, a
// level upgrade, or a freshly-arrived ticker-specific event).
// The nightly outcome-tracker fills in forward prices so signal classes can be
// graded against what a subscriber acting on the alert could have captured.
// Entry prices are best-effort here; the tracker backfills any it finds null.
// Never throws: the ledger must not be able to block an alert.
async function recordSnapshot(
  databaseUrl: string,
  ticker: string,
  signal: SignalResult,
  kind: "new" | "upgrade" | "event"
): Promise<void> {
  try {
    const [entryPrice, spyEntryPrice] = await Promise.all([
      fetchPrice(ticker),
      fetchPrice("SPY"),
    ]);

    const sql = neon(databaseUrl);
    await sql`
      INSERT INTO signal_snapshots
        (ticker, level, trigger, kind, emitted_at, source_event_keys, entry_price, spy_entry_price, speech_act, conviction)
      VALUES
        (${ticker}, ${signal.level}, ${signal.trigger}, ${kind}, NOW(),
         ${JSON.stringify(signal.sourceEventKeys)}, ${entryPrice}, ${spyEntryPrice},
         ${signal.speechAct}, ${signal.conviction})
    `;
    console.log(`Snapshot recorded: ${ticker} L${signal.level} (${kind}) entry=${entryPrice}`);
  } catch (err) {
    console.error(`Snapshot insert failed for ${ticker} (non-fatal):`, err);
  }
}

// --- Pushover ---

async function sendPushoverAlert(
  ticker: string,
  signal: SignalResult,
  testMode: boolean = false
): Promise<void> {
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
      message: `${signal.details}\n\n${SITE_URL}/feed`,
      url: `${SITE_URL}/feed`,
      url_title: "View Signal Feed",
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

// --- Email Notifications ---

function buildSignalEmailHtml(ticker: string, signal: SignalResult): string {
  const levelColors: Record<number, string> = {
    1: "#5A5A78",
    2: "#FF6B2C",
    3: "#8B5CF6",
    4: "#2ED573",
  };
  const levelLabels: Record<number, string> = {
    1: "Single Signal",
    2: "Confirmation",
    3: "Strong Signal",
    4: "Full Convergence",
  };

  const color = levelColors[signal.level] ?? "#5A5A78";
  const label = levelLabels[signal.level] ?? `Level ${signal.level}`;
  const detailsHtml = signal.details
    .split("\n")
    .filter(Boolean)
    .map((line) => `<li style="margin-bottom:6px;color:#B0B0C8;font-size:14px;">${escapeHtml(line)}</li>`)
    .join("");

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#08080C;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#08080C;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <!-- Gradient line -->
        <tr><td style="height:2px;background:linear-gradient(90deg,#FF6B2C,#D946A8,#8B5CF6);"></td></tr>
        <!-- Header -->
        <tr><td style="padding:20px 0 24px;">
          <span style="font-size:18px;font-weight:800;letter-spacing:-0.03em;color:#FF6B2C;">TRUMP PUMP</span>
        </td></tr>
        <!-- Signal Card -->
        <tr><td style="background:#16162A;border-radius:10px;border:1px solid #1E1E32;padding:24px;">
          <!-- Ticker -->
          <div style="margin-bottom:4px;">
            <span style="font-size:22px;font-weight:800;color:#FF6B2C;letter-spacing:-0.02em;">${escapeHtml(ticker)}</span>
            ${signal.companyName ? `<span style="color:#5A5A78;font-size:13px;margin-left:10px;">${escapeHtml(signal.companyName)}</span>` : ""}
          </div>
          <!-- Level badge -->
          <div style="margin-bottom:16px;">
            <span style="display:inline-block;padding:3px 12px;border-radius:999px;font-size:11px;font-weight:700;color:white;background:${color};">L${signal.level} &mdash; ${escapeHtml(label)}</span>
          </div>
          <!-- Details -->
          <ul style="margin:0 0 20px 0;padding-left:18px;">
            ${detailsHtml}
          </ul>
          <!-- CTA -->
          <table cellpadding="0" cellspacing="0"><tr><td style="background:linear-gradient(135deg,#FF6B2C,#D946A8,#8B5CF6);border-radius:8px;">
            <a href="${SITE_URL}/feed" style="display:inline-block;padding:10px 28px;color:white;text-decoration:none;font-weight:600;font-size:13px;">View Signal Feed</a>
          </td></tr></table>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding-top:20px;">
          <p style="color:#3A3A56;font-size:11px;margin:0;">
            You're receiving this because you subscribed to Trump Pump.
            <a href="${SITE_URL}/pricing" style="color:#5A5A78;">Manage subscription</a>
          </p>
          <p style="color:#3A3A56;font-size:11px;margin:6px 0 0;">
            Not financial advice. Always do your own research.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function sendEmailNotifications(
  ticker: string,
  signal: SignalResult,
  testMode: boolean = false
): Promise<void> {
  const resendApiKey = await getSSMParam(`${SSM_PREFIX}/resend-api-key`, true);
  if (!resendApiKey) {
    console.log("Resend API key not found in SSM, skipping email notifications");
    return;
  }

  const recipients = await resolveEmailRecipients(testMode);
  if (recipients.length === 0) return;

  console.log(`Sending email to ${recipients.length} subscriber(s)`);

  await sendBulkEmail({
    resendApiKey,
    recipients,
    subject: signal.title,
    html: buildSignalEmailHtml(ticker, signal),
    text: `${signal.title}\n\n${signal.details}\n\nView the signal feed: ${SITE_URL}/feed`,
  });
}

// --- Trade automation fan-out (phase 2) ---

// Forward an alertable, non-filing L2+ signal to the trade-gen queue. The
// trade-emitter Lambda decides whether the ticker is in the model universe and
// computes the buy — the emitter stays portfolio-unaware. No-op if the queue
// isn't configured (e.g. before phase 2 is deployed) or in test mode.
async function forwardToTradeQueue(
  ticker: string,
  signal: SignalResult
): Promise<void> {
  if (!TRADE_QUEUE_URL) return;
  try {
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: TRADE_QUEUE_URL,
        MessageBody: JSON.stringify({
          ticker,
          level: signal.level,
          trigger: signal.trigger,
        }),
      })
    );
    console.log(`${ticker}: forwarded L${signal.level} to trade-gen queue`);
  } catch (err) {
    console.error(`${ticker}: trade-gen forward failed: ${err}`);
  }
}

// --- Main ---

async function evaluateSignal(
  ticker: string,
  databaseUrl: string,
  testMode: boolean = false,
  suppressEmail: boolean = false
): Promise<void> {
  const events = await getAllEvents(ticker);
  console.log(`${ticker}: ${events.length} events found`);

  if (events.length === 0) {
    console.log(`${ticker}: no events, skipping`);
    return;
  }

  // Evaluate all events together — one signal per ticker
  const signal = determineSignalLevel(events);
  if (!signal) {
    console.log(`${ticker}: no signal generated (no relevant events), skipping`);
    return;
  }

  const { isNew, upgraded, newEventKeys } = await upsertSignal(databaseUrl, ticker, signal);

  // A fresh ticker-specific event is alertable even when the level doesn't move.
  // This is the common case now that the ticker universe is fully seeded: a new
  // endorsement on an existing L1 ticker recomputes to L1, so neither isNew nor
  // upgraded fires and the alert would otherwise be dropped silently.
  const freshEvents = newEventKeys.filter(isAlertableNewEvent);
  const hasFreshEvent = freshEvents.length > 0;

  const state = isNew ? "new" : upgraded ? "upgraded" : hasFreshEvent ? "new-event" : "updated";
  console.log(`${ticker}: ${state} signal L${signal.level} (${events.length} events)`);
  if (hasFreshEvent) {
    console.log(`${ticker}: fresh event(s): ${freshEvents.join(", ")}`);
  }

  if (isNew || upgraded || hasFreshEvent) {
    const kind = isNew ? "new" : upgraded ? "upgrade" : "event";
    await recordSnapshot(databaseUrl, ticker, signal, kind);
    // The L2 floor exists to keep low-signal level churn off the push channel.
    // A fresh event is newsworthy at any level, so it bypasses that floor.
    if (signal.level >= 2 || hasFreshEvent) {
      await sendPushoverAlert(ticker, signal, testMode);
    }
    // Filing-triggered signals are covered by the consolidated disclosure
    // email sent by the filing-processor, so skip the per-ticker email here.
    if (!suppressEmail) {
      await sendEmailNotifications(ticker, signal, testMode);
    }
    // Phase-2 trade automation: accelerate an intraday entry for L2+ signals
    // driven by news (not filings — suppressEmail marks those, and they route
    // through the nightly daily sweep). Never in test mode.
    //
    // Deliberately still gated on new/upgrade only: a fresh event that does not
    // move the level must not open a position. Level remains the sole trade
    // trigger, so this change stays notification-only.
    if (signal.level >= 2 && !suppressEmail && !testMode && (isNew || upgraded)) {
      await forwardToTradeQueue(ticker, signal);
    }
  }
}

export async function handler(event: SQSEvent): Promise<void> {
  console.log(`Processing ${event.Records.length} SQS message(s)`);

  const databaseUrl = await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true);
  if (!databaseUrl) {
    throw new Error("DATABASE_URL not found in SSM");
  }

  // Track suppressEmail per ticker; suppress if any message for the ticker
  // requested it (a filing may batch the same ticker across messages).
  const tickersToEvaluate = new Map<string, { suppressEmail: boolean }>();
  let testMode = false;

  for (const record of event.Records) {
    const message: SignalGenMessage = JSON.parse(record.body);
    if (message.test) testMode = true;
    const existing = tickersToEvaluate.get(message.ticker);
    tickersToEvaluate.set(message.ticker, {
      suppressEmail: (existing?.suppressEmail ?? false) || !!message.suppressEmail,
    });
  }

  if (testMode) console.log("*** TEST MODE — notifications only sent to owner ***");

  if (tickersToEvaluate.size > 0) {
    console.log(`Evaluating tickers: ${[...tickersToEvaluate.keys()].join(", ")}`);
    for (const [ticker, opts] of tickersToEvaluate) {
      await evaluateSignal(ticker, databaseUrl, testMode, opts.suppressEmail);
    }
  }
}
