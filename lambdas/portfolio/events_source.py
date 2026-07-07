"""Load the trump-pump-events DynamoDB table into strategy-core Event objects.
Same field mapping as trade-strategy/live.py fetch_events_live and the backtest
export, so the Lambda scores signals identically to the CLI/backtest."""

import os

import boto3
from signals import Event

EVENTS_TABLE = os.environ.get("EVENTS_TABLE", "trump-pump-events")


def fetch_events() -> dict[str, list[Event]]:
    table = boto3.resource("dynamodb").Table(EVENTS_TABLE)
    by_ticker: dict[str, list[Event]] = {}
    kwargs: dict = {}
    while True:
        resp = table.scan(**kwargs)
        for item in resp.get("Items", []):
            if item.get("ticker") == "_META":
                continue
            d = item.get("event_details") or {}
            e = Event(
                ticker=item["ticker"],
                event_type=item["event_type"],
                event_date=item["event_date"],
                file_date=str(d["file_date"]) if d.get("file_date") else None,
                posted_at=str(d["posted_at"]) if d.get("posted_at") else None,
                amount_range_min=float(d.get("amount_range_min") or 0),
                amount_range_max=float(d.get("amount_range_max") or 0),
                description=str(d["description"]) if d.get("description") else None,
                speech_act=str(d["speech_act"]) if d.get("speech_act") else None,
                conviction=int(d["conviction"]) if d.get("conviction") is not None else None,
            )
            by_ticker.setdefault(e.ticker, []).append(e)
        if "LastEvaluatedKey" not in resp:
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    return by_ticker
