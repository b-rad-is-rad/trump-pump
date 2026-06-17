#!/bin/bash
# Seed historical macro (SPY) events into DynamoDB
# Then trigger signal generation

set -e

TABLE="trump-pump-events"
QUEUE_URL="https://sqs.us-east-1.amazonaws.com/615292856538/trump-pump-signal-gen"

get_price() {
  local ticker=$1
  local date=$2
  local epoch=$(date -j -f "%Y-%m-%d" "$date" "+%s" 2>/dev/null)
  local end_epoch=$((epoch + 86400 * 7))
  local price=$(curl -s "https://query2.finance.yahoo.com/v8/finance/chart/${ticker}?period1=${epoch}&period2=${end_epoch}&interval=1d" \
    -H "User-Agent: Mozilla/5.0" | jq -r '.chart.result[0].indicators.quote[0].close[0] // empty' 2>/dev/null)
  if [ -z "$price" ] || [ "$price" = "null" ]; then
    echo ""
  else
    printf "%.2f" "$price"
  fi
}

put_event() {
  local ticker=$1
  local event_type=$2
  local event_date=$3
  local source=$4
  local rating=$5
  local reasoning=$6
  local quote=$7
  local url=$8

  local sort_key="${event_type}#${event_date}"

  echo -n "  Fetching price for ${ticker} on ${event_date}... "
  local price=$(get_price "$ticker" "$event_date")
  if [ -n "$price" ]; then
    echo "$price"
  else
    echo "N/A"
  fi

  local item
  item=$(jq -n \
    --arg ticker "$ticker" \
    --arg sort_key "$sort_key" \
    --arg event_type "$event_type" \
    --arg event_date "$event_date" \
    --arg source "$source" \
    --arg rating "$rating" \
    --arg reasoning "$reasoning" \
    --arg quote "$quote" \
    --arg url "$url" \
    --arg price "$price" \
    '{
      "ticker": {"S": $ticker},
      "sort_key": {"S": $sort_key},
      "event_type": {"S": $event_type},
      "event_date": {"S": $event_date},
      "event_details": {"M": {
        "source": {"S": $source},
        "rating": {"N": $rating},
        "reasoning": {"S": $reasoning},
        "quote": {"S": $quote},
        "article_url": {"S": $url}
      }}
    }
    | if $price != "" then .event_details.M.price_at_event = {"N": $price} else . end')

  aws dynamodb put-item --table-name "$TABLE" --item "$item" > /dev/null
  echo "  -> Written: ${ticker} ${sort_key}"
}

echo "=== Seeding macro (SPY) events ==="
echo ""

# --- 1. Liberation Day tariff 90-day pause (Apr 9, 2025) ---
echo "[1/8] Liberation Day tariff pause — S&P 500 +9.5%"
put_event "SPY" "macro_bullish" "2025-04-09" \
  "white-house" "3" \
  "Trump announced a 90-day pause on reciprocal tariffs for most countries. S&P 500 rose 9.5%, Dow gained 2,962 points, Nasdaq rose 12.1%" \
  "I have authorized a 90 day PAUSE on tariffs" \
  "https://www.cbsnews.com/news/stock-market-today-dow-jones-china-tariffs-trump-04-09-25/"

# --- 2. EU tariff delay (May 25, 2025) ---
echo "[2/8] EU 50% tariff delayed to July 9"
put_event "SPY" "macro_bullish" "2025-05-26" \
  "truth-social" "3" \
  "Trump delayed the threatened 50% tariff on EU imports to July 9 after a call with EU Commission President von der Leyen" \
  "I have agreed to delay the 50% Tariff on the European Union to July 9th" \
  "https://www.cbsnews.com/news/stocks-up-trump-eu-tariffs-delay-may-27-2025/"

# --- 3. China trade deal framework (Oct 27, 2025) ---
echo "[3/8] China Phase One-Plus trade deal framework"
put_event "SPY" "macro_bullish" "2025-10-27" \
  "white-house" "3" \
  "US and China announced a trade framework agreement including tariff reductions in exchange for increased agricultural purchases" \
  "Very successful framework for an agreement" \
  "https://markets.financialcontent.com/stocks/article/marketminute-2025-10-27-us-china-trade-deal-hopes-propel-dow-s-and-p-500-and-nasdaq-to-historic-highs"

# --- 4. Supreme Court voids IEEPA tariffs (Feb 20, 2026) ---
echo "[4/8] Supreme Court strikes down emergency tariffs"
put_event "SPY" "macro_bullish" "2026-02-20" \
  "news" "3" \
  "Supreme Court ruled 6-3 that the Trump administration overstepped its authority by using IEEPA to impose tariffs" \
  "The administration overstepped its constitutional authority" \
  "https://www.cnbc.com/2026/02/21/supreme-courts-trump-tariff-decision-five-takeaways.html"

# --- 5. Iran war concerns peak — oil at $120 (Mar 9, 2026) ---
echo "[5/8] Iran war — Trump signals war winding down, massive reversal"
put_event "SPY" "macro_bullish" "2026-03-09" \
  "truth-social" "3" \
  "Trump posted on Truth Social suggesting the Iran conflict could be ending soon. Oil prices dropped 6% from near $120/barrel" \
  "We are going to wrap this up very soon" \
  "https://www.fortune.com/2026/03/09/stock-market-today-massive-upside-reversal-oil-prices-trump-iran-war-over-soon"

# --- 6. Iran ceasefire announced (Apr 8, 2026) ---
echo "[6/8] US-Iran ceasefire announced"
put_event "SPY" "macro_bullish" "2026-04-08" \
  "white-house" "3" \
  "US and Iran announced a ceasefire agreement. Oil prices dropped sharply on the announcement" \
  "We have reached an agreement for a ceasefire" \
  "https://www.npr.org/2026/04/08/nx-s1-5776818/wall-street-stocks-oil-trump-iran-ceasefire"

# --- 7. Trump calls off Iran strikes, touts peace deal (Jun 12, 2026) ---
echo "[7/8] Trump calls off Iran strikes, peace deal imminent"
put_event "SPY" "macro_bullish" "2026-06-12" \
  "white-house" "3" \
  "Trump called off planned military strikes on Iran, citing progress in peace negotiations" \
  "We are very close to a deal" \
  "https://www.aljazeera.com/economy/2026/6/12/stocks-markets-surge-as-trump-calls-off-strikes-on-iran-touts-peace-deal"

# --- 8. US-Iran peace deal announced (Jun 15, 2026) ---
echo "[8/8] US-Iran peace deal framework announced"
put_event "SPY" "macro_bullish" "2026-06-15" \
  "white-house" "3" \
  "US and Iran announced a preliminary peace framework including a permanent ceasefire, reopening of the Strait of Hormuz, and end of proxy support" \
  "Both sides declaring immediate and permanent termination of military operations" \
  "https://www.foxnews.com/live-news/us-iran-peace-agreement-trump-israel-june-15"

echo ""
echo "=== All 8 macro events written ==="
echo ""

# Send signal gen message for SPY (test mode)
echo "Sending signal gen message for SPY (test mode)..."
aws sqs send-message \
  --queue-url "$QUEUE_URL" \
  --message-body '{"ticker":"SPY","test":true}' > /dev/null
echo "  Signal gen message sent for SPY"

echo ""
echo "=== Done! ==="
