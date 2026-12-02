"""/api/admin/emails: the outbox list (no bodies), the test mail, and contact_email."""

from datetime import UTC, datetime, timedelta

import pytest
from accounts_helpers import _account, _client
from sqlalchemy import text

from sdweb.mail import MAIL_DISABLED
from sdweb.models import OutboxMessage

pytestmark = pytest.mark.pg
URL = "/api/admin/emails"
NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


class Quiet:
    def call(self, verb, payload=None, *, session=None):
        return {"partition_max_s": 86400}


@pytest.fixture
def adm(env):
    app, _, outbox = env
    app.state.agent = Quiet()
    _account(app, "amasha")
    _account(app, "dinuka", role="admin")
    with app.state.sessionmaker() as s, s.begin():
        s.execute(text("TRUNCATE outbox RESTART IDENTITY"))
        s.execute(text("DELETE FROM settings WHERE key = 'contact_email'"))
        for i in range(5):
            s.add(OutboxMessage(
                to_addr=f"u{i}@x.org", subject=f"Subject {i}", html="<p>SECRET-HTML</p>",
                text="SECRET-TEXT", kind="set_password", created_at=NOW + timedelta(minutes=i),
                next_attempt_at=NOW,
                sent_at=NOW if i == 0 else None,
                last_error=MAIL_DISABLED if i == 1 else ("smtp down" if i == 2 else None)))
    return app, outbox, _client(app, "amasha"), _client(app, "dinuka")


def test_list_is_newest_first_without_bodies(adm):
    _, _, _, admin = adm
    body = admin.get(URL).json()
    rows = body["emails"]
    assert [r["id"] for r in rows] == [5, 4, 3, 2, 1]
    assert set(rows[0]) >= {"id", "created_at", "kind", "to", "subject", "status", "sent_at",
                            "last_error"}
    assert "SECRET" not in admin.get(URL).text and "html" not in rows[0] and "text" not in rows[0]
    by_id = {r["id"]: r["status"] for r in rows}
    assert by_id == {1: "sent", 2: "held", 3: "failed", 4: "pending", 5: "pending"}


def test_list_pages_with_limit_and_before(adm):
    _, _, _, admin = adm
    first = admin.get(URL, params={"limit": 2}).json()
    assert [r["id"] for r in first["emails"]] == [5, 4] and first["has_more"] is True
    nxt = admin.get(URL, params={"limit": 2, "before": 4}).json()
    assert [r["id"] for r in nxt["emails"]] == [3, 2]
    assert admin.get(URL, params={"before": 2}).json()["has_more"] is False


def test_test_mail_goes_to_the_calling_admin_only(adm):
    _, outbox, _, admin = adm
    r = admin.post(f"{URL}/test")
    assert r.status_code == 200
    assert [(to, kind) for to, kind, _ in outbox] == [("dinuka@x.org", "test")]


def test_only_admins_and_not_while_viewing_as(adm):
    app, outbox, user, admin = adm
    assert user.get(URL).status_code == 403 and user.post(f"{URL}/test").status_code == 403
    uid = _account(app, "kasun")
    assert admin.post(f"/api/admin/view-as/{uid}").status_code == 200
    assert admin.get(URL).status_code == 403 and admin.post(f"{URL}/test").status_code == 403
    assert outbox == []


def test_contact_email_is_one_valid_address_or_empty(adm):
    _, _, _, admin = adm
    assert admin.get("/api/admin/settings").json()["settings"]["contact_email"] is None
    for bad in ("nope", "a@b", "a@x.org, b@x.org", 5):
        r = admin.put("/api/admin/settings", json={"contact_email": bad})
        assert r.status_code == 422, bad
    r = admin.put("/api/admin/settings", json={"contact_email": " Help@X.org "})
    assert r.json()["settings"]["contact_email"] == "help@x.org"
    r = admin.put("/api/admin/settings", json={"contact_email": ""})
    assert r.json()["settings"]["contact_email"] is None

