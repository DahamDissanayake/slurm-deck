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

## Rollback

Read the previous commit from the `deployed` file (or the git log), check it out and run
`./install.sh --upgrade --answers answers.json` again.

Migrations only go forward. If the failed upgrade ran a migration, first restore the newest
database dump as described in [restore.md](restore.md), then check out the old commit and
upgrade.
