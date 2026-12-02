"""--upgrade: reruns the code steps of an installed login node, never harden."""

import json
import re
import shlex
import shutil
import subprocess

import pytest

from deploy.installer import steps
from deploy.installer.state import State
from tests.installer import test_steps
from tests.installer.test_steps import ANSWERS, REPLIES, REPO

HEALTHY = "healthy"


@pytest.fixture
def ctx(tmp_path):
    return test_steps.ctx.__wrapped__(tmp_path)


def _all_done(ctx):
    steps.site_values(ctx)   # fills the defaults the templates need
    for name, _ in steps.STEPS:
        ctx.state.mark(name)


def _fast(ctx):
    ctx.health_timeout, ctx.health_interval, ctx.sleep = 5.0, 0.0, lambda s: None


def _cmds(ctx):
    return ctx.login.cmds


def test_upgrade_reruns_code_steps_not_harden(ctx, monkeypatch):
    _all_done(ctx)
    _fast(ctx)
    monkeypatch.setitem(REPLIES, r"rev-parse HEAD", "abc123\n")
    monkeypatch.setitem(REPLIES, r"docker inspect", HEALTHY + "\n")
    steps.run_upgrade(ctx)
    cmds = " ".join(_cmds(ctx))
    assert "systemctl restart deck-agent" in cmds
    assert "systemctl restart sd-db-firewall" in cmds
    assert "systemctl enable --now sd-backup.timer" in cmds
    assert "docker compose build" in cmds and "docker compose up -d" in cmds
    assert "docker builder prune -f" in cmds
    assert "create-admin" not in cmds
    assert "harden" not in cmds and "--apply" not in cmds
    assert ctx.state.data["done"].count("agent") == 1


def test_dirty_tree_is_refused(ctx, monkeypatch):
    monkeypatch.setitem(REPLIES, r"status --porcelain", " M foo\n")
    _fast(ctx)
    with pytest.raises(steps.InstallError, match="uncommitted"):
        steps.run_upgrade(ctx)
    assert not any("restart deck-agent" in c for c in _cmds(ctx))


def test_undone_step_runs_but_harden_is_skipped(ctx, monkeypatch):
    _all_done(ctx)
    _fast(ctx)
    ctx.state.data["done"].remove("jupyter_env")
    ctx.state.data["done"].remove("harden")
    monkeypatch.setitem(REPLIES, r"status --porcelain", "")
    monkeypatch.setitem(REPLIES, r"docker inspect", "healthy\n")
    ran = []
    real = dict(steps.STEPS)
    steps.STEPS[:] = [(n, (lambda c, n=n: ran.append(n) or real[n](c)) if n in
                       ("jupyter_env", "harden") else f) for n, f in steps.STEPS]
    try:
        steps.run_upgrade(ctx)
    finally:
        steps.STEPS[:] = list(real.items())
    assert "jupyter_env" in ran and "harden" not in ran
    assert ctx.state.done("jupyter_env") and not ctx.state.done("harden")


def test_web_upgrade_waits_for_health(ctx):
    _fast(ctx)
    seen = iter(["starting\n", "starting\n", "healthy\n"])
    base = ctx.login.run

    def run(cmd, input_text=None, check=True):
        if "docker inspect" in cmd:
            return subprocess.CompletedProcess(cmd, 0, next(seen), "")
        return base(cmd, input_text, check)

    ctx.login.run = run
    steps.web_upgrade(ctx)
    assert list(seen) == []


def test_web_upgrade_fails_when_never_healthy(ctx, monkeypatch):
    _fast(ctx)
    ctx.health_timeout = 0.0
    monkeypatch.setitem(REPLIES, r"docker inspect", "starting\n")
    with pytest.raises(steps.InstallError, match="not healthy"):
        steps.web_upgrade(ctx)
    assert not any("builder prune" in c for c in _cmds(ctx))


def test_deployed_file_is_written(ctx, monkeypatch):
    _fast(ctx)
    monkeypatch.setitem(REPLIES, r"rev-parse HEAD", "abc123\n")
    monkeypatch.setitem(REPLIES, r"docker inspect", HEALTHY + "\n")
    steps.run_upgrade(ctx)
    i = next(n for n, c in enumerate(_cmds(ctx)) if "/etc/slurm-deck-web/deployed.new" in c)
    body = ctx.login.inputs[i]
    assert body.startswith("commit=abc123\nat=") and "password" not in body.lower()


def test_check_upgrade_plans_and_runs_nothing(tmp_path):
    state = tmp_path / "s.json"
    State(state).save()
    ans = tmp_path / "a.json"
    ans.write_text(json.dumps({}))
    ctx = steps.Ctx(login=steps.Local(), gpu_target=lambda a: None, state=State(state),
                    repo=tmp_path, check=True)
    ctx.login = steps.Dry(steps.Local(), ctx.planned)
    ctx.log = lambda m: None
    ctx.state.data["answers"] = dict(ANSWERS, timezone="UTC")
    steps.site_values(ctx)
    for n, _ in steps.STEPS:
        ctx.state.data["done"].append(n)
    (tmp_path / "deploy/systemd").mkdir(parents=True)
    (tmp_path / "deploy/cluster").mkdir(parents=True)
    for f in ("deck-agent.service", "sd-db-firewall.service", "sd-backup.service",
              "sd-backup.timer"):
        (tmp_path / "deploy/systemd" / f).write_text("")
    (tmp_path / "deploy/cluster/sd-db-port.nft").write_text("")
    steps.run_upgrade(ctx)
    assert any("status --porcelain" in p for p in ctx.planned)
    # root runs git on the admin's checkout, so it must be marked safe
    assert any("-c safe.directory=" in p and "status --porcelain" in p for p in ctx.planned)
    assert any("docker compose build" in p for p in ctx.planned)


