"""/api/admin/emails: the mail outbox as admins see it (never the bodies) and a
test mail to the calling admin. Admins only, and not while viewing as a user."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from sqlalchemy import select

from sdweb.deps import ApiError, Db, Mailer, SessionCtx, get_mailer, require_admin, require_csrf
from sdweb.mail import MAIL_DISABLED
from sdweb.models import OutboxMessage

router = APIRouter()
MAX_LIMIT = 200


def _real_admin(ctx: Annotated[SessionCtx, Depends(require_admin)]) -> SessionCtx:
    if ctx.acting_as is not None:
        raise ApiError(403, "not_allowed", message="Stop viewing as a user first.")
    return ctx


def _real_admin_csrf(ctx: Annotated[SessionCtx, Depends(require_csrf)]) -> SessionCtx:
    return _real_admin(require_admin(ctx))


Admin = Annotated[SessionCtx, Depends(_real_admin)]
AdminWrite = Annotated[SessionCtx, Depends(_real_admin_csrf)]
Mail = Annotated[Mailer, Depends(get_mailer)]


def _status(row: Any) -> str:
    if row.sent_at is not None:
        return "sent"
    if row.last_error == MAIL_DISABLED:
        return "held"   # queued while mail was off; it goes out when mail is turned on
    return "failed" if row.last_error else "pending"


@router.get("/emails")
def emails(ctx: Admin, db: Db, limit: int = 100, before: int | None = None) -> dict[str, Any]:
    size = min(max(limit, 1), MAX_LIMIT)
    m = OutboxMessage
    q = select(m.id, m.created_at, m.kind, m.to_addr, m.subject, m.sent_at, m.last_error,
               m.attempts).order_by(m.id.desc()).limit(size + 1)
    if before is not None:
        q = q.where(m.id < before)
    rows = db.execute(q).all()
    return {"has_more": len(rows) > size,
            "emails": [{"id": r.id, "created_at": r.created_at.isoformat(), "kind": r.kind,
                        "to": r.to_addr, "subject": r.subject,
                        "status": _status(r),
                        "sent_at": r.sent_at.isoformat() if r.sent_at else None,
                        "attempts": r.attempts, "last_error": r.last_error}
                       for r in rows[:size]]}


@router.post("/emails/test")
def send_test(ctx: AdminWrite, db: Db, mailer: Mail) -> dict[str, Any]:
    mailer(db, to=ctx.account.email, kind="test", context={})
    db.commit()
    return {"to": ctx.account.email}
