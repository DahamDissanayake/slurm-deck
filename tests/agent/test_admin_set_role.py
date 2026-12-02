"""admin.set_role: the root-owned admins file is edited atomically, admins only."""

import json
import os
import stat

import pytest

from sdweb.agent import AgentCallError

ADMIN = "admin:dinuka"


@pytest.fixture
def admins(agent, monkeypatch):
    from deckagent.verbs import admin as admin_verbs

    path = agent.dir / "admins"
    path.write_text("# first\ndinuka\n")
    monkeypatch.setattr(admin_verbs, "_admins_file", lambda ctx: str(path))
    return path


def _set(agent, name, role, as_=ADMIN):
    return agent.call("admin.set_role", {"username": name, "role": role}, as_=as_)


def _err(agent, name, role, as_=ADMIN):
    with pytest.raises(AgentCallError) as e:
        _set(agent, name, role, as_)
    return e.value


def test_promote_then_demote_edits_the_file_and_keeps_the_rest(agent, admins):
    assert _set(agent, "kasun", "admin")["changed"] is True
    assert admins.read_text().splitlines() == ["# first", "dinuka", "kasun"]
    assert stat.S_IMODE(os.stat(admins).st_mode) == 0o644
    assert _set(agent, "kasun", "admin")["changed"] is False
    assert admins.read_text().count("kasun") == 1
    _set(agent, "kasun", "user")
    assert admins.read_text().splitlines() == ["# first", "dinuka"]
    assert not [p for p in agent.dir.iterdir() if ".tmp." in p.name]


def test_every_change_is_audited(agent, admins):
    _set(agent, "kasun", "admin")
    lines = [json.loads(x) for x in (agent.dir / "audit").read_text().splitlines()]
    # The server writes one line per request; the verb adds one with the role.
    mine = [e for e in lines if e["verb"] == "admin.set_role" and e.get("target") == "kasun"]
    assert any(e["result"] == "ok" and e["detail"].get("role") == "admin" for e in mine)


def test_a_failed_write_leaves_the_file_unchanged_and_no_temp_file(agent, admins, monkeypatch):
    from deckagent.verbs import admin as admin_verbs

    before = admins.read_text()

    def boom(fd):
        raise OSError("disk full")
    monkeypatch.setattr(admin_verbs.os, "fsync", boom)
    e = _err(agent, "kasun", "admin")
    assert (e.code, e.status) == ("admins_file_failed", 502)
    assert admins.read_text() == before
    assert not [p for p in agent.dir.iterdir() if ".tmp." in p.name]
    lines = [json.loads(x) for x in (agent.dir / "audit").read_text().splitlines()]
    assert any(e["verb"] == "admin.set_role" and e["result"] == "failed"
               and "disk full" in e["detail"].get("error", "") for e in lines)


@pytest.mark.parametrize("as_", ["user:amasha", "worker"])
def test_only_admins_may_call_it(agent, admins, as_):
    assert _err(agent, "kasun", "admin", as_).status == 403
    assert "kasun" not in admins.read_text()


def test_bad_input_and_self_change_are_refused(agent, admins):
    assert _err(agent, "kasun", "root").status == 422
    assert _err(agent, "root", "admin").status == 422
    assert _err(agent, "dinuka", "user").status == 403
    assert admins.read_text() == "# first\ndinuka\n"