def test_mark_is_idempotent(tmp_path):
    s = State(tmp_path / "s.json")
    s.mark("agent")
    s.mark("agent")
    assert s.data["done"] == ["agent"]
    assert json.loads((tmp_path / "s.json").read_text())["done"] == ["agent"]


def test_agent_force_reinstalls_the_code(ctx):
    steps.agent(ctx)
    cmds = _cmds(ctx)
    repo = str(ctx.repo)
    venv = "/opt/slurm-deck-web/agent-venv"
    assert any(f"{venv}/bin/pip install -q --force-reinstall --no-deps {repo}" in c for c in cmds)
    assert any(f"{venv}/bin/pip install -q {shlex.quote(repo + '[agent]')}" in c for c in cmds)


def test_cli_check_upgrade_plans_the_commands_in_order(tmp_path, capsys):
    from deploy.installer.__main__ import main

    state = State(tmp_path / "s.json")
    state.data["answers"] = {**dict(ANSWERS, timezone="UTC"),
                             **{k: d or "x" for k, _, d in steps.SITE_FIELDS}, **ANSWERS}
    state.data["done"] = [n for n, _ in steps.STEPS]
    state.save()
    assert main(["--check", "--upgrade", "--state", str(tmp_path / "s.json")]) == 0
    out = capsys.readouterr().out
    planned = out.split("Planned commands (nothing was run):", 1)[1].strip().splitlines()

    def first(needle: str) -> int:
        return next(i for i, c in enumerate(planned) if needle in c)

    order = [first("status --porcelain"), first("--force-reinstall"),
             first("restart sd-db-firewall"), first("enable --now sd-backup.timer"),
             first("docker compose build && "),
             first("docker inspect"), first("builder prune"),
             first("/etc/slurm-deck-web/deployed.new")]
    assert order == sorted(order) and len(set(order)) == len(order)
    assert order[0] == 0
    assert "harden" not in "\n".join(planned) and "--apply" not in "\n".join(planned)


# --- prebuilt image (the cluster cannot reach npm) ---

def _image_ctx(ctx, monkeypatch, label="abc123"):
    _fast(ctx)
    ctx.image = "/srv/web image.tar"
    monkeypatch.setitem(REPLIES, r"rev-parse HEAD", "abc123\n")
    monkeypatch.setitem(REPLIES, r"docker image inspect", label + "\n")
    monkeypatch.setitem(REPLIES, r"docker inspect", HEALTHY + "\n")


def test_upgrade_with_image_loads_and_skips_build(ctx, monkeypatch):
    _image_ctx(ctx, monkeypatch)
    steps.web_upgrade(ctx)
    cmds = _cmds(ctx)
    joined = " ".join(cmds)
    assert any(re.search(r"docker tag slurm-deck-web:local slurm-deck-web:pre-\d{12}", c)
               for c in cmds)
    assert f"docker load -i {shlex.quote('/srv/web image.tar')}" in joined
    assert "docker image inspect slurm-deck-web:local" in joined
    assert "org.slurmdeck.commit" in joined
    assert "up -d --no-build" in joined
    assert "docker compose build" not in joined
    assert "registry.npmjs.org" not in joined
    assert any("builder prune" in c for c in cmds)


def test_image_label_mismatch_is_refused(ctx, monkeypatch):
    _image_ctx(ctx, monkeypatch, label="deadbeef")
    with pytest.raises(steps.InstallError, match="deadbeef"):
        steps.web_upgrade(ctx)
    assert not any("up -d" in c for c in _cmds(ctx))


def test_image_check_mode_plans_without_failing(ctx, monkeypatch):
    ctx.image = "/srv/web.tar"
    ctx.check = True
    ctx.login = steps.Dry(ctx.login, ctx.planned)
    steps.web_upgrade(ctx)
    planned = " ".join(ctx.planned)
    assert "docker load -i /srv/web.tar" in planned and "up -d --no-build" in planned


def test_no_image_and_npm_unreachable_is_refused(ctx, monkeypatch):
    _fast(ctx)
    ctx.login.codes[r"registry\.npmjs\.org"] = 7
    with pytest.raises(steps.InstallError, match="--image"):
        steps.web_upgrade(ctx)
    assert not any("docker compose build" in c for c in _cmds(ctx))


def test_no_image_and_npm_reachable_builds(ctx, monkeypatch):
    _fast(ctx)
    monkeypatch.setitem(REPLIES, r"docker inspect", HEALTHY + "\n")
    steps.web_upgrade(ctx)
    cmds = _cmds(ctx)
    assert any("curl -s -o /dev/null -m 10 https://registry.npmjs.org/" in c for c in cmds)
    assert any("docker compose build" in c for c in cmds)


def test_build_web_image_script_is_executable_and_valid():
    rel = "deploy/build-web-image.sh"
    text = (REPO / rel).read_text()
    assert text.startswith("#!/usr/bin/env bash") and "set -euo pipefail" in text
    assert "\r" not in text
    subprocess.run(["bash", "-n", str(REPO / rel)], check=True)
    mode = subprocess.run(["git", "ls-files", "-s", rel], cwd=REPO, capture_output=True,
                          text=True).stdout.split() if shutil.which("git") else []
    if mode:   # absent when git or its metadata is not there (a container copy)
        assert mode[0] == "100755"
