"""Pushover delivery over urllib. Trade tickets always go to the OWNER key
(this is your personal trading account, not a subscriber notification)."""

import json
import urllib.parse
import urllib.request

_API = "https://api.pushover.net/1/messages.json"


def send(user_key: str, api_token: str, title: str, message: str, priority: int = 0) -> bool:
    body = urllib.parse.urlencode(
        {
            "token": api_token,
            "user": user_key,
            "title": title,
            "message": message,
            "priority": priority,
        }
    ).encode()
    try:
        with urllib.request.urlopen(_API, data=body, timeout=10) as resp:
            return json.load(resp).get("status") == 1
    except Exception as err:  # pragma: no cover - best-effort notification
        print(f"pushover send failed: {err}")
        return False
