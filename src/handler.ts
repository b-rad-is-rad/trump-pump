import Anthropic from "@anthropic-ai/sdk";
import { SSMClient, GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

const RSS_URL = "https://www.trumpstruth.org/feed";
const SSM_PREFIX = "/trump-pump";

const ssm = new SSMClient({});

let anthropic: Anthropic | null = null;

interface TruthPost {
  id: string;
  text: string;
  url: string;
  pubDate: string;
}

interface StockSentiment {
  isPositive: boolean;
  ticker: string | null;
  rating: number;
  reasoning: string;
  quote: string;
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

async function putSSMParam(name: string, value: string): Promise<void> {
  await ssm.send(
    new PutParameterCommand({
      Name: name,
      Value: value,
      Type: "String",
      Overwrite: true,
    })
  );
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

function initAnthropic(): Anthropic {
  if (anthropic) return anthropic;
  anthropic = new Anthropic();
  return anthropic;
}

async function analyzePost(post: TruthPost): Promise<StockSentiment> {
  const client = initAnthropic();

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this Truth Social post by Donald Trump for positive sentiment toward a publicly traded stock.

Post: "${post.text}"

Respond in JSON only (no markdown, no code fences):
{
  "isPositive": boolean,
  "ticker": "SYMBOL" or null,
  "rating": 1-3,
  "reasoning": "brief explanation",
  "quote": "the key phrase from the post showing positive sentiment"
}

Rating scale:
1 = Mentions a company/stock in a positive light (e.g., "Great meeting with Tim Cook at Apple today")
2 = Strong positive sentiment toward a company (e.g., "Apple is doing incredible things for America")
3 = Explicit buy signal or direct endorsement (e.g., "Everyone should go buy a Dell!")

If the post is NOT about a publicly traded stock or is not positive toward one, set isPositive to false, ticker to null, and rating to 0.

Only identify real stock tickers that trade on major US exchanges (NYSE, NASDAQ).`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  // Strip markdown code fences if present
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
  try {
    return JSON.parse(text);
  } catch {
    return { isPositive: false, ticker: null, rating: 0, reasoning: "Failed to parse AI response", quote: "" };
  }
}

async function sendAlert(post: TruthPost, sentiment: StockSentiment): Promise<void> {
  const userKey = await getSSMParam(`${SSM_PREFIX}/pushover-user-key`, true);
  const apiToken = await getSSMParam(`${SSM_PREFIX}/pushover-api-token`, true);
  if (!userKey || !apiToken) throw new Error("Pushover credentials not found in SSM");

  const ratingStars = "!".repeat(sentiment.rating);
  const message = [
    `"${sentiment.quote}"`,
    ``,
    `Reason: ${sentiment.reasoning}`,
  ].join("\n");

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: apiToken,
      user: userKey,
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
      isPositive: true,
      ticker: "TEST",
      rating: 1,
      reasoning: "Test mode - forced alert to verify pipeline",
      quote: "This is a test alert",
    };
    await sendAlert(post, testSentiment);
    console.log("TEST MODE: Alert sent.");
    return;
  }

  // Quick check: if the newest post is the same as last seen, nothing new
  if (posts[0].id === lastSeenId) {
    console.log("No new posts.");
    return;
  }

  // Filter to only new posts
  const newPosts = lastSeenId
    ? posts.filter((p) => BigInt(p.id) > BigInt(lastSeenId))
    : [posts[0]]; // First run: just process the latest post

  if (newPosts.length === 0) {
    console.log("No new posts after filtering.");
    return;
  }

  // Process oldest first
  newPosts.reverse();

  console.log(`Processing ${newPosts.length} new post(s)...`);

  for (const post of newPosts) {
    console.log(`Analyzing post ${post.id}: ${post.text.substring(0, 80)}...`);

    const sentiment = await analyzePost(post);
    console.log(`Result: positive=${sentiment.isPositive}, ticker=${sentiment.ticker}, rating=${sentiment.rating}`);

    if (sentiment.isPositive && sentiment.ticker) {
      await sendAlert(post, sentiment);
      console.log(`Alert sent for $${sentiment.ticker}`);
    }
  }

  // Update last seen to newest
  await putSSMParam(lastSeenKey, posts[0].id);
  console.log(`Updated last seen ID to ${posts[0].id}`);
  console.log("Scan complete.");
}
