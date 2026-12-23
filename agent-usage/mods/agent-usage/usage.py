#!/usr/bin/env python3
"""Keeps Claude Code and Pi spend and limits for the agent-usage mod.

usage.py record   Claude Code statusline JSON on stdin, passed through unchanged.
usage.py report   This machine's totals and the accounts' limits as JSON.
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
from stat import S_ISREG

WINDOWS = ("five_hour", "seven_day")
GO_WINDOWS = ("rolling", "weekly", "monthly")
HEADROOM_URL = "http://127.0.0.1:8787/stats"
GO_USAGE_URL = "https://opencode.ai/inference/go/v1/usage"
GO_USAGE_TTL = 60
# How long the last limits stand in for a failing fetch.
GO_USAGE_GRACE = 600
PI_PROVIDER = "opencode-go"


def state_base():
    """Where all the agent-usage books are kept."""
    base = os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state"
    return Path(base) / "agent-usage"


def state_dir():
    """Where Claude Code's books are kept."""
    return state_base() / "claude"


def pi_state_dir():
    """Where Pi's books are kept."""
    return state_base() / "pi"


def pi_sessions_dir():
    """Where Pi keeps its session files."""
    override = os.environ.get("PI_CODING_AGENT_SESSION_DIR")
    if override:
        return Path(override)
    agent = os.environ.get("PI_CODING_AGENT_DIR") or Path.home() / ".pi/agent"
    return Path(agent) / "sessions"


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


