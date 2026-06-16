import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import { getSSMParam } from "../../shared/ssm";
import { neon } from "@neondatabase/serverless";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ses = new SESClient({});

const SSM_PREFIX = "/trump-pump";
const FROM_EMAIL = "alerts@trump-pump.lol";
const SITE_URL = "https://trump-pump.lol";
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
  test?: boolean;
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
  fileDate: string | null;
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
  hasStock: boolean;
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
  // Only include trade events if net position is positive
  const allRelevant = [...endorsements, ...visits, ...(hasBuy ? tradeEvents : []), ...catalysts];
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
    hasStock: hasBuy,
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

// --- Neon Signal Insert ---

async function upsertSignal(
  databaseUrl: string,
  ticker: string,
  signal: SignalResult
): Promise<{ isNew: boolean; upgraded: boolean; updated: boolean }> {
  const sql = neon(databaseUrl);

  // Check if the latest signal for this ticker already has the same events
  const existing = await sql`
    SELECT id, source_event_keys, level FROM signals
    WHERE ticker = ${ticker}
    ORDER BY id DESC
    LIMIT 1
  `;

  if (existing.length > 0) {
    const prevKeys = JSON.parse(existing[0].source_event_keys ?? "[]") as string[];
    const newKeys = signal.sourceEventKeys;

    // Same events — nothing changed, skip
    if (
      prevKeys.length === newKeys.length &&
      prevKeys.every((k: string) => newKeys.includes(k))
    ) {
      return { isNew: false, upgraded: false, updated: false };
    }
  }

  // Insert new signal row (each invocation with new events creates a new card)
  await sql`
    INSERT INTO signals (ticker, trigger, trigger_date, title, details, level, trigger_event_date, source_event_keys, source_events, company_name, has_stock)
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
      ${signal.companyName},
      ${signal.hasStock}
    )
  `;

  const upgraded = existing.length > 0 && signal.level > Number(existing[0].level);
  return { isNew: existing.length === 0, upgraded, updated: false };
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

// --- Email Notifications ---

interface ClerkUser {
  id: string;
  email_addresses: Array<{
    email_address: string;
    id: string;
  }>;
  primary_email_address_id: string;
  unsafe_metadata?: Record<string, unknown>;
}

async function getSubscriberEmails(clerkSecretKey: string): Promise<string[]> {
  const headers = { Authorization: `Bearer ${clerkSecretKey}` };
  const emails: string[] = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const res = await fetch(
      `https://api.clerk.com/v1/users?limit=${limit}&offset=${offset}`,
      { headers }
    );

    if (!res.ok) {
      console.error(`Clerk API error: ${res.status} ${await res.text()}`);
      break;
    }

    const users: ClerkUser[] = await res.json();
    if (users.length === 0) break;

    // Check subscriptions in parallel (batches of 10 to avoid rate limits)
    const CONCURRENCY = 10;
    for (let i = 0; i < users.length; i += CONCURRENCY) {
      const batch = users.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (user) => {
          try {
            const subRes = await fetch(
              `https://api.clerk.com/v1/users/${user.id}/billing/subscription`,
              { headers }
            );
            if (!subRes.ok) return null;
            const sub = await subRes.json();
            const isActive = sub.status === "active" &&
              sub.subscription_items?.some(
                (item: any) => item.plan?.slug === "subscriber" && item.status === "active"
              );
            if (!isActive) return null;
            // Respect email notification preference (default: opted in)
            if (user.unsafe_metadata?.emailNotifications === false) return null;
            const primary = user.email_addresses.find(
              (e) => e.id === user.primary_email_address_id
            );
            return primary?.email_address ?? null;
          } catch {
            return null;
          }
        })
      );
      for (const email of results) {
        if (email) emails.push(email);
      }
    }

    if (users.length < limit) break;
    offset += limit;
  }

  return emails;
}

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

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendEmailNotifications(
  ticker: string,
  signal: SignalResult
): Promise<void> {
  const clerkSecretKey = await getSSMParam(`${SSM_PREFIX}/clerk-secret-key`, true);
  if (!clerkSecretKey) {
    console.log("Clerk secret key not found in SSM, skipping email notifications");
    return;
  }

  const subscribers = await getSubscriberEmails(clerkSecretKey);
  if (subscribers.length === 0) {
    console.log("No subscribers found, skipping email notifications");
    return;
  }

  console.log(`Sending email to ${subscribers.length} subscriber(s)`);

  const subject = signal.title;
  const htmlBody = buildSignalEmailHtml(ticker, signal);
  const textBody = `${signal.title}\n\n${signal.details}\n\nView the signal feed: ${SITE_URL}/feed`;

  // Send emails in batches of 50 (SES limit per call is 50 destinations)
  const BATCH_SIZE = 50;
  for (let i = 0; i < subscribers.length; i += BATCH_SIZE) {
    const batch = subscribers.slice(i, i + BATCH_SIZE);

    try {
      await ses.send(
        new SendEmailCommand({
          Source: `Trump Pump <${FROM_EMAIL}>`,
          Destination: {
            BccAddresses: batch,
          },
          Message: {
            Subject: { Data: subject, Charset: "UTF-8" },
            Body: {
              Html: { Data: htmlBody, Charset: "UTF-8" },
              Text: { Data: textBody, Charset: "UTF-8" },
            },
          },
        })
      );
      console.log(`Email batch sent (${batch.length} recipients)`);
    } catch (err) {
      console.error(`SES send failed for batch starting at ${i}:`, err);
    }
  }
}

