# Build and deploy hardening: design

Date: 2026-12-02. Status: draft for the Head's approval.

## Why

An audit on 2026-12-02 tested the build system in the repo and the live install on the login
node. The code is in good shape: on `dev` (`dcd27d5`) local CI passes (lint, mypy, 743 unit,
173 Postgres integration and 248 frontend tests, plus both builds), the web image builds in about
90 s, and the agent, core and installer tests also pass on Python 3.14. The problems are in how the
platform is built, upgraded and run.

## Findings

| # | Severity | Finding | Evidence |
|---|---|---|---|
| F1 | **Critical** | Nightly backups have never succeeded. `sd-backup.service` runs as `slurmadmin`, which is not in the `docker` group, so `docker compose exec db pg_dump` gets "permission denied" on the Docker socket. `/var/backups/slurm-deck/` is empty and `$NFS_ROOT/.admin-backups` doesn't exist. | `journalctl -u sd-backup` fails every night from Nov 27 to Dec 01; `id slurmadmin` shows no docker group |
| F2 | High | Nothing reports a failed backup. The admin Services page (`admin.service_status`) lists slurmctld, slurmdbd, mariadb, munge, deck-agent and docker, but not `sd-backup` or `sd-db-firewall`, and no alert covers backup age. | `src/deckagent/verbs/admin.py` `LOGIN_UNITS` |
| F3 | High | There's no upgrade path. The installer runs `agent` and `web_stack` only once, so after `git pull` a rerun doesn't reinstall deck-agent's code, rebuild the image or rerun migrations, and there's no upgrade runbook. The live install runs `main` `0b95863` (image built 2026-10-29), while `dev` is 15 commits ahead (SLURM-87, 89, 90, 91 not deployed), and the new `jupyter_env` step has never run live. | `deploy/installer/steps.py` `STEPS`/`ALWAYS`; install state |
| F4 | High | Disk pressure on the login node: `/` is 95% full (1.9 GB free). The journal takes 1.3 GB with no cap, Docker build cache holds 2.6 GB (2.3 GB of it reclaimable), and container logs (`json-file`) have no size limit. `/shared` is 100% full (16 GB free of 1.8 TB). | `df`, `journalctl --disk-usage`, `docker system df` |
| F5 | Medium | Builds aren't reproducible. Python dependencies in `pyproject.toml` are unpinned: a rebuild today gets newer fastapi, httpx, psycopg, pydantic, SQLAlchemy and uvicorn than the live image has. Base images use floating tags (`node:20`, `python:3.12-slim`, `postgres:16`, `caddy:2`). The frontend has no lockfile (because of the PR size limit). | image `pip freeze` vs live |
| F6 | Medium | The web app has no health endpoint. Compose has no healthcheck for `web`, Caddy starts as soon as `web` exists, and an install or upgrade can't confirm the app came up. | `/api/health` returns 404; `deploy/compose.yaml` |
| F7 | Medium | The tested and deployed Python versions don't match. deck-agent runs on the login node's Python **3.14** (Ubuntu 26.04), the image uses 3.12, local CI tests 3.11 and GitHub tests 3.11/3.12. 3.14 passes the tests today, but CI doesn't keep checking it. | `agent-venv/lib/python3.14` |
| F8 | Medium | `root`-marked tests (real `useradd`, run-as-user) never run locally: the CI container's `ci` user has no sudo, so the step prints `SKIPPED`. They run only on GitHub, which only runs on PRs into `main`, so they're checked only at release. | CI log `root: SKIPPED` |
| F9 | Low | 107 `DeprecationWarning: remove second argument of ws_handler` warnings from the websockets library in the session proxy (`tests/web/test_proxy.py`) will break on its next major version. | integration log |
| F10 | Low | The install state appends `accounts_login` and `secrets` to `done` on every run (the live file lists each three times). | live `install-state.json` |

Already on the board and out of scope here: SLURM-88 (swap constraint) and SLURM-53 (cutover).
Worker log noise (occasional `squeue` 15 s timeouts) is noted but not planned.

## Design

