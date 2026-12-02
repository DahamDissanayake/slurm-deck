"""GET /api/health: the unauthenticated liveness check Compose waits on."""

from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from sdweb.agent import AgentCallError
from sdweb.app import create_app
from sdweb.config import load_settings


class _Session:
    def __init__(self, ok: bool) -> None:
        self.ok = ok

    def execute(self, stmt):
        assert str(stmt) == "SELECT 1"
        if not self.ok:
            raise RuntimeError("secret db detail")


class _Agent:
    def __init__(self, mode: str) -> None:
        self.mode, self.calls = mode, []

    def call(self, verb, payload=None, *, session=None):
        self.calls.append((verb, session))
        if self.mode == "down":
            raise AgentCallError("agent_unavailable", "secret socket detail", 503)
        if self.mode == "no_session":   # reachable: it answered, just not for us
            raise AgentCallError("no_session", "Sign in again.", 401)
        return {}


def _client(db_ok: bool, agent_mode: str) -> TestClient:
    app = create_app(load_settings({"SD_DATABASE_URL": "postgresql://u@localhost/none"}),
                     agent=_Agent(agent_mode))

    @contextmanager
    def maker():
        yield _Session(db_ok)

    app.state.sessionmaker = maker
    return TestClient(app)


def test_health_reports_db_and_agent():
    r = _client(True, "no_session").get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"ok": True, "db": True, "agent": True}


def test_health_503_when_db_is_down():
    r = _client(False, "ok").get("/api/health")
    assert r.status_code == 503
    assert r.json() == {"ok": False, "db": False, "agent": True}


def test_health_503_when_agent_is_down():
    r = _client(True, "down").get("/api/health")
    assert r.status_code == 503
    assert r.json() == {"ok": False, "db": True, "agent": False}
    assert "secret" not in r.text


@pytest.mark.parametrize("db_ok", [True, False])
def test_health_needs_no_session_cookie(db_ok):
    c = _client(db_ok, "ok")
    assert not c.cookies
    assert c.get("/api/health").status_code in (200, 503)
    assert c.get("/api/health", headers={"x-csrf-token": ""}).json()["db"] is db_ok


def test_health_is_not_served_on_the_session_origin():
    c = _client(True, "ok")
    r = c.get("/api/health", headers={"host": "sessions.slurmdeck.local"})
    assert r.status_code == 404