// --- Main ---

async function evaluateSignal(ticker: string, databaseUrl: string, testMode: boolean = false): Promise<void> {
  const events = await getRecentEvents(ticker);
  console.log(`${ticker}: ${events.length} events in last 6 months`);

  if (events.length === 0) {
    console.log(`${ticker}: no events, skipping`);
    return;
  }

  // Sort events by date ascending to build incremental snapshots
  const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));

  // Get unique event dates
  const uniqueDates = [...new Set(sorted.map((e) => e.event_date))];

  let lastSignal: { isNew: boolean; upgraded: boolean } | null = null;
  let latestSignal: SignalResult | null = null;

  for (const cutoffDate of uniqueDates) {
    // Include all events up to and including this date
    const eventsUpToDate = sorted.filter((e) => e.event_date <= cutoffDate);
    const signal = determineSignalLevel(eventsUpToDate);
    if (!signal) continue;

    const { isNew, upgraded } = await upsertSignal(databaseUrl, ticker, signal);

    if (isNew || upgraded) {
      console.log(`${ticker}: ${isNew ? "new" : "upgraded"} signal L${signal.level} @ ${cutoffDate} (${eventsUpToDate.length} events)`);
      lastSignal = { isNew, upgraded };
      latestSignal = signal;
    }
  }

  if (!latestSignal || !lastSignal) {
    console.log(`${ticker}: signal unchanged, skipping notification`);
    return;
  }

  // Only notify for the latest signal state
  if (latestSignal.level >= 2) {
    await sendPushoverAlert(ticker, latestSignal, testMode);
  }
  if (!testMode) {
    await sendEmailNotifications(ticker, latestSignal);
  } else {
    console.log(`${ticker}: test mode, skipping email notifications`);
  }
}

async function emitMacroSignal(macro: MacroDetails, databaseUrl: string): Promise<void> {
  const signal: SignalResult = {
    level: 1,
    trigger: "macro_bullish",
    title: `SPY — Macro Event [L1]`,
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
    hasStock: false,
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

  // Send email for new/upgraded macro signals
  await sendEmailNotifications("SPY", signal);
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
  let testMode = false;

  for (const record of event.Records) {
    const message: SignalGenMessage = JSON.parse(record.body);
    if (message.test) testMode = true;
    if (message.macro) {
      macroMessages.push(message.macro);
    } else {
      tickersToEvaluate.add(message.ticker);
    }
  }

  if (testMode) console.log("*** TEST MODE — notifications only sent to owner ***");

  // Handle macro signals directly — no DynamoDB query needed
  for (const macro of macroMessages) {
    await emitMacroSignal(macro, databaseUrl);
  }

  // Evaluate regular ticker signals
  if (tickersToEvaluate.size > 0) {
    console.log(`Evaluating tickers: ${[...tickersToEvaluate].join(", ")}`);
    for (const ticker of tickersToEvaluate) {
      await evaluateSignal(ticker, databaseUrl, testMode);
    }
  }
}