**Backups (F1, F2).** `sd-backup.service` runs as root, without `User=`. Docker socket access
is root-equivalent anyway, so adding `slurmadmin` to the `docker` group would only hide that.
It also conflicts with the cutover hardening, which removes the docker group. The unit is
sandboxed instead: `ProtectSystem=strict`, `ReadWritePaths=/var/backups/slurm-deck` plus the NFS
copy folder, `PrivateTmp`, `NoNewPrivileges`, and a `CapabilityBoundingSet` limited to what the
dump and tar need. The files stay root 0600 in a 0700 folder. A unit test asserts the unit has
no `User=` and has the sandbox. `admin.service_status` adds `sd-backup.timer`,
`sd-backup.service` (last result) and `sd-db-firewall`, plus `last_backup_at` (mtime of the
newest `sd-*.dump`). The worker's existing disk-alert task also mails admins when the newest
dump is older than 36 hours (one alert per day, same outbox and escaped templates).

**Health (F6).** Add `GET /api/health`, unauthenticated, which returns only
`{"ok": bool, "db": bool, "agent": bool}`: a `SELECT 1` and a deck-agent `ping` with a short
timeout, and no versions or hostnames. Compose gets a `web` healthcheck using `python -c`
(the image has no curl), and Caddy waits for `service_healthy`.

**Upgrade (F3).** Add `./install.sh --upgrade`. It refuses to run on a dirty checkout and
records the commit. It reruns the code steps (`agent`: pip reinstall and restart; `db_firewall`;
`backups`; `web_stack` without `create-admin`: `compose build`, `up -d`, which migrates), waits
for `/api/health` through the container healthcheck, then runs `docker builder prune -f`. It
writes `/etc/slurm-deck-web/deployed` (commit, time). It never runs `harden`, `site_values` or
the GPU-host bootstrap unless the step isn't marked done yet (so the new `jupyter_env` step runs
once). `docs/operations/upgrade.md` is the runbook, with rollback to the previous commit.
`install-state.json` `mark()` becomes idempotent (F10).

**Disk (F4).** Compose gives every service `logging: {driver: json-file, options: {max-size:
10m, max-file: "3"}}`. The installer drops `/etc/systemd/journald.conf.d/slurm-deck.conf`
(`SystemMaxUse=500M`) and restarts journald. The Docker daemon config isn't touched (that would
restart every container). The immediate cleanup (journal vacuum, builder prune) and freeing
`/shared` are manual.

**Reproducible builds (F5).** `deploy/constraints-web.txt` holds exact versions of the web
image's full dependency tree. It is generated by
`docker run … pip freeze` from a built image (no new tool), applied with `pip install -c` in
`web.Dockerfile`, and used by the CI install, so CI tests what ships. Base images are pinned to
specific minor or patch tags. The frontend stays lockfile-free (an existing decision) unless
the Head agrees to an `allowLarge` lockfile PR.

**CI (F7, F8).** In the CI container, the root step runs as root (the container is thrown away),
so root tests run on every `serenedge ci`. The GitHub matrix becomes 3.11, 3.12 and 3.14. This
is a CI change and needs human review.

**Deprecation (F9).** Move the proxy to the current websockets handler signature, with no
behaviour change.

## Security and manual work

- **infra**: the backup unit runs as root (sandboxed); journald and Compose logging limits;
  the upgrade command runs as root through `install.sh`. A reviewer checks the sandbox
  directives and that no new socket or group membership is added.
- **personal_data**: the dumps hold the user database. They stay root 0600 in a 0700 folder,
  and the copy on `/shared` is 0700 root.
- **dependencies**: pinning only. No new packages; the constraints file lists today's
  transitive set.
- **auth**: `/api/health` is unauthenticated by design and returns only booleans. A reviewer
  checks it leaks nothing and can't be used to probe deck-agent beyond `ping`.
- **CI change**: `scripts/ci.sh` and `.github/workflows/ci.yml` go in one task marked
  `ciChange`.
- **Manual work** (owner `devops`, done over SSH by the agent the Head delegates to):
  1. Immediate login-node cleanup: `journalctl --vacuum-size=500M` and
     `docker builder prune -f`, with before and after `df`.
  2. Release `dev` into `main` (release PR), then `./install.sh --upgrade` on the login node.
     The jupyter_env step needs the temporary root SSH trust to the GPU host, removed afterwards.
  3. Prove a backup: run `systemctl start sd-backup.service`, check a dump exists, run
     `pg_restore --list` on it.
  4. Freeing `/shared` (100%) is the **Head's** call: ask users and admins to clear old data.
