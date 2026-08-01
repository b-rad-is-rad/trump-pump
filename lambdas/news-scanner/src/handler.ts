import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { neon } from "@neondatabase/serverless";
import { getSSMParam, putSSMParam } from "../../shared/ssm";
import { initAnthropic } from "../../shared/anthropic";
import { eventExists, writeEvent } from "../../shared/events";
import { sendSignalGenMessage } from "../../shared/sqs";
import { validateTicker, fetchPrice } from "../../shared/ticker";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const SSM_PREFIX = "/trump-pump";
const TABLE_NAME = process.env.TABLE_NAME || "trump-pump-events";

interface FeedConfig {
  id: string;
  name: string;
  url: string;
}

const FEEDS: FeedConfig[] = [
  { id: "fox-news", name: "Fox News Politics", url: "https://moxie.foxnews.com/google-publisher/politics.xml" },
  { id: "nyt", name: "NYT Politics", url: "https://rss.nytimes.com/services/xml/rss/nyt/Politics.xml" },
  { id: "cnbc-politics", name: "CNBC Politics", url: "https://www.cnbc.com/id/10000113/device/rss/rss.html" },
  { id: "cnbc-finance", name: "CNBC Finance", url: "https://www.cnbc.com/id/10000664/device/rss/rss.html" },
  { id: "cnbc-business", name: "CNBC Business", url: "https://www.cnbc.com/id/10001147/device/rss/rss.html" },
];

const TRUMP_KEYWORDS = [
  "trump",
  "president",
  "white house",
  "potus",
  "administration",
  "oval office",
  "mar-a-lago",
];

interface Article {
  guid: string;
  title: string;
  description: string;
  pubDate: string;
  feedId: string;
  url: string;
}

interface HaikuResult {
  is_signal: boolean;
  event_types: string[];
  ticker: string | null;
  company_name: string | null;
  signal_rating: number;
  reasoning: string;
  event_date: string;
  // Catalyst direction for the company's stock. Only "bullish" catalysts bump
  // the signal level — a catalyst is a *positive* pump event by definition, so
  // bearish/neutral government action (fines, adverse rulings, compliance
  // burdens) must not raise the level. Absent on endorsement/macro results.
  direction?: "bullish" | "bearish" | "neutral";
}

// --- RSS Parsing ---

function parseArticles(xml: string, feedId: string): Article[] {
  const articles: Article[] = [];
  const items = xml.split("<item>").slice(1);

  for (const item of items) {
    const guid =
      item.match(/<guid[^>]*>(.*?)<\/guid>/s)?.[1]?.trim() ??
      item.match(/<link>(.*?)<\/link>/s)?.[1]?.trim() ??
      "";
    const title =
      item.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/s)?.[1] ??
      item.match(/<title>(.*?)<\/title>/s)?.[1] ??
      "";
    const description =
      item.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/s)?.[1] ??
      item.match(/<description>(.*?)<\/description>/s)?.[1] ??
      "";
    const pubDate = item.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1] ?? "";
    const url =
      item.match(/<link>(.*?)<\/link>/s)?.[1]?.trim() ?? guid;

    if (guid && title) {
      articles.push({ guid, title, description, pubDate, feedId, url });
    }
  }

  return articles;
}

async function fetchFeed(feed: FeedConfig): Promise<Article[]> {
  try {
    const response = await fetch(feed.url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) {
      console.error(`Failed to fetch ${feed.name}: ${response.status}`);
      return [];
    }
    const xml = await response.text();
    return parseArticles(xml, feed.id);
  } catch (err) {
    console.error(`Error fetching ${feed.name}:`, err);
    return [];
  }
}

// --- Filtering ---

function getNewArticles(articles: Article[], lastSeenGuid: string | null): Article[] {
  if (!lastSeenGuid) {
    // First run: process only the latest article to avoid a flood
    return articles.length > 0 ? [articles[0]] : [];
  }

  const newArticles: Article[] = [];
  for (const article of articles) {
    if (article.guid === lastSeenGuid) break;
    newArticles.push(article);
  }
  return newArticles;
}

function passesTrumpFilter(article: Article): boolean {
  const text = `${article.title} ${article.description}`.toLowerCase();
  return TRUMP_KEYWORDS.some((kw) => text.includes(kw));
}

// --- AI Analysis ---

