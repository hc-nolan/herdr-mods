#!/usr/bin/env python3
"""Keeps Claude Code's spend and limits for the agent-usage mod.

usage.py record   Claude Code statusline JSON on stdin, passed through unchanged.
usage.py report   This machine's totals as JSON.
"""

import fcntl
import json
import math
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


def reading(pct, resets_at):
    """One limit window, or nothing if either figure is missing."""
    for value in (pct, resets_at):
        if not isinstance(value, (int, float)) or not math.isfinite(value):
            return None
    return {"pct": pct, "resets_at": resets_at}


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
    root.mkdir(parents=True, exist_ok=True)
    # Sessions share these files, so only one may read and rewrite at a time.
    with open(root / "lock", "w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        update(root, status, today)


def update(root, status, today):
    """The books, changed while the lock is held."""
    limits = {}
    for name in WINDOWS:
        window = (status.get("rate_limits") or {}).get(name) or {}
        found = reading(window.get("used_percentage"), window.get("resets_at"))
        if found:
            limits[name] = found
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
    if spent > 0 and (not model or "claude" in model):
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
                found = reading(window.get("utilization_pct"), int(reset.timestamp()))
                if found:
                    limits[name] = found
        return limits
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}


def report(today=None, headroom=headroom_limits):
    """This machine's spend and the account's limits."""
    today = today or date.today()
    week_start = (today - timedelta(days=6)).isoformat()
    root = state_dir()
    spent = {}
    # Session files are never deleted: a resumed session needs its last total.
    sessions = list((root / "sessions").glob("*.json"))
    for path in sessions:
        try:
            # Untouched for over a week: nothing in it can still count.
            if time.time() - path.stat().st_mtime > 8 * 86400:
                continue
        except OSError:
            continue
        for day, usd in load(path).get("days", {}).items():
            if week_start <= day <= today.isoformat():
                spent[day] = spent.get(day, 0) + usd
    return {
        "host": socket.gethostname(),
        "recording": bool(sessions),
        "days": spent,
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
        # Close it too, so the statusline is not kept waiting while we record.
        os.close(sys.stdout.fileno())
        try:
            record(json.loads(raw))
        except Exception as error:  # pylint: disable=broad-exception-caught
            print(f"agent-usage: {error}", file=sys.stderr)
    else:
        sys.exit("usage: usage.py record|report")


if __name__ == "__main__":
    main(sys.argv[1:])
