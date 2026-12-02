"""PATCH /api/admin/accounts/{id}/role: both sides change together or not at all."""

import pytest
from accounts_helpers import FakeAgent, _account, _client, _rows
from sqlalchemy import select

from sdweb.agent import AgentCallError
from sdweb.models import AuditEvent

pytestmark = pytest.mark.pg


class RoleAgent(FakeAgent):
    def __init__(self):
        super().__init__()
        self.fail = False

    def call(self, verb, payload=None, *, session=None):
        if verb == "admin.set_role" and self.fail:
            self.calls.append((verb, payload))
            raise AgentCallError("admins_file_failed", "The admins file couldn't be updated.", 502)
        return super().call(verb, payload, session=session)


@pytest.fixture
def flow(env):
    app, _, outbox = env
    agent = RoleAgent()
    app.state.agent = agent
    ids = {n: _account(app, n, role=r) for n, r in
           (("dinuka", "admin"), ("kasun", "admin"), ("amasha", "user"), ("hassan", "user"))}
    return app, agent, ids


def _role(app, name):
    return _rows(app, name)[0].role


def test_promote_then_demote(flow):
    app, agent, ids = flow
    c = _client(app, "dinuka")
    r = c.patch(f"/api/admin/accounts/{ids['amasha']}/role", json={"role": "admin"})
    assert r.status_code == 200 and r.json()["role"] == "admin" and _role(app, "amasha") == "admin"
    r = c.patch(f"/api/admin/accounts/{ids['amasha']}/role", json={"role": "user"})
    assert r.status_code == 200
    assert _role(app, "amasha") == "user"
    assert [c[1] for c in agent.calls if c[0] == "admin.set_role"] == [
        {"username": "amasha", "role": "admin"}, {"username": "amasha", "role": "user"}]
    with app.state.sessionmaker() as s:
        events = s.scalars(select(AuditEvent).where(AuditEvent.action == "account.role")).all()
    assert [e.detail for e in events] == [{"old": "user", "new": "admin"},
                                          {"old": "admin", "new": "user"}]


def test_self_is_refused_and_an_unknown_account_is_not_found(flow):
    app, agent, ids = flow
    c = _client(app, "dinuka")
    r = c.patch(f"/api/admin/accounts/{ids['dinuka']}/role", json={"role": "user"})
    assert r.status_code == 409 and r.json()["error"] == "self" and _role(app, "dinuka") == "admin"
    assert c.patch("/api/admin/accounts/999/role", json={"role": "admin"}).status_code == 404
    r = c.patch(f"/api/admin/accounts/{ids['amasha']}/role", json={"role": "root"})
    assert r.status_code == 422
    assert not agent.calls


def test_the_last_active_admin_is_never_demoted(flow):
    """guard_admin_change refuses with 409 when no other active admin would remain."""
    from sdweb.accounts.service import guard_admin_change
    from sdweb.deps import ApiError

    app, agent, ids = flow
    from sdweb.models import Account
    with app.state.sessionmaker() as s, s.begin():
        s.execute(Account.__table__.update().where(Account.username == "kasun")
                  .values(status="disabled"))
        actor = s.get(Account, ids["amasha"])
        with pytest.raises(ApiError) as e:
            guard_admin_change(s, actor, s.get(Account, ids["dinuka"]))
    assert e.value.status == 409 and e.value.code == "last_admin"


def test_an_agent_failure_leaves_both_sides_unchanged(flow):
    app, agent, ids = flow
    agent.fail = True
    c = _client(app, "dinuka")
    r = c.patch(f"/api/admin/accounts/{ids['amasha']}/role", json={"role": "admin"})
    assert r.status_code == 502 and _role(app, "amasha") == "user"
    with app.state.sessionmaker() as s:
        assert s.scalars(select(AuditEvent).where(AuditEvent.action == "account.role")).all() == []


def test_non_admins_and_view_as_get_403(flow):
    app, agent, ids = flow
    u = _client(app, "amasha")
    r = u.patch(f"/api/admin/accounts/{ids['hassan']}/role", json={"role": "admin"})
    assert r.status_code == 403
    c = _client(app, "dinuka")
    assert c.post(f"/api/admin/view-as/{ids['amasha']}").status_code == 200
    r = c.patch(f"/api/admin/accounts/{ids['hassan']}/role", json={"role": "admin"})
    assert r.status_code == 403 and _role(app, "hassan") == "user"
    assert not any(c[0] == "admin.set_role" for c in agent.calls)
