"""Ops smoke tests for the build and deploy hardening, on the login node itself.

Opt-in: SD_E2E=1 (like test_scenarios.py). Run it on the login node as the admin
account, which has passwordless sudo, from the checkout:

    SD_E2E=1 SD_E2E_URL=https://slurmdeck.example.org python3 -m pytest tests/e2e/test_ops_smoke.py

Settings:
SD_E2E_URL           the app (required); the health check needs no sign-in
SD_E2E_CONNECT       optional address to connect to instead of DNS (see conftest.py)
SD_E2E_CA            optional CA file for the site's certificate (else no verify)
SD_E2E_REPO          the deployed checkout, compared with deployed's commit
                     (default /opt/slurm-deck-web)
SD_E2E_DB_CONTAINER  the database container (default deploy-db-1)
SD_E2E_WEB_CONTAINER, SD_E2E_WORKER_CONTAINER, SD_E2E_CADDY_CONTAINER
                     the other containers (default deploy-web-1, deploy-worker-1,
                     deploy-caddy-1)
SD_E2E_BACKUP_DIR    where sd-backup writes (default /var/backups/slurm-deck)
SD_E2E_BACKUP_MAX_H  newest dump may be at most this many hours old (default 36)
Dump contents are never printed.
"""

from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path

import pytest
from e2e_support import Site

REPO = os.environ.get("SD_E2E_REPO", "/opt/slurm-deck-web")
DB = os.environ.get("SD_E2E_DB_CONTAINER", "deploy-db-1")
BACKUP_DIR = os.environ.get("SD_E2E_BACKUP_DIR", "/var/backups/slurm-deck")
BACKUP_MAX_H = float(os.environ.get("SD_E2E_BACKUP_MAX_H", "36"))
CONTAINERS = [os.environ.get("SD_E2E_WEB_CONTAINER", "deploy-web-1"),
              os.environ.get("SD_E2E_WORKER_CONTAINER", "deploy-worker-1"),
              DB, os.environ.get("SD_E2E_CADDY_CONTAINER", "deploy-caddy-1")]


def sudo(*cmd: str, stdin: int | None = subprocess.DEVNULL,
         binary: bool = False) -> subprocess.CompletedProcess:
    return subprocess.run(["sudo", "-n", *cmd], stdin=stdin, capture_output=True,
                          text=not binary, timeout=300)


def sudo_out(*cmd: str) -> str:
    r = sudo(*cmd)
    assert r.returncode == 0, f"{' '.join(cmd)}: {r.stderr.strip()}"
    return str(r.stdout).strip()


def test_health_reports_all_green() -> None:
    r = Site().client().get("/api/health")
    assert r.status_code == 200, r.text[:300]
    assert r.json() == {"ok": True, "db": True, "agent": True}


def test_backup_service_ok_and_timer_enabled() -> None:
    assert sudo_out("systemctl", "show", "sd-backup.service", "-p", "Result",
                    "--value") == "success"
    assert sudo_out("systemctl", "is-enabled", "sd-backup.timer") == "enabled"


def test_newest_backup_is_fresh_and_restorable() -> None:
    found = sudo_out("find", BACKUP_DIR, "-maxdepth", "1", "-type", "f",
                     "-name", "sd-????????.dump", "-printf", "%T@ %p\n")
    assert found, f"no sd-YYYYmmdd.dump in {BACKUP_DIR}"
    stamp, path = max(line.split(" ", 1) for line in found.splitlines())
    age_h = (time.time() - float(stamp)) / 3600
    assert age_h < BACKUP_MAX_H, f"{path} is {age_h:.1f} h old"
    with subprocess.Popen(["sudo", "-n", "cat", path], stdout=subprocess.PIPE) as cat:
        r = subprocess.run(["sudo", "-n", "docker", "exec", "-i", DB, "pg_restore", "--list"],
                           stdin=cat.stdout, capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stderr.strip()[:300]
    assert "TABLE DATA" in r.stdout, f"{path} lists no table data"


def test_deployed_file_matches_the_checkout() -> None:
    body = sudo_out("cat", "/etc/slurm-deck-web/deployed")
    m = re.search(r"^commit=([0-9a-f]{40})$", body, re.M)
    assert m, "deployed has no commit=<40 hex> line"
    assert re.search(r"^at=\S+$", body, re.M), "deployed has no at= line"
    head = sudo_out("git", "-c", f"safe.directory={REPO}", "-C", REPO, "rev-parse", "HEAD")
    assert m.group(1) == head


@pytest.mark.parametrize("container", CONTAINERS)
def test_container_logs_are_capped(container: str) -> None:
    fmt = "{{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config \"max-size\"}} " \
          "{{index .HostConfig.LogConfig.Config \"max-file\"}}"
    assert sudo_out("docker", "inspect", "--format", fmt, container) == "json-file 10m 3"


def test_journald_is_capped() -> None:
    conf = Path("/etc/systemd/journald.conf.d/slurm-deck.conf")
    text = sudo_out("cat", str(conf))
    assert re.search(r"^SystemMaxUse=500M$", text, re.M)
