import { Scraper, Tweet } from "agent-twitter-client";
import Anthropic from "@anthropic-ai/sdk";
import { SSMClient, GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";

const ACCOUNTS = [
  "realDonaldTrump",
  "DonaldJTrumpJr",
  "EricTrump",
  "IvankaTrump",
  "TiffanyATrump",
];

const SSM_PREFIX = "/trump-pump";
const TWEETS_TO_FETCH = 10;

const ssm = new SSMClient({});
const sns = new SNSClient({});

let scraper: Scraper | null = null;
let anthropic: Anthropic | null = null;

interface StockSentiment {
  isPositive: boolean;
  ticker: string | null;
  rating: number; // 1-3
  reasoning: string;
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

async function initScraper(): Promise<Scraper> {
  if (scraper) return scraper;

  const [username, password, email] = await Promise.all([
    getSSMParam(`${SSM_PREFIX}/twitter-username`, true),
    getSSMParam(`${SSM_PREFIX}/twitter-password`, true),
    getSSMParam(`${SSM_PREFIX}/twitter-email`, true),
  ]);

  if (!username || !password) {
    throw new Error("Twitter credentials not found in SSM");
  }

  scraper = new Scraper();
  await scraper.login(username, password, email ?? undefined);
  return scraper;
}

function initAnthropic(): Anthropic {
  if (anthropic) return anthropic;
  // The SDK reads ANTHROPIC_API_KEY from SSM at init, passed via env var
  anthropic = new Anthropic();
  return anthropic;
}

function getTweetContent(tweet: Tweet): { text: string; label: string } {
  if (tweet.isRetweet && tweet.retweetedStatus) {
    const rt = tweet.retweetedStatus;
    return {
      text: rt.text ?? "",
      label: `@${tweet.username} retweeted @${rt.username}: "${rt.text}"`,
    };
  }
  return {
    text: tweet.text ?? "",
    label: `@${tweet.username}: "${tweet.text}"`,
  };
}

async function analyzeTweet(tweet: Tweet): Promise<StockSentiment> {
  const client = initAnthropic();
  const { text: tweetText, label } = getTweetContent(tweet);

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this tweet for positive sentiment toward a publicly traded stock.

${label}

Respond in JSON only (no markdown, no code fences):
{
  "isPositive": boolean,
  "ticker": "SYMBOL" or null,
  "rating": 1-3,
  "reasoning": "brief explanation"
}

Rating scale:
1 = Mentions a company/stock in a positive light (e.g., "Great meeting with Tim Cook at Apple today")
2 = Strong positive sentiment toward a company (e.g., "Apple is doing incredible things for America")
3 = Explicit buy signal or direct endorsement (e.g., "Everyone should go buy a Dell!")

If the tweet is NOT about a publicly traded stock or is not positive toward one, set isPositive to false, ticker to null, and rating to 0.

Only identify real stock tickers that trade on major US exchanges (NYSE, NASDAQ).`,
      },
    ],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  try {
    return JSON.parse(text);
  } catch {
    return { isPositive: false, ticker: null, rating: 0, reasoning: "Failed to parse AI response" };
  }
}

async function sendSMS(tweet: Tweet, sentiment: StockSentiment): Promise<void> {
  const topicArn = process.env.SNS_TOPIC_ARN;
  if (!topicArn) throw new Error("SNS_TOPIC_ARN not set");

  const ratingStars = "!".repeat(sentiment.rating);
  const message = [
    `STOCK ALERT [${sentiment.rating}/3] ${ratingStars}`,
    ``,
    getTweetContent(tweet).label,
    ``,
    `Ticker: $${sentiment.ticker}`,
    `Rating: ${sentiment.rating}/3`,
    `Reason: ${sentiment.reasoning}`,
    ``,
    tweet.permanentUrl ?? "",
  ].join("\n");

  await sns.send(
    new PublishCommand({
      TopicArn: topicArn,
      Message: message,
      Subject: `Trump Pump: $${sentiment.ticker} [${sentiment.rating}/3]`,
    })
  );
}

async function processAccount(s: Scraper, account: string): Promise<void> {
  const lastSeenKey = `${SSM_PREFIX}/last-tweet-id/${account}`;
  const lastSeenId = await getSSMParam(lastSeenKey);

  const tweets: Tweet[] = [];
  const iterator = s.getTweets(account, TWEETS_TO_FETCH);
  for await (const tweet of iterator) {
    tweets.push(tweet);
  }

  // Filter to only new tweets
  const newTweets = tweets.filter((t) => {
    if (!t.id) return false;
    if (!lastSeenId) return true;
    return BigInt(t.id) > BigInt(lastSeenId);
  });

  if (newTweets.length === 0) {
    console.log(`[${account}] No new tweets`);
    return;
  }

  // Sort oldest first so we process in chronological order
  newTweets.sort((a, b) => {
    return Number(BigInt(a.id!) - BigInt(b.id!));
  });

  console.log(`[${account}] Processing ${newTweets.length} new tweet(s)`);

  for (const tweet of newTweets) {
    const hasContent = tweet.text || (tweet.isRetweet && tweet.retweetedStatus?.text);
    if (!hasContent) continue;

    console.log(`[${account}] Analyzing tweet ${tweet.id}: ${tweet.text?.substring(0, 80)}...`);

    const sentiment = await analyzeTweet(tweet);
    console.log(`[${account}] Result: positive=${sentiment.isPositive}, ticker=${sentiment.ticker}, rating=${sentiment.rating}`);

    const testMode = process.env.TEST_MODE === "true";
    if (sentiment.isPositive && sentiment.ticker) {
      await sendSMS(tweet, sentiment);
      console.log(`[${account}] SMS sent for $${sentiment.ticker}`);
    } else if (testMode) {
      const testSentiment: StockSentiment = {
        isPositive: true,
        ticker: "TEST",
        rating: 1,
        reasoning: "Test mode - forced SMS to verify pipeline",
      };
      await sendSMS(tweet, testSentiment);
      console.log(`[${account}] TEST MODE: SMS sent for first tweet`);
      return;
    }
  }

  // Update last seen ID to the highest
  const highestId = newTweets[newTweets.length - 1].id!;
  await putSSMParam(lastSeenKey, highestId);
  console.log(`[${account}] Updated last seen ID to ${highestId}`);
}

export async function handler(): Promise<void> {
  console.log("Starting tweet scan...");

  // Read Anthropic API key from SSM and set as env var for the SDK
  const apiKey = await getSSMParam(`${SSM_PREFIX}/anthropic-api-key`, true);
  if (apiKey) {
    process.env.ANTHROPIC_API_KEY = apiKey;
  }

  const s = await initScraper();

  // Process all accounts in parallel
  const results = await Promise.allSettled(
    ACCOUNTS.map((account) => processAccount(s, account))
  );

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === "rejected") {
      console.error(`[${ACCOUNTS[i]}] Error: ${result.reason}`);
    }
  }

  console.log("Tweet scan complete.");
}
