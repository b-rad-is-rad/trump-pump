import Anthropic from "@anthropic-ai/sdk";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, BatchWriteCommand } from "@aws-sdk/lib-dynamodb";
// Import from lib directly to skip index.js which tries to load a test PDF
import pdfParse from "pdf-parse/lib/pdf-parse.js";

const SSM_PREFIX = "/trump-pump";
const TABLE_NAME = process.env.TABLE_NAME || "trump-stock-filings";

const ssm = new SSMClient({});
const s3 = new S3Client({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

let anthropic: Anthropic | null = null;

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
  key: string;
  file_date: string; // date the 278-T was filed, e.g. "2026-05-08"
}

async function getSSMParam(name: string, decrypt = false): Promise<string | null> {
  try {
    const result = await ssm.send(
      new GetParameterCommand({ Name: name, WithDecryption: decrypt })
    );
    return result.Parameter?.Value ?? null;
  } catch {
    return null;
  }
}

function initAnthropic(): Anthropic {
  if (anthropic) return anthropic;
  anthropic = new Anthropic();
  return anthropic;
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
  console.log(`Extracted ${result.numpages} pages, kept ${keptPages} pages with >= $500K transactions`);
  console.log(`Text size: ${fullText.length} chars (filtered from ${result.text.length} chars)`);
  return fullText;
}

const EXTRACTION_PROMPT = `Analyze the following extracted text from an OGE Form 278-T financial disclosure. Extract ALL transactions (purchases and sales) with an amount of $500,001 or higher.

For each transaction, provide:
- ticker: The stock ticker symbol (e.g., NVDA, MSFT, AAPL). For ETFs, use the correct ETF ticker (e.g., VOO, SPY, IVV). You must map the company/fund name to its correct ticker.
- description: The name as it appears in the filing
- type: "purchase" or "sale"
- transaction_date: The date in YYYY-MM-DD format
- amount_range_min: The minimum of the disclosed range as a number (e.g., 500001, 1000001, 5000001)
- amount_range_max: The maximum of the disclosed range as a number (e.g., 1000000, 5000000, 25000000)

The amount ranges used in 278-T forms are:
- $500,001 - $1,000,000
- $1,000,001 - $5,000,000
- $5,000,001 - $25,000,000
- $25,000,001 - $50,000,000

Respond with ONLY a JSON array, no markdown fences, no explanation. Example:
[{"ticker":"NVDA","description":"NVIDIA CORP","type":"purchase","transaction_date":"2026-02-10","amount_range_min":1000001,"amount_range_max":5000000}]

Be thorough - scan the entire text. Include ALL transactions >= $500,001.`;

async function extractTrades(pdfBuffer: Buffer, fileDate: string): Promise<FilingTrade[]> {
  const client = initAnthropic();
  const pdfText = await extractTextFromPdf(pdfBuffer);

  const response = await client.messages.create({
    model: "claude-opus-4-20250514",
    max_tokens: 16384,
    messages: [
      {
        role: "user",
        content: `${EXTRACTION_PROMPT}\n\n--- FILING TEXT ---\n${pdfText}`,
      },
      {
        role: "assistant",
        content: "[",
      },
    ],
  });

  let responseText = response.content[0].type === "text" ? response.content[0].text : "";
  responseText = "[" + responseText;
  responseText = responseText.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

  // Extract JSON array if model included surrounding text
  const arrayMatch = responseText.match(/\[[\s\S]*\]/);
  if (!arrayMatch) {
    console.error("Failed to find JSON array in response:", responseText.slice(0, 500));
    throw new Error("Could not extract JSON array from Opus response");
  }

  const rawTrades: Omit<FilingTrade, "file_date" | "ticker_price_on_transaction_date">[] = JSON.parse(arrayMatch[0]);

  // Deduplicate by the DynamoDB key: ticker + sort_key
  const seen = new Set<string>();
  const trades = rawTrades.filter((t) => {
    const key = `${t.ticker}#${t.transaction_date}#${t.type}#${t.amount_range_min}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  console.log(`Extracted ${rawTrades.length} trades, ${trades.length} unique >= $500K`);

  return trades.map((t) => ({
    ...t,
    file_date: fileDate,
    ticker_price_on_transaction_date: null,
  }));
}

async function fetchHistoricalPrice(ticker: string, date: string): Promise<number | null> {
  try {
    // Yahoo Finance historical: use period1/period2 as unix timestamps
    // We want the closing price on the given date
    const d = new Date(date);
    const period1 = Math.floor(d.getTime() / 1000);
    const period2 = period1 + 86400; // next day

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
  // Dedupe price lookups: same ticker + same date only needs one fetch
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

async function writeToDynamo(trades: FilingTrade[]): Promise<void> {
  // DynamoDB BatchWrite supports max 25 items per request
  const batches: FilingTrade[][] = [];
  for (let i = 0; i < trades.length; i += 25) {
    batches.push(trades.slice(i, i + 25));
  }

  for (const batch of batches) {
    let unprocessed: Record<string, any[]> | undefined = {
      [TABLE_NAME]: batch.map((trade) => ({
        PutRequest: {
          Item: {
            ticker: trade.ticker,
            sort_key: `${trade.transaction_date}#${trade.type}#${trade.amount_range_min}`,
            transaction_date: trade.transaction_date,
            description: trade.description,
            type: trade.type,
            file_date: trade.file_date,
            amount_range_min: trade.amount_range_min,
            amount_range_max: trade.amount_range_max,
            ticker_price_on_transaction_date: trade.ticker_price_on_transaction_date,
          },
        },
      })),
    };

    let retries = 0;
    const maxRetries = 5;

    while (unprocessed && Object.keys(unprocessed).length > 0) {
      const result = await ddb.send(
        new BatchWriteCommand({ RequestItems: unprocessed })
      );

      unprocessed = result.UnprocessedItems as Record<string, any[]> | undefined;

      if (unprocessed && Object.keys(unprocessed).length > 0) {
        retries++;
        if (retries >= maxRetries) {
          const remaining = Object.values(unprocessed).flat().length;
          throw new Error(`Failed to write ${remaining} items after ${maxRetries} retries`);
        }
        // Exponential backoff
        await new Promise((r) => setTimeout(r, 100 * Math.pow(2, retries)));
      }
    }

    console.log(`Wrote batch of ${batch.length} trades to DynamoDB`);
  }
}

