"""Tests for usage.py."""

# pylint: disable=missing-function-docstring,redefined-outer-name,unused-argument

import json
import os
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

import usage

TODAY = date(2026, 3, 10)


@pytest.fixture
def state(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path))
    return tmp_path


def status(total, session="s1", model="claude-x", limits=None):
    data = {"session_id": session, "model": {"id": model}, "cost": {"total_cost_usd": total}}
    if limits:
        data["rate_limits"] = limits
    return data


def report(day=TODAY, headroom=None):
    return usage.report(today=day, headroom=lambda: headroom or {})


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
    assert report()["recording"] and not report()["days"]
    usage.record(status(12.0), TODAY)
    assert report()["days"] == {"2026-03-10": 2.0}


def test_limit_without_a_reset_is_ignored_and_cost_still_counts(state):
    limits = {"five_hour": {"used_percentage": 5, "resets_at": None}}
    usage.record(status(1.0, limits=limits), TODAY)
    result = report()
    assert (result["limits"], result["days"]) == ({}, {"2026-03-10": 1.0})
