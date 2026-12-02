# Upgrading a live install

`./install.sh --upgrade` brings an installed login node to the commit that is checked out.
A plain `./install.sh` rerun skips every step already done, so it never reinstalls
deck-agent, rebuilds the web image or runs migrations; `--upgrade` does.

## What it does

1. Refuses to run when `git status --porcelain` is not empty.
2. Runs every step not yet done (this picks up steps added since the last install), and the
   steps that always run. It never runs the cluster hardening; that belongs to the cutover.
3. Reinstalls deck-agent (`pip install --force-reinstall --no-deps`, then its dependencies)
   and restarts it, refreshes the database firewall and the backup timer.
4. Rebuilds the web image, runs `docker compose up -d` (which migrates the database first),
   waits up to 180 s for the web container to be healthy, and prunes the build cache.
5. Writes `/etc/slurm-deck-web/deployed` (commit and UTC time, no secrets).

It does not create an admin account.

## Prerequisites

- A clean checkout in `/opt/slurm-deck-web`, on the release commit.
- The answers file used for the install.
- Root SSH trust from the login node to the GPU host, set up temporarily, only when a step
  that touches the GPU host is not yet done and will run (`--check` lists it).

## Steps

```
git pull --ff-only
./install.sh --check --upgrade --answers answers.json   # lists the commands, runs none
./install.sh --upgrade --answers answers.json
```

## Verify

```
cat /etc/slurm-deck-web/deployed
curl -sk https://<public host>/api/health
systemctl is-active deck-agent
```

The `commit=` line must match `git rev-parse HEAD`.

## When the cluster can't reach npm

The web image build downloads npm packages. If the login node cannot reach
`registry.npmjs.org`, `--upgrade` stops before building and asks for a prebuilt image.
Build it on a machine with internet and Docker, from a clone of the repo:

```bash
# UID and GID of the web account, from the node's deploy/.env (SD_WEB_UID, SD_WEB_GID)
ssh LOGIN 'grep SD_WEB_ /path/to/slurm-deck/deploy/.env'
deploy/build-web-image.sh <release-commit> <uid> <gid> web.tar   # prints the sha256
scp web.tar LOGIN:/path/web.tar
```

The commit must be the one checked out on the login node. On the login node:

```bash
./install.sh --check --upgrade --image /path/web.tar --answers answers.json
./install.sh --upgrade --image /path/web.tar --answers answers.json
```

The upgrade keeps the running image as `slurm-deck-web:pre-<stamp>`, loads the tar, refuses
it if its `org.slurmdeck.commit` label differs from `git rev-parse HEAD`, then starts the
stack with `--no-build`.

To roll back the image:

```bash
docker tag slurm-deck-web:pre-<stamp> slurm-deck-web:local
cd deploy && docker compose up -d --no-build
```

## Rollback

Read the previous commit from the `deployed` file (or the git log), check it out and run
`./install.sh --upgrade --answers answers.json` again.

Migrations only go forward. If the failed upgrade ran a migration, first restore the newest
database dump as described in [restore.md](restore.md), then check out the old commit and
upgrade.
