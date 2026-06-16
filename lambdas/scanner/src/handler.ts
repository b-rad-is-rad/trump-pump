import { getSSMParam, putSSMParam } from "../../shared/ssm";
import { initAnthropic } from "../../shared/anthropic";
import { writeEventIfNew } from "../../shared/events";
import { sendSignalGenMessage } from "../../shared/sqs";
import { validateTicker, fetchPrice } from "../../shared/ticker";

const RSS_URL = "https://www.trumpstruth.org/feed";
const SSM_PREFIX = "/trump-pump";
const EVENTS_TABLE = process.env.EVENTS_TABLE || "trump-pump-events";

interface TruthPost {
  id: string;
  text: string;
  url: string;
  pubDate: string;
}

interface StockSentiment {
  isSignal: boolean;
  eventTypes: string[];
  ticker: string | null;
  rating: number;
  reasoning: string;
  quote: string;
}

async function fetchPosts(): Promise<TruthPost[]> {
  const response = await fetch(RSS_URL, {
    headers: { "User-Agent": "TrumpPump/1.0" },
  });

  if (!response.ok) {
    throw new Error(`RSS fetch failed: ${response.status}`);
  }

  const xml = await response.text();
  const posts: TruthPost[] = [];

  const items = xml.split("<item>").slice(1);
  for (const item of items) {
    const id = item.match(/<truth:originalId>(.*?)<\/truth:originalId>/)?.[1];
    const titleMatch = item.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/s);
    const text = titleMatch?.[1] ?? "";
    const url = item.match(/<truth:originalUrl>(.*?)<\/truth:originalUrl>/)?.[1] ?? "";
    const pubDate = item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] ?? "";

    if (id && text) {
      posts.push({ id, text, url, pubDate });
    }
  }

  return posts;
}

async function analyzePost(post: TruthPost): Promise<StockSentiment> {
  const client = initAnthropic();

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this Truth Social post by Donald Trump for stock-relevant signals.

Event types (return ALL that apply):
- "endorsement" — positive praise or endorsement of a specific publicly traded company
- "visit" — announcement or mention of visiting a company, meeting with its CEO/leadership, or touring its facilities
- "macro_bullish" — a major policy action or geopolitical event that could materially affect the US stock market (e.g., peace deals, de-escalation, tariff changes, trade deals, interest rate changes, deregulation). Use ticker "SPY" for these.

A post can match multiple event types (e.g., visiting a company AND endorsing it).

Post: "${post.text}"

Respond in JSON only (no markdown, no code fences):
{
  "isSignal": boolean,
  "eventTypes": ["endorsement", "visit", "macro_bullish"],
  "ticker": "SYMBOL" or null,
  "companyName": "Full Company Name" or null,
  "rating": 1-3,
  "reasoning": "brief factual summary of what happened",
  "quote": "the key phrase from the post"
}

Rating scale (based on significance of the event):
1 = Casual mention or minor statement
2 = Strong, emphatic statement with clear conviction
3 = Major announcement or decisive action taken (e.g., deal signed, strikes cancelled, executive order issued)

IMPORTANT: The "reasoning" field must be a neutral, factual summary of what Trump said or did. Do NOT include any opinion on whether the event is bullish, bearish, or how it might affect stock prices. Simply describe the event itself.

If the post contains no stock-relevant signal, set isSignal to false, eventTypes to [], ticker to null, and rating to 0.

Only identify real stock tickers that trade on major US exchanges (NYSE, NASDAQ). For broad market signals, always use "SPY".`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  // Strip markdown code fences if present
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
  try {
    return JSON.parse(text);
  } catch {
    return { isSignal: false, eventTypes: [], ticker: null, rating: 0, reasoning: "Failed to parse AI response", quote: "" };
  }
}

async function repromptTicker(post: TruthPost, sentiment: StockSentiment): Promise<string | null> {
  const client = initAnthropic();
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 64,
    messages: [
      {
        role: "user",
        content: `You previously analyzed this post and returned ticker "${sentiment.ticker}" but that ticker does not exist on any major US exchange.

Post: "${post.text}"
Your reasoning: "${sentiment.reasoning}"

What is the correct NYSE/NASDAQ ticker symbol for this company? Respond with ONLY the ticker symbol (e.g., "AAPL") or "NONE" if there is no valid ticker.`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.trim().toUpperCase();
  if (text === "NONE" || !text) return null;
  return validateTicker(text);
}

async function fetchStockPrice(ticker: string): Promise<string | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1d&interval=1d`;
    const response = await fetch(url, {
      headers: { "User-Agent": "TrumpPump/1.0" },
    });
    if (!response.ok) return null;
    const data = await response.json() as any;
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    return price != null ? `$${Number(price).toFixed(2)}` : null;
  } catch {
    return null;
  }
}

