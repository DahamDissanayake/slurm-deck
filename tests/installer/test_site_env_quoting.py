"""site.env is sourced by bash scripts, so the installer shell-quotes its values.
web.env, secrets.env and the other env files keep plain values."""

import importlib.machinery
import importlib.util
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO))

from deploy.installer import steps  # noqa: E402

VALUES = {
    "public_hostname": "deck.example.org", "login_addr": "10.0.0.1", "lan_addr": "192.168.1.5",
    "gpu_host": "10.0.0.2", "gpu_admin_user": "root", "nfs_root": "/shared",
    "compose_dir": "/opt/slurm-deck", "partition": "gpu", "compute_node": "gpu1",
    "cluster_name": "IIT GPU Deck", "timezone": "Asia/Colombo",
    "admin_email": "a@example.org", "admin_name": "Ada Admin",
}


def _bash_value(path, var):
    return subprocess.run(
        ["bash", "-euo", "pipefail", "-c", f'. "$1"; printf %s "${var}"', "_", str(path)],
        capture_output=True, text=True, timeout=10)


def test_site_env_sources_in_bash_with_spaced_cluster_name(tmp_path):
    marker = tmp_path / "x"
    f = tmp_path / "site.env"
    f.write_text(steps.render("site.env.tmpl", VALUES))
    r = _bash_value(f, "CLUSTER_NAME")
    assert r.returncode == 0, r.stderr
    assert r.stdout == "IIT GPU Deck"

    evil = f"a; $(touch {marker}) 'q'"
    f.write_text(steps.render("site.env.tmpl", {**VALUES, "cluster_name": evil}))
    r = _bash_value(f, "CLUSTER_NAME")
    assert r.returncode == 0, r.stderr
    assert r.stdout == evil
    assert not marker.exists()


def test_mailer_parses_quoted_site_env(tmp_path, monkeypatch):
    f = tmp_path / "site.env"
    f.write_text(steps.render("site.env.tmpl", VALUES))
    monkeypatch.delenv("CLUSTER_NAME", raising=False)
    monkeypatch.setenv("SD_SITE_ENV", str(f))
    monkeypatch.setenv("SD_SECRETS_ENV", str(tmp_path / "none"))
    loader = importlib.machinery.SourceFileLoader(
        "sd_mailer_q", str(REPO / "deploy/cluster/slurm-deck-mailer"))
    spec = importlib.util.spec_from_loader("sd_mailer_q", loader)
    assert spec is not None
    m = importlib.util.module_from_spec(spec)
    loader.exec_module(m)
    assert m._cfg("CLUSTER_NAME") == "IIT GPU Deck"
    assert m._cfg("PARTITION") == "gpu"


def test_other_env_files_are_not_quoted():
    v = {**VALUES, "cluster_name": "IIT GPU Deck"}
    for name in ("web.env.tmpl", "agent.env.tmpl", "compose.env.tmpl"):
        try:
            out = steps.render(name, {**v, "grant_key": "k", "public_key": "p",
                                      "web_uid": "1", "web_gid": "1", "worker_uid": "2",
                                      "worker_gid": "2", "agent_gid": "3"})
        except steps.InstallError:
            continue
        assert "'" not in out
