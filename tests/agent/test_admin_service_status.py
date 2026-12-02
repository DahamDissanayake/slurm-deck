"""Backup health on admin.service_status and cluster.disk_free."""

import os
from datetime import UTC, datetime

from test_verbs_admin import admin  # noqa: F401  (the fixture)


def _stamp(path, when):
    path.write_text("x")
    ts = when.timestamp()
    os.utime(path, (ts, ts))


def test_reports_last_backup_age(admin):  # noqa: F811
    r = admin.call("admin.service_status", as_="admin:dinuka")
    assert r["last_backup_at"] is None
    assert {"sd-backup.timer", "sd-backup.service", "sd-db-firewall"} <= set(r["login"])
    folder = admin.dir / "backups"
    folder.mkdir()
    old, new = datetime(2026, 11, 30, 2, 0, tzinfo=UTC), datetime(2026, 12, 1, 2, 5, tzinfo=UTC)
    _stamp(folder / "sd-20261130.dump", old)
    _stamp(folder / "sd-20261201.dump", new)
    _stamp(folder / "sd-20261202-config.tar.gz", datetime(2026, 12, 2, 2, 5, tzinfo=UTC))
    r = admin.call("admin.service_status", as_="admin:dinuka")
    assert r["last_backup_at"] == "2026-12-01T02:05:00+00:00"


def test_disk_free_carries_the_backup_time(admin):  # noqa: F811
    assert admin.call("cluster.disk_free", as_="worker")["last_backup_at"] is None
    folder = admin.dir / "backups"
    folder.mkdir()
    _stamp(folder / "sd-20261201.dump", datetime(2026, 12, 1, 2, 5, tzinfo=UTC))
    got = admin.call("cluster.disk_free", as_="worker")["last_backup_at"]
    assert got == "2026-12-01T02:05:00+00:00"