def opencode_key():
    """The OpenCode Go API key, from the environment or its usual file."""
    key = (os.environ.get("OPENCODE_API_KEY") or "").strip()
    if key:
        return key
    try:
        path = Path.home() / ".config/claude/opencode-go.key"
        return path.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def go_reading(resets, pct):
    """One Go meter from its ISO reset time and percent."""
    try:
        reset = datetime.fromisoformat(resets.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None
    return reading(pct, int(reset.timestamp()))


def parse_go(payload):
    """The three Go meters from a usage response."""
    usage = payload.get("usage") if isinstance(payload, dict) else None
    if not isinstance(usage, dict):
        return {}
    limits = {}
    for name in GO_WINDOWS:
        window = usage.get(name)
        if not isinstance(window, dict) or not isinstance(window.get("resetsAt"), str):
            continue
        found = go_reading(window["resetsAt"], window.get("percent"))
        if found:
            limits[name] = found
    return limits


def go_limits():
    """OpenCode Go's usage meters for this account, cached for a minute."""
    key = opencode_key()
    if not key:
        return {}
    path = pi_state_dir() / "go.json"
    cached = load(path)
    limits = cached.get("limits") if isinstance(cached, dict) else None
    saved = cached.get("at") if isinstance(cached, dict) else None
    if not isinstance(limits, dict) or not isinstance(saved, (int, float)):
        limits, saved = {}, 0
    age = time.time() - saved
    if limits and age < GO_USAGE_TTL:
        return limits
    try:
        request = urllib.request.Request(
            GO_USAGE_URL,
            headers={
                "Authorization": f"Bearer {key}",
                "Accept": "application/json",
                "User-Agent": "herdr-agent-usage/1.0",
            },
        )
        with urllib.request.urlopen(request, timeout=4) as response:
            fresh = parse_go(json.load(response))
        if fresh:
            save(path, {"at": time.time(), "limits": fresh})
            return fresh
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    # One failed request should not blank the line, but old limits must not
    # pass for current ones.
    return limits if age < GO_USAGE_GRACE else {}


def local_day(timestamp):
    """The local date of an ISO timestamp from a Pi session entry."""
    if not isinstance(timestamp, str):
        return None
    try:
        moment = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo:
        moment = moment.astimezone()
    return moment.date().isoformat()


def pi_entry(entry, provider):
    """A Pi session entry's (provider, local day, cost)."""
    kind = entry.get("type")
    if kind == "message":
        message = entry.get("message")
        if not isinstance(message, dict) or message.get("role") != "assistant":
            return provider, None, 0.0
        provider = message.get("provider") or provider
        usage = message.get("usage")
    elif kind == "model_change":
        # Summaries do not name their provider, so follow the switches.
        return entry.get("provider") or provider, None, 0.0
    elif kind in ("usage", "compaction", "branch_summary"):
        provider = entry.get("provider") or provider
        usage = entry.get("usage")
    else:
        return provider, None, 0.0
    if provider != PI_PROVIDER or not isinstance(usage, dict):
        return provider, None, 0.0
    cost = usage.get("cost")
    cost = cost.get("total") if isinstance(cost, dict) else None
    if not isinstance(cost, (int, float)) or not math.isfinite(cost) or cost <= 0:
        return provider, None, 0.0
    return provider, local_day(entry.get("timestamp")), cost


def _read_pi_chunk(chunk, provider, spent, start, end):
    """Adds the spend in whole lines of one Pi session chunk to spent."""
    complete = chunk.rfind(b"\n") + 1
    for line in chunk[:complete].splitlines():
        if b'"usage"' not in line and b'"model_change"' not in line:
            continue
        try:
            entry = json.loads(line)
        except (ValueError, UnicodeDecodeError):
            continue
        if not isinstance(entry, dict):
            continue
        provider, day, cost = pi_entry(entry, provider)
        if day and cost and start <= day <= end:
            # A forked session copies its parent's entries, ids and all.
            spent[f"{entry.get('id')} {entry.get('timestamp')}"] = [day, cost]
    return provider, complete


def _read_pi_file(path, info, old, start, end):
    """Reads the part of a Pi session file that is new since old."""
    if "spent" not in old:
        old = {}
    if (
        info.st_ino == old.get("inode")
        and info.st_size == old.get("size")
        and info.st_mtime_ns == old.get("mtime_ns")
    ):
        return old
    offset = old.get("offset", 0)
    spent = dict(old.get("spent") or {})
    provider = old.get("provider")
    if info.st_ino != old.get("inode") or info.st_size < offset:
        offset, spent, provider = 0, {}, None
    try:
        with path.open("rb") as handle:
            handle.seek(offset)
            chunk = handle.read()
    except OSError:
        return old
    provider, complete = _read_pi_chunk(chunk, provider, spent, start, end)
    return {
        "inode": info.st_ino,
        "size": info.st_size,
        "mtime_ns": info.st_mtime_ns,
        "offset": offset + complete,
        "provider": provider,
        "spent": {key: made for key, made in spent.items() if made[0] >= start},
    }


def _sum_pi_days(states, start, end):
    """Adds up the cached sessions inside the week, each entry once."""
    entries = {}
    for state in states:
        entries.update(state.get("spent") or {})
    days = {}
    for day, usd in entries.values():
        if start <= day <= end:
            days[day] = days.get(day, 0) + usd
    return days


def pi_spend(today=None):
    """This machine's Pi spend for the last week, per local day.

    Pi writes one JSONL file per session and appends to it, so each file is
    read only from where the last report stopped.
    """
    today = today or date.today()
    start = (today - timedelta(days=6)).isoformat()
    end = today.isoformat()
    cache_path = pi_state_dir() / "sessions.json"
    cache = load(cache_path)
    if not isinstance(cache, dict):
        cache = {}
    current = {}
    cutoff = time.time() - 8 * 86400
    try:
        files = list(pi_sessions_dir().glob("**/*.jsonl"))
    except OSError:
        files = []
    for path in files:
        key = str(path)
        try:
            info = path.stat()
        except OSError:
            continue
        if not S_ISREG(info.st_mode) or info.st_mtime < cutoff:
            continue
        state = _read_pi_file(path, info, cache.get(key) or {}, start, end)
        if state:
            current[key] = state
    spent = _sum_pi_days(current.values(), start, end)
    save(cache_path, current)
    return spent


def report(today=None, headroom=headroom_limits, go=go_limits):
    """This machine's spend and the accounts' limits."""
    today = today or date.today()
    week_start = (today - timedelta(days=6)).isoformat()
    root = state_dir()
    spent = {}
    # Session files are never deleted: a resumed session needs its last total.
    for path in (root / "sessions").glob("*.json"):
        try:
            # Untouched for over a week: nothing in it can still count.
            if time.time() - path.stat().st_mtime > 8 * 86400:
                continue
        except OSError:
            continue
        for day, usd in load(path).get("days", {}).items():
            if week_start <= day <= today.isoformat():
                spent[day] = spent.get(day, 0) + usd
    go_days = pi_spend(today)
    return {
        "host": socket.gethostname(),
        "recording": bool(spent),
        "days": spent,
        "limits": merge(load(root / "limits.json"), headroom()),
        "go_recording": bool(go_days),
        "go_days": go_days,
        "go": go(),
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