async function analyzeArticle(article: Article): Promise<HaikuResult> {
  const client = initAnthropic();

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this news article for stock-relevant signals related to Trump.

Event types (return ALL that apply):
- "endorsement" — Trump PERSONALLY and DIRECTLY communicating positive sentiment toward a specific publicly traded company. This must be something Trump himself said or wrote — e.g. a Truth Social post, a statement at a rally or press conference, or a direct quote praising or promoting the company. Do NOT classify the following as an endorsement:
    • Articles merely REPORTING that Trump bought, sold, owns, or disclosed a position in a company's stock. Trump's own trading activity is captured separately and owning/buying shares is NOT an endorsement.
    • Third-party reporting, analysis, or commentary about Trump and a company where Trump did not himself make a direct positive statement.
- "visit" — Trump visiting a company, meeting with its CEO/leadership, or touring its facilities
- "macro_bullish" — Trump taking a major policy action or involved in a geopolitical event that could materially affect the US stock market (e.g., peace deals, de-escalation, tariff changes, trade deals, interest rate changes, deregulation). Use ticker "SPY" for these.

An article can match multiple event types (e.g., visiting a company AND endorsing it).

Title: "${article.title}"
Description: "${article.description}"
Published: ${article.pubDate}

Respond in JSON only (no markdown, no code fences):
{
  "is_signal": boolean,
  "event_types": ["endorsement", "visit", "macro_bullish"],
  "ticker": "SYMBOL" or null,
  "company_name": "Company Name" or null,
  "signal_rating": 1-3,
  "reasoning": "brief factual summary of what happened",
  "event_date": "YYYY-MM-DD"
}

Rating scale (based on significance of the event):
1 = Casual mention or minor statement
2 = Strong, emphatic statement or clear policy direction
3 = Major announcement or decisive action taken (e.g., deal signed, strikes cancelled, executive order issued)

For event_date, use the article's publication date in YYYY-MM-DD format.

IMPORTANT: The "reasoning" field must be a neutral, factual summary of what happened. Do NOT include any opinion on whether the event is bullish, bearish, or how it might affect stock prices. Simply describe the event itself.

If the article does not contain a stock-relevant signal, set is_signal to false, event_types to [], ticker to null, and signal_rating to 0.

Only identify real stock tickers on major US exchanges (NYSE, NASDAQ). For broad market signals, always use "SPY". Be precise with ticker mapping.`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

  try {
    return JSON.parse(text);
  } catch {
    return {
      is_signal: false,
      event_types: [],
      ticker: null,
      company_name: null,
      signal_rating: 0,
      reasoning: "Failed to parse AI response",
      event_date: "",
    };
  }
}

async function repromptTicker(article: Article, result: HaikuResult): Promise<string | null> {
  const client = initAnthropic();
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 64,
    messages: [
      {
        role: "user",
        content: `You previously analyzed this article and returned ticker "${result.ticker}" but that ticker does not exist on any major US exchange.

Title: "${article.title}"
Your reasoning: "${result.reasoning}"

What is the correct NYSE/NASDAQ ticker symbol for this company? Respond with ONLY the ticker symbol (e.g., "AAPL") or "NONE" if there is no valid ticker.`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.trim().toUpperCase();
  if (text === "NONE" || !text) return null;
  return validateTicker(text);
}

// --- Tracked Tickers ---

interface TrackedTicker {
  ticker: string;
  keywords: string[]; // lowercase keywords to match articles against
}

async function getTrackedTickers(): Promise<TrackedTicker[]> {
  // Watch for catalysts only on tickers that are "in play": those at a live
  // signal level of L2+ (endorsement/visit/convergence — this follows the
  // emitter's decay window, so tickers drop off the watch list automatically
  // as their signals age out), plus Trump's 20 largest net-buyer positions
  // (his biggest bets, where federal action is most likely to matter — a
  // catalyst here can push an otherwise filing-only L1 name up to L2).
  //
  // Deliberately NOT every ticker in the events table: the 278-T filings alone
  // cover ~300 disclosed holdings, and watching all of them makes the keyword
  // pre-filter match nearly every article and blows up the per-run Haiku spend.
  const databaseUrl = await getSSMParam(`${SSM_PREFIX}/neon-database-url`, true);
  if (!databaseUrl) {
    console.error("neon-database-url not found in SSM; skipping catalyst pass");
    return [];
  }

  // The top-20-by-net select is wrapped in a subquery so its ORDER BY/LIMIT
  // stay scoped to that arm. A bare `... UNION ... ORDER BY net_position` would
  // bind the ORDER BY to the whole union, whose output columns are only
  // (ticker, company_name) — Postgres then errors that net_position "does not
  // exist".
  const sql = neon(databaseUrl);
  const rows = (await sql`
    SELECT ticker, company_name FROM signals WHERE level >= 2
    UNION
    SELECT ticker, company_name FROM (
      SELECT ticker, company_name, net_position FROM signals
        WHERE net_position > 0 ORDER BY net_position DESC LIMIT 20
    ) AS top_holdings
  `) as { ticker: string; company_name: string | null }[];

  return rows.map(({ ticker, company_name }) => {
    // Build keyword list: ticker symbol + company name (+ its first word, e.g.
    // "Dell Technologies" → "dell") so the pre-filter can match articles.
    const keywords = [ticker.toLowerCase()];
    if (company_name) {
      keywords.push(company_name.toLowerCase());
      const firstWord = company_name.split(/\s+/)[0];
      if (firstWord.length >= 4) keywords.push(firstWord.toLowerCase());
    }
    return { ticker, keywords: [...new Set(keywords)] };
  });
}

// --- Catalyst Analysis ---

async function analyzeCatalyst(article: Article, tracked: TrackedTicker[]): Promise<HaikuResult> {
  const client = initAnthropic();

  const tickerList = tracked.map((t) => `${t.ticker} (${t.keywords.filter(k => k !== t.ticker.toLowerCase()).join(", ")})`).join("; ");

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this news article for concrete, factual events involving U.S. FEDERAL GOVERNMENT ACTION or TRUMP-RELATED activity affecting any of these companies: ${tickerList}

SCOPE — federal only: only U.S. federal-level action counts — the President or his administration, Congress, or federal agencies/courts (e.g. SEC, FTC, DOJ, FDA, DoD, FCC, federal courts). State, regional, and local government activity (state legislatures, governors, city/county governments, state courts, state attorneys general) does NOT qualify, even when it directly involves one of these companies.

Only flag articles where a SPECIFIC FEDERAL GOVERNMENT OR TRUMP-RELATED EVENT HAS ALREADY HAPPENED OR BEEN OFFICIALLY ANNOUNCED. Examples:
- A federal government contract has been awarded to the company
- A federal executive order, law, or policy change benefits or impacts the company
- A federal regulatory approval or ruling has been issued affecting the company
- A tariff, trade deal, or sanctions action impacts the company
- Trump or his administration has taken action involving the company
- A federal military or defense procurement decision has been made

Do NOT flag:
- State, regional, or local government action (state legislatures, governors, city/county councils, state courts, or state attorneys general). Only U.S. FEDERAL-level action counts.
- A federal court ruling or federal action that merely permits, blocks, or concerns a STATE or LOCAL law or matter — the underlying substance is state/local, not federal policy (e.g. the Supreme Court letting a state law take effect).
- Investigations or speculative endeavours that may not have any impact on a company.
- Commentary or opinion that relates to a copany.
- Political events that are not direct governmental policies or orders.
- Company business decisions with no government involvement (new products, store openings, partnerships, hiring, strategy changes)
- Speculation, opinion, or analysis pieces
- Industry trends or market commentary
- Rumors or unnamed sources predicting future events
- General coverage of a sector (e.g., "AI is booming")
- Analyst opinions, price targets, or upgrades
- Articles that merely mention a company in passing
- Earnings results or financial performance reports

Title: "${article.title}"
Description: "${article.description}"
Published: ${article.pubDate}

Respond in JSON only (no markdown, no code fences):
{
  "is_signal": boolean,
  "event_types": ["catalyst"],
  "ticker": "SYMBOL" or null,
  "company_name": "Company Name" or null,
  "signal_rating": 1-3,
  "direction": "bullish" | "bearish" | "neutral",
  "reasoning": "brief factual summary of what happened",
  "event_date": "YYYY-MM-DD"
}

Rating scale:
1 = Notable but routine (e.g., small contract, expected earnings beat)
2 = Significant development (major contract, surprising regulatory action)
3 = Transformative event (massive deal, landmark ruling, major policy shift)

"direction" — the event's likely effect on the company's stock/business:
- "bullish" — favorable (contract won, favorable ruling, beneficial policy, sanctions relief on a rival, deregulation helping the company)
- "bearish" — adverse (fine/penalty, antitrust or unfavorable ruling, new compliance burden, tariff/sanctions hitting the company, forced divestiture)
- "neutral" — unclear or no directional read
Judge direction honestly; a new regulatory burden or adverse ruling is "bearish" even if it's a major event.

IMPORTANT: The "reasoning" field must be a neutral, factual summary of what happened — no opinion or price speculation in the prose. The bullish/bearish judgment goes ONLY in the "direction" field, not the reasoning.

If the article is speculative, opinion-based, or does not describe a concrete event, set is_signal to false.

IMPORTANT: The ticker MUST be one of: ${tracked.map(t => t.ticker).join(", ")}`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

  try {
    return JSON.parse(text);
  } catch {
    return {
      is_signal: false,
      event_types: [],
      ticker: null,
      company_name: null,
      signal_rating: 0,
      reasoning: "Failed to parse AI response",
      event_date: "",
    };
  }
}

