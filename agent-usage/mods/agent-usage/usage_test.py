"""Tests for usage.py."""

# pylint: disable=missing-function-docstring,redefined-outer-name,unused-argument

import json
import os
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest  # pylint: disable=import-error

import usage

TODAY = date(2026, 3, 10)


@pytest.fixture
def state(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path))
    monkeypatch.setenv("PI_CODING_AGENT_SESSION_DIR", str(tmp_path / "pi-sessions"))
    monkeypatch.delenv("OPENCODE_API_KEY", raising=False)
    return tmp_path


def status(total, session="s1", model="claude-x", limits=None):
    data = {"session_id": session, "model": {"id": model}, "cost": {"total_cost_usd": total}}
    if limits:
        data["rate_limits"] = limits
    return data


def report(day=TODAY, headroom=None, go=None):
    return usage.report(today=day, headroom=lambda: headroom or {}, go=lambda: go or {})


def test_nothing_recorded(state):
    result = report()
    assert (result["recording"], result["days"], result["limits"]) == (False, {}, {})


def test_running_total_is_counted_once_and_split_by_day(state):
    usage.record(status(1.0), TODAY - timedelta(days=1))
    usage.record(status(1.0), TODAY)
    usage.record(status(3.5), TODAY)
    result = report()
    assert result["days"] == {"2026-03-09": 1.0, "2026-03-10": 2.5}


def test_total_that_starts_again_still_adds(state):
    usage.record(status(5.0), TODAY)
    usage.record(status(2.0), TODAY)
    assert report()["days"]["2026-03-10"] == 7.0


def test_week_is_seven_days_and_sessions_add_up(state):
    usage.record(status(1.0, "old"), TODAY - timedelta(days=7))
    usage.record(status(2.0, "edge"), TODAY - timedelta(days=6))
    usage.record(status(4.0, "now"), TODAY)
    result = report()
    assert result["days"] == {"2026-03-04": 2.0, "2026-03-10": 4.0}


def test_other_providers_and_bad_ids_are_skipped(state):
    usage.record(status(1.0, model="kimi"), TODAY)
    usage.record(status(1.0, "../x"), TODAY)
    assert not report()["days"]


def test_limits_keep_the_latest_window_and_highest_use(state):
    def limits(pct, resets_at):
        return {"five_hour": {"used_percentage": pct, "resets_at": resets_at}}

    usage.record(status(1.0, limits=limits(80, 100)), TODAY)
    usage.record(status(1.0, limits=limits(10, 200)), TODAY)
    usage.record(status(1.0, limits=limits(90, 100)), TODAY)
    assert report()["limits"]["five_hour"] == {"pct": 10, "resets_at": 200}
    headroom = {"five_hour": {"pct": 12, "resets_at": 200}}
    assert report(headroom=headroom)["limits"]["five_hour"]["pct"] == 12


def test_record_passes_stdin_through_even_when_unreadable(state):
    for raw in (json.dumps(status(1.0)).encode(), b"not json"):
        done = subprocess.run(
            [sys.executable, str(Path(usage.__file__)), "record"],
            input=raw, capture_output=True, check=True,
        )
        assert done.stdout == raw


def test_bedrock_and_vertex_claude_models_count(state):
    usage.record(status(1.0, "a", "us.anthropic.claude-x-v1:0"), TODAY)
    usage.record(status(1.0, "b", "claude-x@1"), TODAY)
    assert report()["days"]["2026-03-10"] == 2.0


def test_resuming_an_old_session_counts_only_the_increase(state):
    usage.record(status(10.0), TODAY - timedelta(days=9))
    path = usage.state_dir() / "sessions/s1.json"
    os.utime(path, (0, 0))
    assert (report()["recording"], report()["days"]) == (False, {})
    usage.record(status(12.0), TODAY)
    assert report()["days"] == {"2026-03-10": 2.0}


def test_limit_without_a_reset_is_ignored_and_cost_still_counts(state):
    limits = {"five_hour": {"used_percentage": 5, "resets_at": None}}
    usage.record(status(1.0, limits=limits), TODAY)
    result = report()
    assert (result["limits"], result["days"]) == ({}, {"2026-03-10": 1.0})


def test_go_usage_reads_all_three_meters(state, monkeypatch):
    monkeypatch.setenv("OPENCODE_API_KEY", "test-key")
    body = {"usage": {
        "rolling": {"status": "ok", "percent": 30, "resetsAt": "2026-11-21T15:00:00.000Z"},
        "weekly": {
            "status": "rate-limited", "percent": 100, "resetsAt": "2026-11-23T00:00:00.000Z",
        },
        "monthly": {"status": "ok", "percent": 50, "resetsAt": "2026-12-01T00:00:00.000Z"},
    }}

    class Response:
        """A response holding the Go usage JSON."""

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return json.dumps(body).encode()

    seen = {}

    def urlopen(request, timeout=None):
        seen["url"] = request.full_url
        seen["auth"] = request.get_header("Authorization")
        seen["agent"] = request.get_header("User-agent")
        return Response()

    monkeypatch.setattr(usage.urllib.request, "urlopen", urlopen)
    limits = usage.go_limits()
    assert seen == {
        "url": usage.GO_USAGE_URL,
        "auth": "Bearer test-key",
        "agent": "herdr-agent-usage/1.0",
    }
    assert limits["rolling"] == {
        "pct": 30,
        "resets_at": int(datetime(2026, 11, 21, 15, tzinfo=timezone.utc).timestamp()),
    }
    assert limits["weekly"]["pct"] == 100
    assert limits["monthly"]["pct"] == 50


