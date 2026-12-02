# Slurm memory limits: no swap for jobs

Jobs are held to the RAM they ask for (`--mem`). A job that goes over is killed with
`OUT_OF_MEMORY`, and the web app shows its "ran out of memory" explanation.

## The setting

`/etc/slurm/cgroup.conf`, on the GPU host (where slurmd runs) and on the login node (kept
identical):

```
ConstrainRAMSpace=yes
ConstrainSwapSpace=yes
AllowedSwapSpace=0
```

Before 2026-12-02 this cluster had `ConstrainSwapSpace=no`. A job over its `--mem` spilled
into the 8 GB swap file instead of being killed. It thrashed in state D and stayed RUNNING
until someone cancelled it (acceptance scenario 4, jobs 665, 668 and 670).

## Applying or changing it

1. Back up both copies, e.g. `cp -a /etc/slurm/cgroup.conf /etc/slurm/cgroup.conf.bak.$(date +%Y%m%d%H%M%S)`.
2. Edit both nodes the same way.
3. When no jobs are running (`squeue -h | wc -l` is 0), restart slurmd on the GPU host, then run
   `scontrol reconfigure` on the login node.
4. Check it: submit
   `sbatch --mem=1G -t 5 --wrap "python3 -c 'b=bytearray(3*1024**3)'"`.
   `sacct -j <id>` must show `OUT_OF_MEMORY`. On 2026-12-02, job 873 ended this way after 1 s.

## Rolling back

On both nodes, copy the backup back over `/etc/slurm/cgroup.conf`, restart slurmd on the GPU host
(with no jobs running) and run `scontrol reconfigure` on the login node. The backups from the
2026-12-02 change are `cgroup.conf.bak.20261202164822`.

## What else is enforced per pod

CPUs are pinned per job (`ConstrainCores=yes`), and only jobs that ask for a pod can open the GPU
(`ConstrainDevices=yes`). GPU memory and GPU compute are not partitioned. A shard is a
scheduling counter, so a job with one pod can use the whole GPU.
