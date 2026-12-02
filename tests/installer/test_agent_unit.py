"""deck-agent's systemd unit keeps its hardening (SLURM-49 finding 10)."""

import shutil
import subprocess
from pathlib import Path

import pytest

UNIT = Path(__file__).resolve().parents[2] / "deploy/systemd/deck-agent.service"


def _service() -> dict[str, str]:
    section, out = "", {}
    for line in UNIT.read_text().splitlines():
        line = line.strip()
        if line.startswith("["):
            section = line
        elif section == "[Service]" and line and not line.startswith("#"):
            key, _, value = line.partition("=")
            out[key] = value
    return out


def test_the_unit_keeps_only_the_capabilities_deck_agent_uses():
    caps = set(_service()["CapabilityBoundingSet"].split())
    assert caps == {"CAP_SETUID", "CAP_SETGID", "CAP_CHOWN", "CAP_DAC_OVERRIDE",
                    "CAP_DAC_READ_SEARCH", "CAP_FOWNER", "CAP_KILL", "CAP_AUDIT_WRITE"}


def test_the_unit_is_sandboxed():
    s = _service()
    for key in ("NoNewPrivileges", "ProtectKernelTunables", "ProtectKernelModules",
                "ProtectKernelLogs", "ProtectControlGroups", "RestrictNamespaces",
                "LockPersonality", "PrivateTmp"):
        assert s[key] == "yes", key
    # Left out on purpose: it breaks copies inside setgid user folders (see the unit).
    assert "RestrictSUIDSGID" not in s
    assert s["ProtectSystem"] == "strict"
    assert s["ProtectHome"] == "read-only"
    assert s["UMask"] == "0077"
    # Writable: /etc for useradd and resize-pods.sh, the NFS root, useradd's logs.
    assert s["ReadWritePaths"].split() == ["/etc", "-/shared", "-/var/log/lastlog",
                                           "-/var/log/faillog", "-/var/mail"]
    assert s["RuntimeDirectory"] == s["LogsDirectory"] == "slurm-deck-web"


def test_the_unit_runs_as_root_without_a_user_line():
    # SLURM-74: User= with NoNewPrivileges and the sandbox makes systemd drop
    # CAP_SETUID from the permitted set, so every run-as-user call fails.
    assert "User" not in _service()


def _unit_errors(stderr: str) -> list[str]:
    """systemd-analyze lines that are about our unit. The venv and env file only exist on an
    installed host, and lines naming another unit file on the host (the CI runner's own
    units, e.g. "/usr/lib/systemd/system/xfs_scrub_all.service:26: ...") are not ours."""
    noise = ("agent-venv", "agent.env", "Command ", "is not executable")
    return [ln for ln in stderr.splitlines()
            if ln and not any(n in ln for n in noise)
            and not (ln.startswith("/") and not ln.startswith(str(UNIT)))]


def test_unit_errors_keep_ours_and_drop_other_host_units():
    foreign = ("/usr/lib/systemd/system/xfs_scrub_all.service:26: Support for option "
               "CPUAccounting= has been removed and it is ignored")
    ours = f"{UNIT}:12: Unknown key name 'Bogus' in section 'Service', ignoring."
    bare = "Unit deck-agent.service has a bad setting."
    assert _unit_errors("\n".join([foreign, ours, bare])) == [ours, bare]


@pytest.mark.skipif(shutil.which("systemd-analyze") is None, reason="needs systemd-analyze")
def test_systemd_accepts_the_unit():
    r = subprocess.run(["systemd-analyze", "verify", "--man=no", str(UNIT)],
                       capture_output=True, text=True)
    assert _unit_errors(r.stderr) == []