def test_go_usage_without_a_key_is_empty(state, monkeypatch):
    monkeypatch.setenv("HOME", str(state))
    assert not usage.go_limits()


def test_go_parse_keeps_good_meters_when_one_reset_is_bad():
    payload = {"usage": {
        "rolling": {"percent": 10, "resetsAt": "not a time"},
        "weekly": {"percent": 20, "resetsAt": "2026-11-23T00:00:00Z"},
        "monthly": {"percent": 30, "resetsAt": "2026-12-01T00:00:00Z"},
    }}
    limits = usage.parse_go(payload)
    assert sorted(limits) == ["monthly", "weekly"]


def test_a_failing_go_fetch_keeps_the_limits_only_briefly(state, monkeypatch):
    def urlopen(*_args, **_kwargs):
        raise OSError("down")

    monkeypatch.setenv("OPENCODE_API_KEY", "test-key")
    monkeypatch.setattr(usage.urllib.request, "urlopen", urlopen)
    limits = {"rolling": {"pct": 30, "resets_at": 200}}
    path = usage.pi_state_dir() / "go.json"
    usage.save(path, {"at": usage.time.time() - 300, "limits": limits})
    assert usage.go_limits() == limits
    usage.save(path, {"at": usage.time.time() - 700, "limits": limits})
    assert not usage.go_limits()


def test_cached_go_limits_go_with_the_key(state, monkeypatch):
    monkeypatch.setenv("HOME", str(state))
    limits = {"rolling": {"pct": 30, "resets_at": 200}}
    usage.save(usage.pi_state_dir() / "go.json", {"at": usage.time.time(), "limits": limits})
    assert not usage.go_limits()


def _write_session(name, *entries):
    sessions = Path(os.environ["PI_CODING_AGENT_SESSION_DIR"])
    sessions.mkdir(exist_ok=True)
    with (sessions / name).open("a", encoding="utf-8") as handle:
        handle.writelines(json.dumps(entry) + "\n" for entry in entries)


def test_entries_copied_into_a_fork_count_once(state):
    first = _pi_message(1.0, entry_id="a")
    _write_session("parent.jsonl", first)
    assert usage.pi_spend(TODAY) == {"2026-03-10": 1.0}
    _write_session("fork.jsonl", first, _pi_message(2.0, entry_id="b"))
    assert usage.pi_spend(TODAY) == {"2026-03-10": 3.0}
    assert usage.pi_spend(TODAY) == {"2026-03-10": 3.0}


def test_a_summary_belongs_to_the_provider_switched_to(state):
    def switch(provider):
        return {"type": "model_change", "provider": provider, "modelId": "x"}

    def summary(entry_id, total, kind="compaction"):
        return {"type": kind, "id": entry_id, "timestamp": "2026-03-10T12:00:00",
                "usage": {"cost": {"total": total}}}

    _write_session("s.jsonl", _pi_message(9.0, provider="anthropic"),
                   switch("opencode-go"), summary("a", 4.0))
    assert usage.pi_spend(TODAY) == {"2026-03-10": 4.0}
    # The switch is remembered between reads.
    _write_session("s.jsonl", summary("b", 1.0, "branch_summary"),
                   switch("anthropic"), summary("c", 8.0))
    assert usage.pi_spend(TODAY) == {"2026-03-10": 5.0}


def test_sessions_without_counted_spend_are_not_recording(state):
    _write_session("s.jsonl", _pi_message(9.0, provider="anthropic"))
    assert report()["go_recording"] is False


def _pi_message(total, provider="opencode-go", timestamp="2026-03-10T12:00:00", entry_id=None):
    entry_id = entry_id or f"{provider}-{total}"
    return {"type": "message", "id": entry_id, "timestamp": timestamp, "message": {
        "role": "assistant", "provider": provider, "model": "x", "content": [],
        "usage": {"cost": {"total": total}},
    }}


def test_pi_spend_reads_new_lines_once_and_skips_other_providers(state):
    sessions = Path(os.environ["PI_CODING_AGENT_SESSION_DIR"])
    sessions.mkdir()
    path = sessions / "s.jsonl"
    day = usage.local_day("2026-03-10T12:00:00")
    path.write_text("\n".join(json.dumps(entry) for entry in (
        _pi_message(2.0),
        _pi_message(9.0, provider="qwen4-desk"),
        {"type": "message", "timestamp": "2026-03-10T12:00:00", "message": "oops"},
    )) + "\n")
    assert usage.pi_spend(TODAY) == {day: 2.0}
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(_pi_message(1.0)) + "\n")
    assert usage.pi_spend(TODAY) == {day: 3.0}


def test_report_keeps_pi_spend_apart_from_claude(state):
    sessions = Path(os.environ["PI_CODING_AGENT_SESSION_DIR"])
    sessions.mkdir()
    (sessions / "s.jsonl").write_text(json.dumps(_pi_message(1.5)) + "\n")
    day = usage.local_day("2026-03-10T12:00:00")
    limits = {"rolling": {"pct": 30, "resets_at": 200}}
    result = report(go=limits)
    assert (result["days"], result["recording"]) == ({}, False)
    assert (result["go_days"], result["go_recording"]) == ({day: 1.5}, True)
    assert result["go"] == limits
