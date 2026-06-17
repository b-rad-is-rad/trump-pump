#!/bin/bash
# Seed historical endorsement/visit/catalyst events into DynamoDB
# Then trigger signal generation for each unique ticker

set -e

TABLE="trump-pump-events"
QUEUE_URL="https://sqs.us-east-1.amazonaws.com/615292856538/trump-pump-signal-gen"
TICKERS_SEEN=()

# Fetch historical closing price from Yahoo Finance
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

# Write a single event to DynamoDB
put_event() {
  local ticker=$1
  local event_type=$2
  local event_date=$3
  local source=$4
  local rating=$5
  local reasoning=$6
  local quote=$7
  local url=$8
  local company_name=$9
  local sort_key="${event_type}#${event_date}"

  echo -n "  Fetching price for ${ticker} on ${event_date}... "
  local price=$(get_price "$ticker" "$event_date")

  local price_attr=""
  if [ -n "$price" ]; then
    price_attr="\"price_at_event\": {\"N\": \"${price}\"},"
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
    --arg company_name "$company_name" \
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
        "post_url": {"S": $url},
        "company_name": {"S": $company_name}
      }}
    }
    | if $price != "" then .event_details.M.price_at_event = {"N": $price} else . end')

  aws dynamodb put-item --table-name "$TABLE" --item "$item" > /dev/null
  echo "  -> Written: ${ticker} ${sort_key}"

  # Track unique tickers
  if [[ ! " ${TICKERS_SEEN[*]} " =~ " ${ticker} " ]]; then
    TICKERS_SEEN+=("$ticker")
  fi
}

echo "=== Seeding endorsement/visit/catalyst events ==="
echo ""

# --- 1. DELL - Rome, GA rally endorsement (Feb 19, 2026) ---
echo "[1/14] DELL - Rome, GA rally endorsement"
put_event "DELL" "endorsement" "2026-02-19" \
  "truth-social" "3" \
  "Trump at Rome, GA rally told crowd to go out and buy a Dell computer" \
  "Go out and buy a Dell computer" \
  "https://finance.yahoo.com/markets/stocks/articles/trump-urged-buy-dell-while-101500656.html" \
  "Dell Technologies Inc"

# --- 2. PLTR - Truth Social endorsement by ticker (Apr 10, 2026) ---
echo "[2/14] PLTR - Truth Social endorsement by ticker"
put_event "PLTR" "endorsement" "2026-04-10" \
  "truth-social" "3" \
  "Trump became first president to endorse a stock by ticker on Truth Social, praising Palantir war-fighting capabilities" \
  "Palantir Technologies (PLTR) has proven to have great war fighting capabilities and equipment" \
  "https://www.cnbc.com/2026/04/10/trump-pltr-palantir-stock-iran-war.html" \
  "Palantir Technologies Inc"

# --- 3. INTC - Truth Social endorsement (Apr 29, 2026) ---
echo "[3/14] INTC - Truth Social endorsement"
put_event "INTC" "endorsement" "2026-04-29" \
  "truth-social" "2" \
  "Trump posted on Truth Social highlighting Intel stock rally, shares jumped 3% after-hours" \
  "Intel Stock continues to rise" \
  "https://thehill.com/homenews/administration/5856418-trump-intel-stock-investment/" \
  "Intel Corporation"

# --- 4. DELL - White House Mother's Day endorsement (May 8, 2026) ---
echo "[4/14] DELL - White House Mother's Day endorsement"
put_event "DELL" "endorsement" "2026-05-08" \
  "white-house" "3" \
  "Trump at White House Mothers Day event praised Dell devices and told Americans to buy a Dell" \
  "Go out and buy a Dell, they are great. Better than other computers" \
  "https://finance.yahoo.com/markets/stocks/articles/trump-urged-buy-dell-while-101500656.html" \
  "Dell Technologies Inc"

# --- 5. C - Truth Social Citigroup endorsement (Jun 10, 2026) ---
echo "[5/14] C - Truth Social Citigroup endorsement"
put_event "C" "endorsement" "2026-06-10" \
  "truth-social" "2" \
  "Trump praised Citigroup CEO Jane Fraser on Truth Social for M&A advisory rankings" \
  "Wow! CITI was ranked Number 1 in topping M&A Advisory Market by Value in Q1. Congratulations to Jane F and ALL of her great people. BIG comeback for CITI!!!" \
  "https://www.cnbc.com/2026/06/10/citigroup-shares-outperform-down-market-after-trump-endorsement.html" \
  "Citigroup Inc"

# --- 6. AAPL - Trump praises Tim Cook (Apr 20, 2026) ---
echo "[6/14] AAPL - Trump praises Tim Cook"
put_event "AAPL" "endorsement" "2026-04-20" \
  "truth-social" "2" \
  "Trump praised outgoing Apple CEO Tim Cook as an amazing manager and leader with an incomparable career" \
  "Tim Cook had an AMAZING career, almost incomparable. He is an incredible guy!!" \
  "https://www.cnbc.com/2026/04/21/trump-tim-cook-call-white-house-deals.html" \
  "Apple Inc"