// --- Decay Sweep ---

// Signal levels only count events inside the signal-emitter's time window,
// but a ticker's level is only recomputed when a message arrives for it. This
// daily sweep re-enqueues every ticker so levels decay as events age out,
// even for tickers with no new activity. Deliberately unfiltered by date:
// fully-stale tickers are exactly the ones that need to decay.
async function runDailyDecaySweep(): Promise<void> {
  const sweepKey = `${SSM_PREFIX}/news-scanner/last-decay-sweep`;
  const lastSweep = await getSSMParam(sweepKey);
  const now = new Date();

  if (lastSweep) {
    const elapsed = now.getTime() - new Date(lastSweep).getTime();
    if (elapsed < 24 * 60 * 60 * 1000) return;
  }

  const tickers = new Set<string>();
  let lastKey: Record<string, unknown> | undefined;
  do {
    const result = await ddb.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        ProjectionExpression: "ticker",
        ExclusiveStartKey: lastKey,
      })
    );
    for (const item of result.Items ?? []) {
      if (item.ticker !== "_META") tickers.add(item.ticker as string);
    }
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);

  console.log(`Decay sweep: re-enqueueing ${tickers.size} ticker(s)`);
  for (const ticker of tickers) {
    await sendSignalGenMessage(ticker, { suppressEmail: true });
  }

  await putSSMParam(sweepKey, now.toISOString());
}

