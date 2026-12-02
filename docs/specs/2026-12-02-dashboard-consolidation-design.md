# Dashboard consolidation and badge restyle: design

Date: 2026-12-02. Status: draft for the Head's approval.

## Why

Feedback from the Head after the live upgrade:

1. The dashboard doesn't sit in balance.
2. GPU utilisation, GPU memory, CPU load and RAM show twice: in the stat tiles at the top (`ClusterTiles`, from the live WebSocket feed) and in the Hardware card (`HardwareCard`, from `usage.status()` polled every 5 s). Two sources mean the two copies disagree and refresh at different times.
3. The top of the dashboard should show **who is working, with their name and pod allocation**.
4. **New job**, **Jobs** and **Notify** sit in the left bar, although they belong on the dashboard.
5. Usage carries **Hardware stats** and **Cluster status** tabs, which aren't needed there.
6. The top bar's "N of M pods free" chip (seen on the admin Jobs page) uses the soft tinted background, dot and coloured text that every status badge in the app uses. It reads as generic.

Checked on the live cluster: the stats file `/shared/.gpu_stats.json` is rewritten every 2 s (currently by the old TUI's `slurm-deck-stats.service`), so the data is fresh. Making the numbers real-time is a frontend and live-feed fix, not a data fix.

## Design

### Dashboard layout

From top to bottom:

1. **Cluster now** (full width). A pod map: one slot per pod (`pods_total` from the live feed). Each running job fills as many slots as it has pods, labelled with the user's initials, name and pod count. Free slots are visibly empty. The header line reads "N of M pods free · K queued", and queued jobs are listed below as "user (N pods, waiting Xm)". The **Notify me** control lives in this strip ("Email me when [N] pods are free", same API as the old page). The strip updates from the live feed with no extra polling. The maintenance notice stays above it.
2. A **two-column row** (stacked on narrow screens):
   - **Jobs** (wider column) takes over everything the Jobs page did. A segmented control switches between **Mine** and **Everyone**, with the filters All / Running / Pending / Finished and the outcome filter for finished jobs. My jobs keep their actions: logs, rerun, extend, cancel, and the "ends in N minutes" banners. The **New job** button sits in this card's header (primary), so removing it from the left bar loses nothing.
   - The side column holds the **Hardware** panel, then a compact **Health** list (scheduler, GPU node state, live stats fresh/stale), then quick links (Upload files, Notebooks and services).
3. Nothing else. No duplicate tiles.

### Hardware, shown once and live

- There is one Hardware panel: meters for GPU %, GPU memory, CPU % and RAM, plus GPU temperature and power, all from the **live feed** (`cluster.node`). `HardwareCard`'s 5 s poll and the four hardware `StatTile`s are removed.
- The live feed pushes node stats every **2 s**, because reading the stats file is cheap. The queue and pods keep their current interval: Slurm calls stay at 5 s.
- The panel shows "updated Ns ago". It says "not reporting" (not stale numbers) when `live_stats` is false, or when the stats are older than 15 s.

### Navigation and routes

- The left bar becomes: Dashboard, Files, Environments, Models, Services, Usage (and Admin for admins). **New job**, **Jobs** and **Notify** are removed.
- `/new` stays: it's the New job flow, reached from the dashboard and from rerun links.
- `/jobs` redirects to `/#jobs`. **`/jobs/:id` (job detail and logs) stays.**
- `/notify` redirects to `/#notify`.
- `/usage/hardware` and `/usage/cluster` redirect to `/#hardware` and `/#cluster-now`. Old emails and bookmarks keep working.
- Usage loses its Hardware stats and Cluster status tabs (and `UsageTabs` if only one tab is left). It keeps my usage.

### Badge style (app-wide)

- `StatusBadge` and the top-bar pods chip move to one quieter style. The surface is neutral (`surface`), with a 1 px `border` hairline and text in the normal `text` colour. State is carried by a small solid coloured **square marker** (or the state icon in the state colour) and by the label. There is no tinted fill and no coloured text.
- The pods chip becomes a neutral chip with a small pod glyph: "3 / 8 pods free". It turns to warning only when there are no free pods, or during maintenance.
- Colour is never the only signal: the label or icon always carries the state (existing rule).
- This applies everywhere `StatusBadge` is used: jobs, services, admin pages and the env builds list.

## Out of scope

- No API changes beyond the live-feed stats interval.
- New job flow internals, Files, Environments, Models and Services pages.

## Security and manual work

- **auth / permissions:** none change. The "Everyone" jobs list already comes from the shared live feed, which shows user names and job names. That's the same data the Jobs page and the "Who's running" list show today, so no new personal data is exposed. The Cluster now strip shows usernames, which signed-in users can already see.
- **personal_data:** usernames on the dashboard, as today. No emails, and no other users' file paths.
- **infra / migrations / dependencies / secrets:** none. No new frontend dependencies (the agreed stack only).
- **Manual work:** release and live upgrade at the end, owned by devops. The cluster can't reach npm, so the web image is built off-cluster with `deploy/build-web-image.sh` and applied with `./install.sh --upgrade --image` (SLURM-105). It needs no GPU-host trust, because no GPU step is pending.