async function sendAlert(post: TruthPost, sentiment: StockSentiment): Promise<void> {
  const groupKey = await getSSMParam(`${SSM_PREFIX}/pushover-group-key`, true);
  const apiToken = await getSSMParam(`${SSM_PREFIX}/pushover-api-token`, true);
  if (!groupKey || !apiToken) throw new Error("Pushover credentials not found in SSM");

  const ratingStars = "!".repeat(sentiment.rating);
  const price = sentiment.ticker ? await fetchStockPrice(sentiment.ticker) : null;
  const message = [
    `"${sentiment.quote}"`,
    ``,
    `Reason: ${sentiment.reasoning}`,
    ...(price ? [`Current price: ${price}`] : []),
  ].join("\n");

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: apiToken,
      user: groupKey,
      title: `$${sentiment.ticker} [${sentiment.rating}/3] ${ratingStars}`,
      message,
      url: post.url,
      url_title: "View Post",
      priority: sentiment.rating >= 3 ? 1 : 0,
      sound: "persistent"
    }),
  });

  if (!response.ok) {
    throw new Error(`Pushover API error: ${response.status} ${await response.text()}`);
  }
}

async function sendOwnerNotification(title: string, message: string): Promise<void> {
  const ownerKey = await getSSMParam(`${SSM_PREFIX}/pushover-owner-key`, true);
  const apiToken = await getSSMParam(`${SSM_PREFIX}/pushover-api-token`, true);
  if (!ownerKey || !apiToken) {
    console.log("Owner key not configured, skipping owner notification.");
    return;
  }

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: apiToken,
      user: ownerKey,
      title,
      message,
      priority: -1,
      sound: "none",
    }),
  });

  if (!response.ok) {
    console.error(`Owner notification failed: ${response.status} ${await response.text()}`);
  }
}

async function checkHeartbeat(postsScanned: number, alertsSent: number): Promise<void> {
  const intervalHours = parseInt(process.env.HEARTBEAT_INTERVAL_HOURS || "24", 10);
  const heartbeatKey = `${SSM_PREFIX}/last-heartbeat`;
  const lastHeartbeat = await getSSMParam(heartbeatKey);
  const now = new Date();

  if (lastHeartbeat) {
    const elapsed = now.getTime() - new Date(lastHeartbeat).getTime();
    if (elapsed < intervalHours * 60 * 60 * 1000) return;
  }

  await sendOwnerNotification(
    "Trump Pump - Heartbeat",
    `Scanner is healthy.\nPosts scanned this run: ${postsScanned}\nAlerts sent this run: ${alertsSent}\nTime: ${now.toUTCString()}`
  );
  await putSSMParam(heartbeatKey, now.toISOString());
  console.log("Heartbeat sent.");
}

