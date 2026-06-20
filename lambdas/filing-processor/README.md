# 📄 Filing Processor 🏛️

![Trump Pump](../../images/trump_smol.png)

Processes OGE Form 278-T financial disclosure PDFs to extract Trump's stock trades >= $100K, enriches them with historical prices, and stores structured events in DynamoDB. 🤑

## 🧠 How It Works

When invoked with an S3 PDF location, the Lambda:

1. 📥 Downloads the 278-T filing PDF from S3 (single file or bulk mode)
2. 📝 Extracts the text layer from the PDF using `pdf-parse`
3. 🔎 Filters to only pages containing transactions >= $100,001 (massive token savings! 💪)
4. 🤖 Sends the filtered text to Claude Opus 4.6 to extract structured trade data with ticker mapping
5. 🔍 Validates tickers via Yahoo Finance, re-prompts Haiku for unrecognized tickers
6. 💵 Fetches historical closing prices from Yahoo Finance for each trade date
7. 💾 Writes deduplicated events to `trump-pump-events` DynamoDB table
8. 📬 Sends SQS messages to trigger signal generation per ticker

## 📊 What Gets Extracted

Each trade record includes:

| Field | Example | Description |
|-------|---------|-------------|
| 🏷️ `ticker` | `NVDA` | Stock ticker symbol (mapped from company name) |
| 📋 `description` | `NVIDIA CORP` | Name as it appears in the filing |
| 🔄 `type` | `purchase` or `sale` | Transaction type |
| 📅 `transaction_date` | `2026-02-10` | When the trade happened (ISO 8601) |
| 📅 `file_date` | `2026-05-08` | When the 278-T was filed with OGE |
| 💰 `amount_range_min` | `1000001` | Lower bound of disclosed range |
| 💰 `amount_range_max` | `5000000` | Upper bound of disclosed range |
| 📈 `ticker_price_on_transaction_date` | `131.28` | Closing price on trade date |

### 💎 Amount Ranges

278-T filings disclose trades in ranges, not exact amounts:

- 🪙 $100,001 - $250,000
- 🥉 $250,001 - $500,000
- 🥈 $500,001 - $1,000,000
- 🥇 $1,000,001 - $5,000,000
- 💎 $5,000,001 - $25,000,000
- 👑 $25,000,001 - $50,000,000

## 🗄️ DynamoDB Schema

- **Table**: `trump-pump-events`
- **Partition Key** 🔑: `ticker` (String)
- **Sort Key** 🔑: `sort_key` (String) — composite: `{event_type}#{transaction_date}#{amount_range_min}` (e.g. `stock_purchase#2026-02-10#1000001`)

## 🚀 Usage

### 📤 Upload a filing PDF

```bash
aws s3 cp /path/to/filing.pdf s3://trump-pump-filings-615292856538/trump-278t-2026-05-08.pdf
```

### ⚡ Invoke the processor (single file)

The `file_date` is automatically parsed from the filename, so you can omit it:

```bash
aws lambda invoke --function-name trump-pump-filing-processor \
  --payload "$(echo '{"bucket":"trump-pump-filings-615292856538","key":"trump-278t-2026-05-08.pdf"}' | base64)" \
  --cli-read-timeout 900 /tmp/filing-processor-output.json
```

### 📦 Bulk mode (all PDFs in bucket)

Omit `key` to process every PDF in the bucket:

```bash
aws lambda invoke --function-name trump-pump-filing-processor \
  --payload "$(echo '{"bucket":"trump-pump-filings-615292856538"}' | base64)" \
  --invocation-type Event /tmp/filing-processor-output.json
```

⚠️ **Always use `--invocation-type Event` or `--cli-read-timeout 900`** — this Lambda uses Opus and can take minutes. Default CLI timeout causes retries that burn tokens.

### 🔍 Check the results

```bash
cat /tmp/filing-processor-output.json | python3 -m json.tool
```

### 👀 Watch logs

```bash
aws logs tail /aws/lambda/trump-pump-filing-processor --follow
```

## ⚡ Performance

The page-level text filtering is the secret sauce 🌶️ — a 113-page filing with ~3,600 transactions gets filtered down to only the pages with $100K+ trades before hitting Opus. This cuts input tokens by ~95%. 🎉

## 💸 Cost

- **Claude Opus** — ~$0.10-0.50 per filing (depends on number of high-value trades) 💰
- **DynamoDB** — PAY_PER_REQUEST, pennies per filing 🪙
- **S3** — negligible storage for PDFs 📦
- **Yahoo Finance** — free API, no key needed 🆓
