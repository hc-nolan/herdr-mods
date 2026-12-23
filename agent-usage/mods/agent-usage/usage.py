#!/usr/bin/env python3
"""Keeps Claude Code's spend and limits for the agent-usage mod.

usage.py record   Claude Code statusline JSON on stdin, passed through unchanged.
usage.py report   This machine's totals as JSON.
"""

import json
import os
import re
import socket
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

WINDOWS = ("five_hour", "seven_day")
HEADROOM_URL = "http://127.0.0.1:8787/stats"


def state_dir():
    """Where the books are kept."""
    base = os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state"
    return Path(base) / "agent-usage/claude"


def load(path):
    """A JSON file, or nothing."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(path, data):
    """Replaces a JSON file whole."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    os.replace(tmp, path)


def newer(old, new):
    """The later of two readings of one limit window; use only rises within it."""
    return max(
        (w for w in (old, new) if w),
        key=lambda w: (w["resets_at"], w["pct"]),
        default=None,
    )


def merge(old, new):
    """Both windows of two readings."""
    merged = {name: newer(old.get(name), new.get(name)) for name in WINDOWS}
    return {name: window for name, window in merged.items() if window}


def record(status, today=None):
    """Takes in one statusline update."""
    today = today or date.today()
    root = state_dir()

    limits = {}
    for name in WINDOWS:
        window = (status.get("rate_limits") or {}).get(name) or {}
        if "used_percentage" in window and "resets_at" in window:
            limits[name] = {
                "pct": window["used_percentage"],
                "resets_at": window["resets_at"],
            }
    if limits:
        path = root / "limits.json"
        save(path, merge(load(path), limits))

    session = str(status.get("session_id") or "")
    total = (status.get("cost") or {}).get("total_cost_usd")
    model = (status.get("model") or {}).get("id") or ""
    if not re.fullmatch(r"[\w-]+", session) or total is None:
        return
    path = root / "sessions" / f"{session}.json"
    state = load(path)
    last = state.get("last", 0)
    # A total that fell means Claude Code started counting again.
    spent = total - last if total >= last else total
    days = state.get("days", {})
    # Other providers' models are priced as if they were Claude's, so skip them.
    if spent > 0 and (not model or model.startswith("claude")):
        days[today.isoformat()] = days.get(today.isoformat(), 0) + spent
    if total != last:
        save(path, {"last": total, "days": days})


def headroom_limits():
    """Limits Headroom polls for the account, when Claude runs through it."""
    try:
        with urllib.request.urlopen(HEADROOM_URL, timeout=2) as response:
            latest = json.load(response)["subscription_window"]["latest"]
        limits = {}
        for name in WINDOWS:
            window = latest.get(name)
            if window and window.get("resets_at"):
                reset = datetime.fromisoformat(window["resets_at"].replace("Z", "+00:00"))
                limits[name] = {
                    "pct": window["utilization_pct"],
                    "resets_at": int(reset.timestamp()),
                }
        return limits
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}


def report(today=None, headroom=headroom_limits):
    """This machine's spend and the account's limits."""
    today = today or date.today()
    # The last seven days, oldest first.
    days = [(today - timedelta(days=ago)).isoformat() for ago in range(6, -1, -1)]
    root = state_dir()
    spent = dict.fromkeys(days, 0)
    sessions = list((root / "sessions").glob("*.json"))
    for path in sessions:
        try:
            # Untouched for over a week: nothing in it can still count.
            if time.time() - path.stat().st_mtime > 8 * 86400:
                path.unlink()
                continue
        except OSError:
            continue
        for day, usd in load(path).get("days", {}).items():
            if day in spent:
                spent[day] += usd
    return {
        "host": socket.gethostname(),
        "recording": bool(sessions),
        "days": list(spent.values()),
        "limits": merge(load(root / "limits.json"), headroom()),
    }


def main(argv):
    """The command line."""
    if argv == ["report"]:
        print(json.dumps(report()))
    elif argv == ["record"]:
        raw = sys.stdin.buffer.read()
        # Pass it on first: the statusline behind us matters more than our books.
        sys.stdout.buffer.write(raw)
        sys.stdout.flush()
        try:
            record(json.loads(raw))
        except Exception as error:  # pylint: disable=broad-exception-caught
            print(f"agent-usage: {error}", file=sys.stderr)
    else:
        sys.exit("usage: usage.py record|report")


if __name__ == "__main__":
    main(sys.argv[1:])
