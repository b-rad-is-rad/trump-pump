import Anthropic from "@anthropic-ai/sdk";
import { SSMClient, GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

const SSM_PREFIX = "/trump-pump";
const TABLE_NAME = process.env.TABLE_NAME || "trump-pump-events";

const ssm = new SSMClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

let anthropic: Anthropic | null = null;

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
}

interface HaikuResult {
  is_endorsement: boolean;
  ticker: string | null;
  company_name: string | null;
  sentiment_rating: number;
  reasoning: string;
  event_date: string;
}

// --- Utilities ---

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

function initAnthropic(): Anthropic {
  if (anthropic) return anthropic;
  anthropic = new Anthropic();
  return anthropic;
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

    if (guid && title) {
      articles.push({ guid, title, description, pubDate, feedId });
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
        content: `Analyze this news article title and description for a Trump endorsement or strong positive sentiment toward a publicly traded US stock.

Title: "${article.title}"
Description: "${article.description}"
Published: ${article.pubDate}

Respond in JSON only (no markdown, no code fences):
{
  "is_endorsement": boolean,
  "ticker": "SYMBOL" or null,
  "company_name": "Company Name" or null,
  "sentiment_rating": 1-3,
  "reasoning": "brief explanation",
  "event_date": "YYYY-MM-DD"
}

Rating scale:
1 = Mentions a company/stock in a positive light
2 = Strong positive sentiment, explicit praise, or meeting with company leadership
3 = Direct endorsement, call to buy, or major policy action benefiting a specific company

For event_date, use the article's publication date in YYYY-MM-DD format.

If the article is NOT about Trump expressing positive sentiment toward a specific publicly traded company (NYSE/NASDAQ), set is_endorsement to false, ticker to null, and sentiment_rating to 0.

Only identify real stock tickers on major US exchanges. Be precise with ticker mapping.`,
      },
    ],
  });

  let text = response.content[0].type === "text" ? response.content[0].text : "";
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

  try {
    return JSON.parse(text);
  } catch {
    return {
      is_endorsement: false,
      ticker: null,
      company_name: null,
      sentiment_rating: 0,
      reasoning: "Failed to parse AI response",
      event_date: "",
    };
  }
}

// --- DynamoDB ---

async function eventExists(ticker: string, sortKey: string): Promise<boolean> {
  const result = await ddb.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { ticker, sort_key: sortKey },
    })
  );
  return !!result.Item;
}

async function writeEvent(
  ticker: string,
  sortKey: string,
  eventType: string,
  eventDate: string,
  eventDetails: HaikuResult & { source_feed: string; article_title: string }
): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        ticker,
        sort_key: sortKey,
        event_type: eventType,
        event_date: eventDate,
        event_details: eventDetails,
      },
    })
  );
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

  let totalNew = 0;
  let totalFiltered = 0;
  let totalAnalyzed = 0;
  let eventsCreated = 0;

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

    // Pre-filter for Trump keywords
    const filtered = newArticles.filter(passesTrumpFilter);
    totalFiltered += filtered.length;

    console.log(`${feed.name}: ${filtered.length} passed Trump keyword filter`);

    // Analyze each filtered article
    for (const article of filtered) {
      console.log(`Analyzing: "${article.title.substring(0, 80)}..."`);
      totalAnalyzed++;

      const result = await analyzeArticle(article);

      if (!result.is_endorsement || !result.ticker) {
        console.log(`  -> Not an endorsement`);
        continue;
      }

      const sortKey = `endorsement#${result.event_date}`;
      const exists = await eventExists(result.ticker, sortKey);

      if (exists) {
        console.log(`  -> Event already exists: ${result.ticker} ${sortKey}`);
        continue;
      }

      await writeEvent(result.ticker, sortKey, "endorsement", result.event_date, {
        ...result,
        source_feed: feed.id,
        article_title: article.title,
      });

      console.log(`  -> Created event: ${result.ticker} ${sortKey} (rating: ${result.sentiment_rating})`);
      eventsCreated++;
    }

    // Update last seen to the newest article in this feed
    await putSSMParam(lastSeenKey, articles[0].guid);
  }

  console.log(
    `Scan complete. New: ${totalNew}, Filtered: ${totalFiltered}, Analyzed: ${totalAnalyzed}, Events created: ${eventsCreated}`
  );
}
