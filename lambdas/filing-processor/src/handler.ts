import { S3Client, GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
// Import from lib directly to skip index.js which tries to load a test PDF
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { getSSMParam } from "../../shared/ssm";
import { initAnthropic } from "../../shared/anthropic";
import { writeEvent } from "../../shared/events";
import { sendSignalGenMessage } from "../../shared/sqs";
import { validateTicker } from "../../shared/ticker";
import { resolveEmailRecipients, sendBulkEmail, escapeHtml } from "../../shared/email";

const SSM_PREFIX = "/trump-pump";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";
const SITE_URL = "https://trump-pump.lol";
const TOP_PURCHASES_COUNT = 5;

const s3 = new S3Client({});

interface FilingTrade {
  ticker: string;
  description: string;
  type: string;
  transaction_date: string;
  file_date: string;
  amount_range_min: number;
  amount_range_max: number;
  ticker_price_on_transaction_date: number | null;
}

interface LambdaEvent {
  bucket: string;
  key?: string;      // omit to process all PDFs in the bucket
  file_date?: string; // optional override; parsed from key if omitted
  test?: boolean;     // test mode: notifications only sent to owner
}

function parseDateFromKey(key: string): string {
  // "trump-278t-2026-05-08.pdf" -> 2026-05-08
  const isoMatch = key.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // "Donald J. Trump 11.14.2025 278-T.pdf" or "Donald-J-Trump-4.20.2026-278T.pdf"
  // or "Trump, Donald J.-05.08.2026-278T.pdf"
  const usMatch = key.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (usMatch) {
    const month = usMatch[1].padStart(2, "0");
    const day = usMatch[2].padStart(2, "0");
    return `${usMatch[3]}-${month}-${day}`;
  }

  // "Donald J. Trump 9.3.25 278-T.pdf" (2-digit year)
  const shortYearMatch = key.match(/(\d{1,2})\.(\d{1,2})\.(\d{2})(?!\d)/);
  if (shortYearMatch) {
    const month = shortYearMatch[1].padStart(2, "0");
    const day = shortYearMatch[2].padStart(2, "0");
    const year = parseInt(shortYearMatch[3]) >= 50 ? `19${shortYearMatch[3]}` : `20${shortYearMatch[3]}`;
    return `${year}-${month}-${day}`;
  }

  throw new Error(`Could not parse date from key: ${key}`);
}

async function listPdfs(bucket: string): Promise<string[]> {
  const keys: string[] = [];
  let continuationToken: string | undefined;

  do {
    const result = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: continuationToken,
      })
    );
    for (const obj of result.Contents ?? []) {
      if (obj.Key?.endsWith(".pdf")) {
        keys.push(obj.Key);
      }
    }
    continuationToken = result.NextContinuationToken;
  } while (continuationToken);

  return keys;
}