// --- Handler ---

export async function handler(): Promise<void> {
  console.log("Starting news scan...");

  const apiKey = await getSSMParam(`${SSM_PREFIX}/anthropic-api-key`, true);
  if (apiKey) {
    process.env.ANTHROPIC_API_KEY = apiKey;
  }

  // Fetch all feeds in parallel
  const feedResults = await Promise.all(FEEDS.map((feed) => fetchFeed(feed)));

  // Get tracked tickers for catalyst detection
  const trackedTickers = await getTrackedTickers();
  console.log(`Tracked tickers (${trackedTickers.length}): ${trackedTickers.map(t => t.ticker).join(", ")}`);

  let totalNew = 0;
  let totalFiltered = 0;
  let totalAnalyzed = 0;
  let eventsCreated = 0;
  let catalystAnalyzed = 0;

  for (let i = 0; i < FEEDS.length; i++) {
    const feed = FEEDS[i];
    const articles = feedResults[i];

    if (articles.length === 0) {
      console.log(`${feed.name}: no articles fetched`);
      continue;
    }

    // Get last seen ID for this feed
    const lastSeenKey = `${SSM_PREFIX}/news-scanner/last-seen/${feed.id}`;
    const lastSeenGuid = await getSSMParam(lastSeenKey);

    // Get new articles since last seen
    const newArticles = getNewArticles(articles, lastSeenGuid);
    totalNew += newArticles.length;

    if (newArticles.length === 0) {
      console.log(`${feed.name}: no new articles`);
      continue;
    }

    console.log(`${feed.name}: ${newArticles.length} new article(s)`);

    // Checkpoint the newest GUID BEFORE running the (expensive) AI analysis.
    // The feed is newest-first and only grows at the top, so "seen up to
    // articles[0]" is the correct high-water mark. Advancing it up front means
    // a mid-analysis timeout can't leave the pointer stale and cause the same
    // articles to be re-analyzed on every subsequent run (a Haiku-cost spiral).
    // Trade-off: a rare timeout skips analysis of this batch's unprocessed
    // articles rather than reprocessing them forever — the right call for a
    // best-effort news signal.
    await putSSMParam(lastSeenKey, articles[0].guid);

    // Pre-filter for Trump keywords
    const filtered = newArticles.filter(passesTrumpFilter);
    totalFiltered += filtered.length;

    console.log(`${feed.name}: ${filtered.length} passed Trump keyword filter`);

    // Analyze each filtered article
    for (const article of filtered) {
      console.log(`Analyzing: "${article.title.substring(0, 80)}..."`);
      totalAnalyzed++;

      const result = await analyzeArticle(article);

      if (!result.is_signal || !result.ticker || result.event_types.length === 0) {
        console.log(`  -> No signal`);
        continue;
      }

      // Validate ticker via Yahoo Finance; re-prompt AI if invalid
      const validTicker = await validateTicker(result.ticker);
      if (!validTicker) {
        console.log(`  -> Invalid ticker "${result.ticker}", re-prompting AI...`);
        const corrected = await repromptTicker(article, result);
        if (corrected) {
          result.ticker = corrected;
        } else {
          console.log(`  -> Re-prompt failed, skipping article`);
          continue;
        }
      } else {
        result.ticker = validTicker;
      }

      const priceAtEvent = await fetchPrice(result.ticker, result.event_date);
      const eventTypePriority = ["endorsement", "visit", "macro_bullish"];
      const eventType = eventTypePriority.find((t) => result.event_types.includes(t)) ?? result.event_types[0];
      const sortKey = `${eventType}#${result.event_date}`;
      const exists = await eventExists(TABLE_NAME, result.ticker, sortKey);

      if (exists) {
        console.log(`  -> Event already exists: ${result.ticker} ${sortKey}`);
      } else {
        await writeEvent(TABLE_NAME, result.ticker, sortKey, eventType, result.event_date, {
          ...result,
          source_feed: feed.id,
          article_title: article.title,
          article_url: article.url,
          price_at_event: priceAtEvent,
        });

        console.log(`  -> Created event: ${result.ticker} ${sortKey} (rating: ${result.signal_rating})`);
        eventsCreated++;
      }

      await sendSignalGenMessage(result.ticker);
    }

    // Catalyst pass: check non-Trump articles for tracked ticker news
    if (trackedTickers.length > 0) {
      const nonTrump = newArticles.filter((a) => !passesTrumpFilter(a));
      for (const article of nonTrump) {
        // Quick keyword check: does the article mention any tracked company?
        const text = `${article.title} ${article.description}`.toLowerCase();
        const mentionsTicker = trackedTickers.some((t) =>
          t.keywords.some((kw) => text.includes(kw))
        );
        if (!mentionsTicker) continue;

        console.log(`Catalyst check: "${article.title.substring(0, 80)}..."`);
        catalystAnalyzed++;

        const result = await analyzeCatalyst(article, trackedTickers);

        if (!result.is_signal || !result.ticker || result.event_types.length === 0) {
          console.log(`  -> No catalyst`);
          continue;
        }

        // A catalyst bumps the signal level UP, so only bullish (favorable)
        // events qualify. Bearish/neutral government action must not raise the
        // position — this system is long-only and has no bearish handling.
        if (result.direction !== "bullish") {
          console.log(`  -> Catalyst is ${result.direction ?? "undirected"}, not bullish — skipping`);
          continue;
        }

        // Validate ticker format
        const validCatalystTicker = await validateTicker(result.ticker);
        if (!validCatalystTicker) {
          console.log(`  -> Invalid catalyst ticker "${result.ticker}", skipping`);
          continue;
        }
        result.ticker = validCatalystTicker;

        // Verify the ticker is actually in our tracked list
        if (!trackedTickers.some((t) => t.ticker === result.ticker)) {
          console.log(`  -> Ticker ${result.ticker} not in tracked list, skipping`);
          continue;
        }

        const sortKey = `catalyst#${result.event_date}#${article.guid.substring(0, 40)}`;
        const exists = await eventExists(TABLE_NAME, result.ticker, sortKey);

        if (exists) {
          console.log(`  -> Catalyst already exists: ${result.ticker} ${sortKey}`);
          continue;
        }

        const catalystPrice = await fetchPrice(result.ticker, result.event_date);
        await writeEvent(TABLE_NAME, result.ticker, sortKey, "catalyst", result.event_date, {
          ...result,
          source_feed: feed.id,
          article_title: article.title,
          article_url: article.url,
          price_at_event: catalystPrice,
        });

        console.log(`  -> Catalyst created: ${result.ticker} ${sortKey} (rating: ${result.signal_rating})`);
        eventsCreated++;

        await sendSignalGenMessage(result.ticker);
      }
    }

  }

  await runDailyDecaySweep();

  console.log(
    `Scan complete. New: ${totalNew}, Filtered: ${totalFiltered}, Analyzed: ${totalAnalyzed}, Catalysts checked: ${catalystAnalyzed}, Events created: ${eventsCreated}`
  );
}
