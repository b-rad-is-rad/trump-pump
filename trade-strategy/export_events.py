"""Dump the trump-pump-events DynamoDB table to data/events_raw.csv.

One row per event with the fields the backtest needs: ticker, event_type,
event_date, and the event_details fields that drive signal levels and net
position (file_date, posted_at, amount_range_min/max).

Requires AWS credentials with DynamoDB read on trump-pump-events.
Usage: .venv/bin/python export_events.py
"""

import csv
import os

import boto3

EVENTS_TABLE = os.environ.get("EVENTS_TABLE", "trump-pump-events")
OUT_PATH = os.path.join(os.path.dirname(__file__), "data", "events_raw.csv")

FIELDS = [
    "ticker",
    "sort_key",
    "event_type",
    "event_date",
    "file_date",
    "posted_at",
    "amount_range_min",
    "amount_range_max",
    "description",
    "speech_act",
    "conviction",
]


def main() -> None:
    table = boto3.resource("dynamodb").Table(EVENTS_TABLE)

    rows = []
    scan_kwargs: dict = {}
    while True:
        resp = table.scan(**scan_kwargs)
        for item in resp.get("Items", []):
            if item.get("ticker") == "_META":
                continue
            details = item.get("event_details") or {}
            rows.append(
                {
                    "ticker": item.get("ticker"),
                    "sort_key": item.get("sort_key"),
                    "event_type": item.get("event_type"),
                    "event_date": item.get("event_date"),
                    "file_date": details.get("file_date"),
                    "posted_at": details.get("posted_at"),
                    "amount_range_min": details.get("amount_range_min"),
                    "amount_range_max": details.get("amount_range_max"),
                    "description": details.get("description"),
                    "speech_act": details.get("speech_act"),
                    "conviction": details.get("conviction"),
                }
            )
        if "LastEvaluatedKey" not in resp:
            break
        scan_kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    rows.sort(key=lambda r: (r["ticker"] or "", r["sort_key"] or ""))

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)

    tickers = {r["ticker"] for r in rows}
    dates = sorted(r["event_date"] for r in rows if r["event_date"])
    print(f"Wrote {len(rows)} events for {len(tickers)} tickers to {OUT_PATH}")
    if dates:
        print(f"Event date range: {dates[0]} .. {dates[-1]}")


if __name__ == "__main__":
    main()