# --- 7. NVDA - H200 chip export approval (Dec 8, 2025) ---
echo "[7/14] NVDA - H200 chip export approval to China"
put_event "NVDA" "catalyst" "2025-12-08" \
  "white-house" "3" \
  "Trump announced US will allow Nvidia H200 chip exports to China with 25% fee, clearing major revenue opportunity" \
  "The United States would allow Nvidia to ship its H200 products" \
  "https://www.tomshardware.com/tech-industry/semiconductors/trump-approves-nvidia-h20-exports-to-china-25percent-fee-applies" \
  "NVIDIA Corporation"

# --- 8. F - Ford factory visit (Jan 13, 2026) ---
echo "[8/14] F - Ford factory visit in Dearborn, MI"
put_event "F" "visit" "2026-01-13" \
  "white-house" "3" \
  "Trump toured Ford F-150 factory in Dearborn, MI with CEO Jim Farley and exec chairman Bill Ford" \
  "American Manufacturing is BACK" \
  "https://www.pbs.org/newshour/politics/trump-will-visit-a-ford-factory-and-promote-manufacturing-in-detroit" \
  "Ford Motor Company"

# --- 9. BA - China Boeing deal (May 15, 2026) ---
echo "[9/14] BA - China agrees to buy 200 Boeing jets"
put_event "BA" "endorsement" "2026-05-15" \
  "white-house" "3" \
  "Trump announced China agreed to buy 200 Boeing jets with potential for up to 750 after Xi summit in Beijing" \
  "Boeing wanted 150, they got 200" \
  "https://www.pbs.org/newshour/world/trump-says-china-will-buy-200-planes-from-boeing-with-a-possibility-of-expanding-the-deal-to-750" \
  "The Boeing Company"

# --- 10. DELL - Pentagon contract (May 27, 2026) ---
echo "[10/14] DELL - $9.7B Pentagon contract"
put_event "DELL" "catalyst" "2026-05-27" \
  "news" "3" \
  "Dell wins 9.7 billion dollar five-year Pentagon contract to provide software to the military" \
  "Dell Federal Systems won the contract" \
  "https://www.cnbc.com/2026/05/27/dell-dod-pentagon-software-deal-digital-infrastructure-trump.html" \
  "Dell Technologies Inc"

# --- 11. AAPL - $600B US investment announcement (Aug 6, 2025) ---
echo "[11/14] AAPL - Apple $600B US investment announcement"
put_event "AAPL" "endorsement" "2025-08-06" \
  "white-house" "3" \
  "Trump hosted Apple CEO Tim Cook at White House to announce 600 billion dollar US investment commitment over four years" \
  "Apple is adding 100 billion to its 500 billion pledge to increase investment in US manufacturing" \
  "https://thehill.com/homenews/administration/5438398-trump-announces-apple-investment/" \
  "Apple Inc"

# --- 12. KRUS - Trump investment disclosed (May 18, 2026) ---
echo "[12/14] KRUS - Trump investment disclosed"
put_event "KRUS" "catalyst" "2026-05-18" \
  "news" "2" \
  "Trump financial disclosure revealed 1-5 million dollar investment in Kura Sushi, stock surged on the news" \
  "Trump takes stake in Kura Sushi USA" \
  "https://finance.yahoo.com/markets/stocks/articles/trump-q1-financial-disclosure-kura-132646132.html" \
  "Kura Sushi USA Inc"

# --- 13. NVDA - CES 2026 endorsement (Jan 9, 2026) ---
echo "[13/14] NVDA - Jensen Huang praises Trump at CES"
put_event "NVDA" "catalyst" "2026-01-09" \
  "news" "2" \
  "Nvidia CEO Jensen Huang praised Trump energy and AI agenda at CES 2026, said growth depends on Trumps pro-energy policies" \
  "If not for President Trumps pro energy growth agenda, we would have a very hard time growing at all" \
  "https://www.axios.com/2026/01/09/trump-ai-tech-leaders-ces" \
  "NVIDIA Corporation"

# --- 14. MU - Trump praises Micron at rally (May 15, 2026) ---
echo "[14/14] MU - Trump praises Micron at rally"
put_event "MU" "endorsement" "2026-05-15" \
  "rally" "2" \
  "Trump highlighted Micron Technology at rally, praised the company and its 100 billion dollar investment in Clay, New York" \
  "Micron is great. They are investing more than 100 billion dollars in Clay, New York" \
  "https://finance.yahoo.com/markets/stocks/articles/donald-trump-delivers-blunt-message-194858987.html" \
  "Micron Technology Inc"

echo ""
echo "=== All 14 events written ==="
echo ""
echo "Unique tickers to signal: ${TICKERS_SEEN[*]}"
echo ""

# Send SQS signal gen messages for each unique ticker (test mode)
echo "=== Sending signal gen messages (test mode) ==="
for ticker in "${TICKERS_SEEN[@]}"; do
  aws sqs send-message \
    --queue-url "$QUEUE_URL" \
    --message-body "{\"ticker\":\"${ticker}\",\"test\":true}" > /dev/null
  echo "  Signal gen message sent for ${ticker}"
done

echo ""
echo "=== Done! ==="