export async function handler(): Promise<void> {
  console.log("Starting Truth Social scan...");

  const apiKey = await getSSMParam(`${SSM_PREFIX}/anthropic-api-key`, true);
  if (apiKey) {
    process.env.ANTHROPIC_API_KEY = apiKey;
  }

  const lastSeenKey = `${SSM_PREFIX}/last-post-id`;
  const lastSeenId = await getSSMParam(lastSeenKey);

  const posts = await fetchPosts();
  if (posts.length === 0) {
    console.log("No posts in feed.");
    return;
  }

  const testMode = process.env.TEST_MODE === "true";

  // In test mode, just grab the latest post and send a test alert
  if (testMode) {
    const post = posts[0];
    console.log(`TEST MODE: Sending test alert for post ${post.id}: ${post.text.substring(0, 80)}...`);
    const testSentiment: StockSentiment = {
      isSignal: true,
      eventTypes: ["endorsement"],
      ticker: "AAPL",
      rating: 1,
      reasoning: "Test mode - E2E testing. Test stock price is always for $AAPL. Test URL is always Trump's latest unhinged tweet.",
      quote: "This is a test alert",
    };
    await sendAlert(post, testSentiment);
    console.log("TEST MODE: Alert sent.");
    return;
  }

  // Quick check: if the newest post is the same as last seen, nothing new
  if (posts[0].id === lastSeenId) {
    console.log("No new posts.");
    await checkHeartbeat(0, 0);
    return;
  }

  // Filter to only new posts
  const newPosts = lastSeenId
    ? posts.filter((p) => BigInt(p.id) > BigInt(lastSeenId))
    : [posts[0]]; // First run: just process the latest post

  if (newPosts.length === 0) {
    console.log("No new posts after filtering.");
    await checkHeartbeat(0, 0);
    return;
  }

  // Process oldest first
  newPosts.reverse();

  console.log(`Processing ${newPosts.length} new post(s)...`);

  let alertsSent = 0;
  for (const post of newPosts) {
    console.log(`Analyzing post ${post.id}: ${post.text.substring(0, 80)}...`);

    const sentiment = await analyzePost(post);
    console.log(`Result: signal=${sentiment.isSignal}, eventTypes=${sentiment.eventTypes}, ticker=${sentiment.ticker}, rating=${sentiment.rating}`);

    // Validate ticker via Yahoo Finance; re-prompt AI if invalid
    if (sentiment.isSignal && sentiment.ticker && sentiment.eventTypes.length > 0) {
      const validTicker = await validateTicker(sentiment.ticker);
      if (!validTicker) {
        console.log(`Invalid ticker "${sentiment.ticker}", re-prompting AI...`);
        const corrected = await repromptTicker(post, sentiment);
        if (corrected) {
          sentiment.ticker = corrected;
        } else {
          console.log(`Re-prompt failed to produce valid ticker, skipping post ${post.id}`);
          continue;
        }
      } else {
        sentiment.ticker = validTicker;
      }
    }

    if (sentiment.isSignal && sentiment.ticker && sentiment.eventTypes.length > 0) {
      const eventDate = new Date(post.pubDate).toISOString().split("T")[0];
      const priceAtEvent = await fetchPrice(sentiment.ticker);
      for (const eventType of sentiment.eventTypes) {
        const sortKey = `${eventType}#${eventDate}`;
        const created = await writeEventIfNew(EVENTS_TABLE, sentiment.ticker, sortKey, eventType, eventDate, {
          source: "truth-social",
          rating: sentiment.rating,
          reasoning: sentiment.reasoning,
          quote: sentiment.quote,
          post_url: post.url,
          company_name: sentiment.companyName ?? null,
          price_at_event: priceAtEvent,
        });

        if (created) {
          console.log(`Event created: ${sentiment.ticker} ${sortKey}`);
        } else {
          console.log(`Event already exists: ${sentiment.ticker} ${sortKey}`);
        }
      }

      const isMacro = sentiment.eventTypes.includes("macro_bullish");
      await sendSignalGenMessage(
        sentiment.ticker,
        isMacro
          ? {
              reasoning: sentiment.reasoning,
              quote: sentiment.quote,
              event_date: eventDate,
              source: "truth-social",
              url: null,
            }
          : undefined
      );
      console.log(`Signal queued for $${sentiment.ticker}`);
      alertsSent++;
    }
  }

  // Update last seen to newest
  await putSSMParam(lastSeenKey, posts[0].id);
  console.log(`Updated last seen ID to ${posts[0].id}`);

  await checkHeartbeat(newPosts.length, alertsSent);
  console.log("Scan complete.");
}