async function downloadPdf(bucket: string, key: string): Promise<Buffer> {
  const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const stream = result.Body;
  if (!stream) throw new Error("Empty S3 object body");

  const chunks: Uint8Array[] = [];
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const HIGH_VALUE_PATTERNS = [
  "$100,001",
  "$250,001",
  "$500,001",
  "$1,000,001",
  "$5,000,001",
  "$25,000,001",
];

async function extractTextFromPdf(pdfBuffer: Buffer): Promise<string> {
  const result = await pdfParse(pdfBuffer, {
    pagerender: function(pageData: any) {
      return pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
        .then(function(textContent: any) {
          let lastY: number | undefined, text = '';
          for (const item of textContent.items) {
            if (lastY == item.transform[5] || !lastY) {
              text += item.str;
            } else {
              text += '\n' + item.str;
            }
            lastY = item.transform[5];
          }
          return text;
        });
    }
  });

  // Split into pages and filter for high-value transactions
  const pages = result.text.split(/\n\n/);
  const filteredPages: string[] = [];
  let keptPages = 0;

  for (const page of pages) {
    if (HIGH_VALUE_PATTERNS.some(p => page.includes(p))) {
      filteredPages.push(page);
      keptPages++;
    }
  }

  const fullText = filteredPages.join("\n\n");
  console.log(`Extracted ${result.numpages} pages, kept ${keptPages} pages with >= $100K transactions`);
  console.log(`Text size: ${fullText.length} chars (filtered from ${result.text.length} chars)`);
  return fullText;
}

const EXTRACTION_PROMPT = `Analyze the following extracted text from an OGE Form 278-T financial disclosure. Extract ALL stock transactions (purchases and sales) with an amount of $100,001 or higher.

IMPORTANT: Only include STOCK transactions. Skip any line items that are bonds, notes, or fixed-income instruments. Indicators of bonds/notes to EXCLUDE:
- Contains a percentage/coupon rate (e.g., "4.5%", "3.875%")
- Contains "NOTES", "DUE", "BOND", "DEBENTURE", "TREASURY", "T-BILL", "T-NOTE"
- Contains a maturity date pattern (e.g., "DUE 2030", "NOTES 2028")

For each stock transaction, provide:
- ticker: The stock ticker symbol (e.g., NVDA, MSFT, AAPL). For ETFs, use the correct ETF ticker (e.g., VOO, SPY, IVV). You must map the company/fund name to its correct ticker.
- description: The name as it appears in the filing
- type: "purchase" or "sale"
- transaction_date: The date in YYYY-MM-DD format
- amount_range_min: The minimum of the disclosed range as a number (e.g., 100001, 250001, 500001, 1000001)
- amount_range_max: The maximum of the disclosed range as a number (e.g., 250000, 500000, 1000000, 5000000)

The amount ranges used in 278-T forms are:
- $100,001 - $250,000
- $250,001 - $500,000
- $500,001 - $1,000,000
- $1,000,001 - $5,000,000
- $5,000,001 - $25,000,000
- $25,000,001 - $50,000,000

Respond with ONLY a JSON array, no markdown fences, no explanation. Example:
[{"ticker":"NVDA","description":"NVIDIA CORP","type":"purchase","transaction_date":"2026-02-10","amount_range_min":1000001,"amount_range_max":5000000}]

Be thorough - scan the entire text. Include ALL stock transactions >= $100,001.`;

async function repromptFilingTicker(
  client: ReturnType<typeof initAnthropic>,
  trade: { ticker: string; description: string }
): Promise<string | null> {
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 64,
    messages: [
      {
        role: "user",
        content: `The ticker "${trade.ticker}" was extracted from a financial disclosure for "${trade.description}" but does not exist on any major US exchange. What is the correct NYSE/NASDAQ ticker symbol? Respond with ONLY the ticker (e.g., "AAPL") or "NONE" if there is no valid ticker.`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.trim().toUpperCase();
  if (text === "NONE" || !text) return null;
  return validateTicker(text);
}

async function extractTrades(pdfBuffer: Buffer, fileDate: string): Promise<FilingTrade[]> {
  const client = initAnthropic();
  const pdfText = await extractTextFromPdf(pdfBuffer);

  const stream = client.messages.stream({
    model: "claude-opus-4-6",
    max_tokens: 32768,
    messages: [
      {
        role: "user",
        content: `${EXTRACTION_PROMPT}\n\n--- FILING TEXT ---\n${pdfText}\n\nRespond with ONLY the JSON array, starting with [`,
      },
    ],
  });

  const response = await stream.finalMessage();
  console.log(`Opus response: stop_reason=${response.stop_reason}, usage=${JSON.stringify(response.usage)}`);
  let responseText = response.content[0].type === "text" ? response.content[0].text : "";
  responseText = responseText.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

  // Extract JSON array if model included surrounding text
  const arrayMatch = responseText.match(/\[[\s\S]*\]/);
  if (!arrayMatch) {
    console.error("Failed to find JSON array in response:", responseText.slice(0, 500));
    throw new Error("Could not extract JSON array from Opus response");
  }

  const rawTrades: Omit<FilingTrade, "file_date" | "ticker_price_on_transaction_date">[] = JSON.parse(arrayMatch[0]);

  // Filter out bonds/notes that slipped through the prompt
  const BOND_PATTERN = /\b(NOTES?|DUE|BONDS?|DEBENTURES?|TREASURY|T-BILL|T-NOTE)\b|\d+\.\d+\s*%/i;
  const stockTrades = rawTrades.filter((t) => {
    if (BOND_PATTERN.test(t.description)) {
      console.log(`Filtered out bond/note: ${t.description}`);
      return false;
    }
    return true;
  });

  // Deduplicate by unique key
  const seen = new Set<string>();
  const trades = stockTrades.filter((t) => {
    const key = `${t.ticker}#${t.transaction_date}#${t.type}#${t.amount_range_min}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  console.log(`Extracted ${rawTrades.length} trades, filtered ${rawTrades.length - stockTrades.length} bonds/notes, ${trades.length} unique stock trades >= $100K`);

  // Validate tickers via Yahoo Finance
  const validatedTrades: typeof trades = [];
  for (const trade of trades) {
    const validTicker = await validateTicker(trade.ticker);
    if (validTicker) {
      trade.ticker = validTicker;
      validatedTrades.push(trade);
    } else {
      // Re-prompt to get correct ticker
      console.log(`Invalid ticker "${trade.ticker}" for "${trade.description}", re-prompting...`);
      const corrected = await repromptFilingTicker(client, trade);
      if (corrected) {
        trade.ticker = corrected;
        validatedTrades.push(trade);
      } else {
        console.log(`Could not resolve ticker for "${trade.description}", skipping`);
      }
    }
  }

  console.log(`${validatedTrades.length} trades with valid tickers (${trades.length - validatedTrades.length} dropped)`);

  return validatedTrades.map((t) => ({
    ...t,
    file_date: fileDate,
    ticker_price_on_transaction_date: null,
  }));
}

async function fetchHistoricalPrice(ticker: string, date: string): Promise<number | null> {
  try {
    const d = new Date(date);
    const period1 = Math.floor(d.getTime() / 1000);
    const period2 = period1 + 86400;

    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${period1}&period2=${period2}&interval=1d`;
    const response = await fetch(url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as any;
    const close = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close?.[0];
    return close != null ? Math.round(close * 100) / 100 : null;
  } catch {
    return null;
  }
}

async function enrichWithPrices(trades: FilingTrade[]): Promise<FilingTrade[]> {
  const priceCache = new Map<string, number | null>();

  for (const trade of trades) {
    const cacheKey = `${trade.ticker}:${trade.transaction_date}`;
    if (!priceCache.has(cacheKey)) {
      const price = await fetchHistoricalPrice(trade.ticker, trade.transaction_date);
      priceCache.set(cacheKey, price);
    }
    trade.ticker_price_on_transaction_date = priceCache.get(cacheKey) ?? null;
  }

  return trades;
}

function formatAmount(min: number): string {
  if (min >= 25_000_001) return "$25M+";
  if (min >= 5_000_001) return "$5M+";
  if (min >= 1_000_001) return "$1M+";
  if (min >= 500_001) return "$500K+";
  if (min >= 250_001) return "$250K+";
  return "$100K+";
}

// Trump's largest disclosed purchases, ranked by dollar amount (highest first).
function topPurchases(trades: FilingTrade[], n: number): FilingTrade[] {
  return trades
    .filter((t) => t.type === "purchase")
    .sort(
      (a, b) =>
        b.amount_range_min - a.amount_range_min ||
        b.amount_range_max - a.amount_range_max
    )
    .slice(0, n);
}

// "NVDA — $1M+ (NVIDIA CORP)"
function formatPurchaseLine(trade: FilingTrade): string {
  const amount = formatAmount(trade.amount_range_min);
  return trade.description
    ? `${trade.ticker} — ${amount} (${trade.description})`
    : `${trade.ticker} — ${amount}`;
}

async function sendFilingAlert(
  fileDate: string,
  trades: FilingTrade[],
  testMode: boolean = false
): Promise<void> {
  const userKey = await getSSMParam(`${SSM_PREFIX}/${testMode ? "pushover-owner-key" : "pushover-group-key"}`, true);
  const apiToken = await getSSMParam(`${SSM_PREFIX}/pushover-api-token`, true);
  if (!userKey || !apiToken) {
    console.log("Pushover credentials not found, skipping filing alert");
    return;
  }

  const totalPurchases = trades.filter((t) => t.type === "purchase").length;
  const totalSales = trades.length - totalPurchases;
  const tickers = [...new Set(trades.map((t) => t.ticker))];
  const top = topPurchases(trades, TOP_PURCHASES_COUNT);

  const lines = [`${totalPurchases} purchase(s), ${totalSales} sale(s)`];
  if (top.length > 0) {
    lines.push("", "Top purchases:");
    top.forEach((t, i) => lines.push(`${i + 1}. ${formatPurchaseLine(t)}`));
  }
  lines.push("", `Tickers: ${tickers.join(", ")}`, "", `${SITE_URL}/feed`);

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: apiToken,
      user: userKey,
      title: `${testMode ? "[TEST] " : ""}278-T Filing (${fileDate}) — ${trades.length} trades`,
      message: lines.join("\n"),
      url: `${SITE_URL}/feed`,
      url_title: "View Signal Feed",
      priority: 0,
      sound: "persistent",
    }),
  });

  if (!response.ok) {
    console.error(`Pushover alert failed: ${response.status} ${await response.text()}`);
  } else {
    console.log("Filing alert sent via Pushover");
  }
}

function buildFilingEmailHtml(fileDate: string, trades: FilingTrade[]): string {
  const totalPurchases = trades.filter((t) => t.type === "purchase").length;
  const totalSales = trades.length - totalPurchases;
  const tickers = [...new Set(trades.map((t) => t.ticker))];
  const top = topPurchases(trades, TOP_PURCHASES_COUNT);

  const purchaseRows = top
    .map((t, i) => {
      const amount = formatAmount(t.amount_range_min);
      return `<tr>
        <td style="padding:8px 10px;color:#5A5A78;font-size:13px;width:24px;">${i + 1}</td>
        <td style="padding:8px 10px;">
          <span style="color:#FF6B2C;font-weight:800;font-size:15px;">${escapeHtml(t.ticker)}</span>
          ${t.description ? `<span style="color:#5A5A78;font-size:12px;margin-left:8px;">${escapeHtml(t.description)}</span>` : ""}
        </td>
        <td style="padding:8px 10px;text-align:right;color:#2ED573;font-weight:700;font-size:14px;white-space:nowrap;">${amount}</td>
      </tr>`;
    })
    .join("");

  const purchasesTable =
    top.length > 0
      ? `<div style="color:#B0B0C8;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">Top ${top.length} purchase${top.length === 1 ? "" : "s"} by amount</div>
         <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:20px;">${purchaseRows}</table>`
      : "";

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
        <!-- Filing Card -->
        <tr><td style="background:#16162A;border-radius:10px;border:1px solid #1E1E32;padding:24px;">
          <div style="font-size:20px;font-weight:800;color:#FFFFFF;letter-spacing:-0.02em;margin-bottom:4px;">New 278-T Disclosure</div>
          <div style="color:#5A5A78;font-size:13px;margin-bottom:16px;">Filed ${escapeHtml(fileDate)}</div>
          <div style="color:#B0B0C8;font-size:14px;margin-bottom:20px;">
            ${totalPurchases} purchase${totalPurchases === 1 ? "" : "s"}, ${totalSales} sale${totalSales === 1 ? "" : "s"} across ${tickers.length} ticker${tickers.length === 1 ? "" : "s"}.
          </div>
          ${purchasesTable}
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

async function sendFilingEmail(
  fileDate: string,
  trades: FilingTrade[],
  testMode: boolean = false
): Promise<void> {
  const resendApiKey = await getSSMParam(`${SSM_PREFIX}/resend-api-key`, true);
  if (!resendApiKey) {
    console.log("Resend API key not found in SSM, skipping filing email");
    return;
  }

  const recipients = await resolveEmailRecipients(testMode);
  if (recipients.length === 0) return;

  const totalPurchases = trades.filter((t) => t.type === "purchase").length;
  const totalSales = trades.length - totalPurchases;
  const top = topPurchases(trades, TOP_PURCHASES_COUNT);

  const textLines = [
    `New 278-T disclosure filed ${fileDate}`,
    `${totalPurchases} purchase(s), ${totalSales} sale(s)`,
  ];
  if (top.length > 0) {
    textLines.push("", "Top purchases:");
    top.forEach((t, i) => textLines.push(`${i + 1}. ${formatPurchaseLine(t)}`));
  }
  textLines.push("", `View the signal feed: ${SITE_URL}/feed`);

  console.log(`Sending filing email to ${recipients.length} subscriber(s)`);

  await sendBulkEmail({
    resendApiKey,
    recipients,
    subject: `${testMode ? "[TEST] " : ""}New Trump 278-T Disclosure (${fileDate})`,
    html: buildFilingEmailHtml(fileDate, trades),
    text: textLines.join("\n"),
  });
}

async function writeEvents(trades: FilingTrade[]): Promise<void> {
  for (const trade of trades) {
    const eventType = trade.type === "purchase" ? "stock_purchase" : "stock_sell";
    const sortKey = `${eventType}#${trade.transaction_date}#${trade.amount_range_min}`;

    await writeEvent(EVENTS_TABLE, trade.ticker, sortKey, eventType, trade.transaction_date, {
      description: trade.description,
      transaction_date: trade.transaction_date,
      file_date: trade.file_date,
      amount_range_min: trade.amount_range_min,
      amount_range_max: trade.amount_range_max,
      price_at_event: trade.ticker_price_on_transaction_date,
    });

    console.log(`Event created: ${trade.ticker} ${sortKey}`);
  }
}

async function processSingleFiling(bucket: string, key: string, fileDate: string, testMode: boolean = false): Promise<FilingTrade[]> {
  console.log(`Processing filing: s3://${bucket}/${key} (filed: ${fileDate})`);

  // Step 1: Download PDF from S3
  console.log("Downloading PDF from S3...");
  const pdfBuffer = await downloadPdf(bucket, key);
  console.log(`Downloaded ${(pdfBuffer.length / 1024 / 1024).toFixed(1)}MB PDF`);

  // Step 2: Extract text from PDF, then extract trades via Claude Opus
  console.log("Extracting trades via text extraction + Claude Opus...");
  const trades = await extractTrades(pdfBuffer, fileDate);

  // Step 3: Enrich with historical prices
  console.log("Fetching historical prices...");
  const enrichedTrades = await enrichWithPrices(trades);

  // Step 4: Write events to DynamoDB
  console.log("Writing events to DynamoDB...");
  await writeEvents(enrichedTrades);

  // Step 5: Send one consolidated Pushover + email per filing, then trigger
  // signal generation per ticker. Per-ticker emails are suppressed since this
  // filing's email already covers every stock in the disclosure.
  if (enrichedTrades.length > 0) {
    const tickers = [...new Set(enrichedTrades.map((t) => t.ticker))];
    await sendFilingAlert(fileDate, enrichedTrades, testMode);
    await sendFilingEmail(fileDate, enrichedTrades, testMode);

    for (const ticker of tickers) {
      await sendSignalGenMessage(ticker, { test: testMode, suppressEmail: true });
    }
  } else {
    console.log("No trades found, skipping notifications and signal gen.");
  }

  console.log(`Done. Processed ${enrichedTrades.length} trades from ${key}.`);
  return enrichedTrades;
}

export async function handler(event: LambdaEvent): Promise<{ trades: FilingTrade[]; count: number }> {
  // Load API key from SSM
  const apiKey = await getSSMParam(`${SSM_PREFIX}/anthropic-api-key`, true);
  if (apiKey) {
    process.env.ANTHROPIC_API_KEY = apiKey;
  }

  const testMode = event.test ?? false;
  if (testMode) console.log("*** TEST MODE — notifications only sent to owner ***");

  // Single file mode
  if (event.key) {
    const fileDate = event.file_date || parseDateFromKey(event.key);
    const trades = await processSingleFiling(event.bucket, event.key, fileDate, testMode);
    return { trades, count: trades.length };
  }

  // Bulk mode: process all PDFs in the bucket
  console.log(`Bulk mode: listing all PDFs in s3://${event.bucket}/`);
  const keys = await listPdfs(event.bucket);
  console.log(`Found ${keys.length} PDFs to process.`);

  const allTrades: FilingTrade[] = [];
  for (const key of keys) {
    try {
      const fileDate = parseDateFromKey(key);
      const trades = await processSingleFiling(event.bucket, key, fileDate, testMode);
      allTrades.push(...trades);
    } catch (err) {
      console.error(`Failed to process ${key}:`, err);
    }
  }

  console.log(`Bulk processing complete. ${allTrades.length} total trades from ${keys.length} filings.`);
  return { trades: allTrades, count: allTrades.length };
}
