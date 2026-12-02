"""admin.disk_usage measures in a background thread: it returns at once."""

import threading
import time

import pytest
from test_verbs_usage import usage  # noqa: F401  (the fixture)

from deckagent.protocol import AgentError

ADMIN = "admin:dinuka"


@pytest.fixture
def slow_du(usage, monkeypatch):  # noqa: F811
    from deckagent.verbs import usage as usage_mod

    gate, started = threading.Event(), []

    def du(ident, tree):
        started.append(tree)
        gate.wait(10)
        return {"amasha": 100}
    monkeypatch.setattr(usage_mod, "_du", du)
    usage.gate, usage.started, usage.mod = gate, started, usage_mod
    yield usage
    gate.set()


def _wait(usage, **payload):  # noqa: F811
    for _ in range(200):
        r = usage.call("admin.disk_usage", payload, as_=ADMIN)
        if not r["measuring"]:
            return r
        time.sleep(0.02)
    raise AssertionError("still measuring")


def test_returns_fast_with_measuring_true_and_the_result_appears(slow_du):
    t0 = time.monotonic()
    r = slow_du.call("admin.disk_usage", as_=ADMIN)
    assert time.monotonic() - t0 < 2
    assert r["measuring"] is True and r["users"] == [] and r["measured_at"] is None
    slow_du.gate.set()
    done = _wait(slow_du)
    assert done["users"][0]["user"] == "amasha" and done["total_bytes"] == 200
    assert done["measured_at"] and done["error"] is None


def test_no_second_concurrent_run(slow_du):
    for _ in range(3):
        assert slow_du.call("admin.disk_usage", {"refresh": True}, as_=ADMIN)["measuring"]
    time.sleep(0.2)
    assert len(slow_du.started) == 1   # the first tree only: one run, blocked at the gate
    slow_du.gate.set()
    _wait(slow_du)
    assert len(slow_du.started) == 2   # users and jobs trees of that single run


def test_refresh_waits_a_minute_but_a_failed_run_retries_at_once(slow_du, monkeypatch):
    slow_du.gate.set()
    _wait(slow_du)
    slow_du.call("admin.disk_usage", {"refresh": True}, as_=ADMIN)
    assert len(slow_du.started) == 2   # too soon: still the first run's two trees
    run = next(iter(slow_du.mod._disk_runs.values()))
    run.measured_mono -= 61
    slow_du.call("admin.disk_usage", {"refresh": True}, as_=ADMIN)
    _wait(slow_du)
    assert len(slow_du.started) == 4


def test_an_error_is_reported_and_retry_runs_again(usage, monkeypatch):  # noqa: F811
    from deckagent.verbs import usage as usage_mod

    calls = []

    def du(ident, tree):
        calls.append(tree)
        if len(calls) <= 1:
            raise AgentError("du_failed", "Couldn't measure disk use.", 502)
        return {"amasha": 5}
    monkeypatch.setattr(usage_mod, "_du", du)
    usage.call("admin.disk_usage", as_=ADMIN)
    r = _wait(usage)
    assert r["error"] == "Couldn't measure disk use." and r["users"] == [] and not r["measuring"]
    usage.call("admin.disk_usage", {"refresh": True}, as_=ADMIN)
    r = _wait(usage)
    assert r["error"] is None and r["total_bytes"] == 10