export async function handler(event: LambdaEvent): Promise<{ trades: FilingTrade[]; count: number }> {
  console.log(`Processing filing: s3://${event.bucket}/${event.key} (filed: ${event.file_date})`);

  // Load API key from SSM
  const apiKey = await getSSMParam(`${SSM_PREFIX}/anthropic-api-key`, true);
  if (apiKey) {
    process.env.ANTHROPIC_API_KEY = apiKey;
  }

  // Step 1: Download PDF from S3
  console.log("Downloading PDF from S3...");
  const pdfBuffer = await downloadPdf(event.bucket, event.key);
  console.log(`Downloaded ${(pdfBuffer.length / 1024 / 1024).toFixed(1)}MB PDF`);

  // Step 2: Extract text from PDF, then extract trades via Claude Opus
  console.log("Extracting trades via text extraction + Claude Opus...");
  const trades = await extractTrades(pdfBuffer, event.file_date);

  // Step 3: Enrich with historical prices
  console.log("Fetching historical prices...");
  const enrichedTrades = await enrichWithPrices(trades);

  // Step 4: Write to DynamoDB
  console.log("Writing trades to DynamoDB...");
  await writeToDynamo(enrichedTrades);

  console.log(`Done. Processed ${enrichedTrades.length} trades from filing.`);
  return { trades: enrichedTrades, count: enrichedTrades.length };
}
