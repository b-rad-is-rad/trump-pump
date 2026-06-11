# 📰 Trump Pump News Scanner 🗞️

![Trump Pump](../../images/trump.png)

Monitors political and business news RSS feeds for Trump stock endorsements using AI, and writes detected events to DynamoDB for downstream signal generation. 📊

## 🧠 How It Works

Every 5 minutes, a Lambda function:

1. 🔍 Fetches articles from 5 RSS feeds in parallel
2. 🆕 Compares against the last seen article GUID per feed to find new articles
3. 🏷️ Pre-filters articles by Trump-related keywords (saves AI tokens!)
4. 🤖 Sends remaining article titles + descriptions to Claude Haiku for endorsement analysis
5. 🗃️ Deduplicates by ticker + date — if we already recorded an endorsement for `$DELL` today, skip it
6. ✍️ Writes new events to the `trump-pump-events` DynamoDB table

### 📡 RSS Feeds

| Feed | Source |
|------|--------|
| 🦊 Fox News Politics | `moxie.foxnews.com` |
| 🗽 NYT Politics | `rss.nytimes.com` |
| 💼 CNBC Politics | `cnbc.com` |
| 💰 CNBC Finance | `cnbc.com` |
| 🏢 CNBC Business | `cnbc.com` |

### 🎯 Rating Scale

- **1** 👍 — Mentions a company/stock in a positive light
- **2** 🔥 — Strong positive sentiment, explicit praise, or meeting with company leadership
- **3** 🚨 — Direct endorsement, call to buy, or major policy action benefiting a specific company

### 🗃️ Event Schema

Events are stored in DynamoDB with:
- **PK**: `ticker` (e.g., `C`, `DELL`, `NVDA`)
- **SK**: `event_type#YYYY-MM-DD` (e.g., `endorsement#2026-06-10`)

This means each unique endorsement per stock per day is captured exactly once, regardless of how many news outlets cover it. 🎯

## 🧪 Testing

### ☁️ Invoke Manually

```bash
aws lambda invoke --function-name trump-pump-news-scanner --payload '{}' /dev/stdout
```

### 👀 Watch Live Logs

```bash
aws logs tail /aws/lambda/trump-pump-news-scanner --follow
```

### 🔎 Check Events Table

```bash
aws dynamodb scan --table-name trump-pump-events
```

### ⏸️ Pause the Schedule

```bash
aws events disable-rule --name trump-pump-news-scanner-schedule
```

### ▶️ Resume the Schedule

```bash
aws events enable-rule --name trump-pump-news-scanner-schedule
```

## 🔮 What's Next

This Lambda only writes events — no alerts yet. The events table is designed to feed into a **signals system** that combines multiple event types (endorsements, stock purchases, calendar events) to generate high-confidence trading signals. 🚀

## 💸 Cost

- **Lambda** — free tier covers this easily (~8,640 invocations/month at every 5 min)
- **Claude Haiku** — fractions of a cent per article analyzed (most articles filtered out by keyword pre-filter)
- **DynamoDB** — pay-per-request, pennies per month at this volume
- **RSS feeds** — free, no API keys needed
