import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import Anthropic from "@anthropic-ai/sdk";

const ssm = new SSMClient({});

async function main() {
  const result = await ssm.send(
    new GetParameterCommand({ Name: "/trump-pump/anthropic-api-key", WithDecryption: true })
  );
  process.env.ANTHROPIC_API_KEY = result.Parameter?.Value;

  const client = new Anthropic();

  const fakePost =
    "Talks are continuing, at a rapid pace, with the Islamic Republic of Iran. Thank you for your attention to this matter! President DONALD J. TRUMP";

  console.log(`\nAnalyzing: "${fakePost}"\n`);

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `Analyze this Truth Social post by Donald Trump for positive sentiment toward a publicly traded stock.

Post: "${fakePost}"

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
  text = text.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
  console.log("Claude response:", text);
  console.log("\nParsed:", JSON.parse(text));
}

main().catch(console.error);
