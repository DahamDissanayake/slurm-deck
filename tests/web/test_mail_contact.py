"""Queued mail carries the admin's contact email in its footer."""

import pytest
from accounts_helpers import _account, _client
from sqlalchemy import select

from sdweb.models import OutboxMessage

pytestmark = pytest.mark.pg


class Quiet:
    def call(self, verb, payload=None, *, session=None):
        return {"partition_max_s": 86400}


def test_queued_mail_carries_the_contact_email_from_the_setting(env):
    from sdweb.mail import enqueue

    app = env[0]
    app.state.agent = Quiet()
    _account(app, "dinuka", role="admin")
    admin = _client(app, "dinuka")
    admin.put("/api/admin/settings", json={"contact_email": "help@x.org"})
    with app.state.sessionmaker() as s, s.begin():
        enqueue(s, to="a@x.org", kind="test", context={}, settings=app.state.settings)
        row = s.scalars(select(OutboxMessage).order_by(OutboxMessage.id.desc())).first()
        assert 'mailto:help@x.org' in row.html and "Questions? Contact help@x.org" in row.text
