# Build and deploy hardening: plan

Spec: `docs/specs/2026-12-02-build-and-deploy-hardening-design.md`. Milestone: **Build and deploy
hardening** (target 2026-12-09). Each step below is one SerenEdge task and one PR into `dev`.
Each one leaves CI green.

```
S1 backups ─────────────┐
S2 backup health ───────┤
S3 health ── S4 upgrade ── S5 disk caps ──┤
S6 pins ── S7 CI ───────┤
S8 websockets ──────────┤
S9 ops smoke tests (S1–S5) ─┴── S10 release + live upgrade (manual)
S11 free /shared (manual, Head, independent)
```

## S1. Make nightly backups run (F1) (SLURM-92)

- `deploy/systemd/sd-backup.service`: remove `User=slurmadmin` and the ambient capability.
  Add `ProtectSystem=strict`, `ProtectHome=read-only`, `PrivateTmp=yes`, `NoNewPrivileges=yes`,
  `ReadWritePaths=/var/backups/slurm-deck` (the installer appends the NFS copy folder through a
  drop-in), and `UMask=0077`.
- `deploy/installer/steps.py` `backups()`: drop the `User=` substitution. Make the folder root
  0700. When `BACKUP_COPY_TO_SHARED=1`, write the drop-in `sd-backup.service.d/nfs.conf` with
  `ReadWritePaths=<nfs_root>/.admin-backups`.
- `deploy/cluster/sd-backup.sh`: check nothing assumes a non-root user.
- First failing test: `tests/installer/test_backup.py::test_unit_runs_as_root_sandboxed`, which
  asserts no `User=` line, `ProtectSystem=strict` and the backups folder in `ReadWritePaths`.
- Update `docs/operations/restore.md` and KB `nightly-database-and-config-backups`.

## S2. Show backup health and alert on stale backups (F2) (SLURM-93)

- `src/deckagent/verbs/admin.py`: add `sd-backup.timer`, `sd-backup.service` and
  `sd-db-firewall` to `LOGIN_UNITS`. `service_status` also returns `last_backup_at` (ISO mtime of
  the newest `sd-*.dump` in the configured backup folder, `null` if there is none). The folder
  comes from `agent.env` `SD_BACKUP_DIR` (default `/var/backups/slurm-deck`), and the installer
  template writes it.
- `src/sdweb/worker/disk_task.py`: mail admins once a day when `last_backup_at` is null or more
  than 36 h old, using the existing outbox and escaped template path.
- `frontend/src/pages/admin/Services*`: show the new units and "Last backup: <time>" with a
  warning style over 36 h.
- First failing test: `tests/agent/test_admin_service_status.py::test_reports_last_backup_age`.

## S3. Add a health endpoint and Compose healthcheck (F6) (SLURM-94)

- `src/sdweb/app.py` (or `src/sdweb/health.py`): `GET /api/health`, no auth. It runs
  `SELECT 1` and deck-agent `ping` with 2 s timeouts, and returns `{"ok","db","agent"}`, with
  200 when ok and 503 when not.
- `deploy/compose.yaml`: add a `web` healthcheck
  (`python -c "import urllib.request,sys; sys.exit(urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=3).status!=200)"`,
  interval 10s, retries 6, start_period 20s). Caddy gets `depends_on: web: condition: service_healthy`.
- First failing test: `tests/web/test_health.py::test_health_reports_db_and_agent`. Extend
  `tests/installer/test_web_stack_files.py` for the healthcheck.

## S4. Add `install.sh --upgrade` and the upgrade runbook (F3, F10) (SLURM-95)

- `deploy/installer/__main__.py`: add an `--upgrade` flag. `deploy/installer/steps.py`: add
  `run_upgrade(ctx)`. It refuses a dirty checkout (`git status --porcelain`). It runs any step
  not yet done (except `harden`, which stays cutover-only), then `agent`, `db_firewall`,
  `backups`, and a `web_upgrade` (compose build, `up -d`, wait until `web` is healthy through
  `docker compose ps --format json`, with a 180 s timeout), then `docker builder prune -f`. It
  writes `/etc/slurm-deck-web/deployed` (`commit=`, `at=`). `--check --upgrade` lists the
  commands.
- `deploy/installer/state.py`: make `mark()` idempotent.
- `docs/operations/upgrade.md`: pull, `--check --upgrade`, `--upgrade`, verify, and roll back
  (checkout the previous commit from `deployed`, `--upgrade` again; migrations are
  forward-only, so restore the dump if a migration ran).
- First failing test: `tests/installer/test_upgrade.py::test_upgrade_reruns_code_steps_not_harden`.

## S5. Cap logs and build cache on the login node (F4) (SLURM-96)

- `deploy/compose.yaml`: shared `x-logging` anchor (`json-file`, `max-size: 10m`,
  `max-file: "3"`) on every service.
- `deploy/installer/steps.py`: new step `log_limits` in `ALWAYS` (safe to repeat). It writes
  `/etc/systemd/journald.conf.d/slurm-deck.conf` (`[Journal]\nSystemMaxUse=500M`) and restarts
  journald only when the file changed. `web_stack` ends with `docker builder prune -f`.
- First failing test: `tests/installer/test_web_stack_files.py::test_every_service_caps_logs`.

## S6. Pin build inputs (F5) (SLURM-97)

- `deploy/constraints-web.txt`: the `pip freeze` of a freshly built image (header comment on
  how to regenerate it with `docker run --rm --entrypoint pip slurm-deck-web:local freeze`,
  without the local package).
- `deploy/web.Dockerfile`: `pip install -c deploy/constraints-web.txt ".[web]"`. Pin
  `node:20.18-bookworm-slim` and `python:3.12-slim-bookworm` to the current patch tags.
  `deploy/compose.yaml`: `postgres:16.x` and `caddy:2.x` patch tags matching what's live.
- First failing test: `tests/installer/test_web_stack_files.py::test_build_inputs_are_pinned`.

## S7. Run root tests in the CI container and test Python 3.14 (F7, F8). CI change (SLURM-98)

- `scripts/ci.sh`: in container mode, run only the `root` step as root (`SDCI_ROOT_OK=1`)
  while everything else stays the `ci` user. Install with `-c deploy/constraints-web.txt`.
- `.github/workflows/ci.yml`: matrix `["3.11", "3.12", "3.14"]`, install with the constraints.
- Verify that `serenedge ci` shows `root` running tests (not `SKIPPED`), and update KB
  `running-ci-locally`.

## S8. Move the session proxy off the deprecated websockets handler (F9) (SLURM-99)

- `src/sdweb/proxy/*`: use the single-argument handler signature. No behaviour change.
- First failing test: run `tests/web/test_proxy.py` with `-W error::DeprecationWarning` (scoped
  through a `filterwarnings` mark on that module).

## S9. Ops smoke tests for backup, health and upgrade (tests S1–S5) (SLURM-100)

- `tests/e2e/test_ops_smoke.py` (opt-in `SD_E2E=1`, run on the login node): `/api/health` is
  200 with all fields true; `systemctl show sd-backup.service -p Result` is `success` and the
  newest dump is under 36 h old; `pg_restore --list` reads it; `/etc/slurm-deck-web/deployed`
  matches the checkout HEAD; `docker inspect` shows the log options; the journald drop-in exists.
- `tests/installer/test_upgrade.py`: a `--check --upgrade` integration-level test over the dry
  runner.

## S10. Release and upgrade the live install (manual, devops) (SLURM-101)

1. Immediate cleanup on the login node: `journalctl --vacuum-size=500M` and
   `docker builder prune -f`. Record `df -h /` before and after.
2. Release: open the `dev` → `main` release PR, GitHub CI green, merge. On the login node:
   `git -C /opt/slurm-deck-web pull --ff-only`, add the temporary root SSH trust to the GPU host,
   `./install.sh --check --upgrade --answers <answers.json>`, then `--upgrade`, then remove the
   trust.
3. Prove a backup: `sudo systemctl start sd-backup.service`, check the result is `success`, run
   `pg_restore --list` on the newest dump, and run `SD_E2E=1 pytest tests/e2e/test_ops_smoke.py`.

## S11. Free space on /shared (manual, Head) (SLURM-102)

The Head agrees with users and admins on what to remove from `/shared` (100% full, 16 GB free)
and gets it under 90%.

## Task analysis

| Step | Manual work | Security flags | Lane | Hours | Tested by | KB seeds |
|---|---|---|---|---|---|---|
| S1 | none | infra, personal_data | human (flags) | 3 | own unit tests; proven live in S10 | update `nightly-database-and-config-backups` (decision on running as sandboxed root) |
| S2 | none | none (read-only status, admin-only mail) | auto | 4 | own unit tests | none |
| S3 | none | auth (unauthenticated route) | human | 3 | own unit tests | interface: Health endpoint |
| S4 | none | infra | human | 5 | S9 | environment: Upgrading a live install |
| S5 | none | infra | human | 3 | own file tests; S9 smoke checks it live | none (installer KB updated in task) |
| S6 | none | dependencies | human | 3 | none: verified by the image build and CI in S7 | decision: Pinned build inputs |
| S7 | none | none, but a CI change | human (CI) | 3 | none: the CI run itself is the proof | none (updates `running-ci-locally`) |
| S8 | none | none | auto | 2 | none: its own test module runs with warnings as errors | none |
| S9 | none | none | auto | 3 | n/a (test task) | none |
| S10 | cleanup 0.5 h, release + upgrade 2 h, prove backup 0.5 h (devops) | infra | human (manual) | 3 | S9 run on live | setup: Live upgrade 2026-12 |
| S11 | Head 2 h | personal_data (users' files) | human (manual) | 2 | n/a | none |

Notes:
- Manual steps: S10 is `devops` (the Head delegates it to the agent over SSH, per
  `manual-tasks-via-ssh`). S11 is `head`. No secret is produced. S10 uses the existing answers
  file.
- Conflict risk: S3, S4 and S5 all edit `compose.yaml` and `steps.py`, so they run in order. S1,
  S2, S6 and S8 run in parallel with them. S7 waits for S6's constraints file.

- SerenEdge allows one task per test task, so S9 (SLURM-100) formally verifies S4 (SLURM-95), the upgrade that ties S1 to S5 together. Its live smoke checks also cover S1, S2, S3 and S5.
