# Dashboard consolidation and badge restyle: plan

Spec: `docs/specs/2026-12-02-dashboard-consolidation-design.md`. Milestone: **Dashboard consolidation** (target 2026-12-06). Each step is one SerenEdge task and one PR into `dev`, and each leaves CI green.

```
D1 badge style ─────────────────────────────┐
D2 live hardware panel ──┐                  │
D3 cluster-now strip ────┼── D4 jobs into dashboard + nav ── D6 dashboard test ── D7 release + live upgrade (manual)
D5 usage cleanup ────────┘                  │
```

## D1. One quiet badge style for status badges and the pods chip (SLURM-106)

- `frontend/src/components/ui/StatusBadge.tsx`: replace the tinted `TONES` with a neutral surface, a 1 px border and `text-text`, plus a small solid square marker or icon in the state colour. Keep the labels and the `STATES` map.
- `frontend/src/app/TopBar.tsx` `ClusterChip`: neutral chip with a pod glyph, "N / M pods free". It shows the warning tone only when no pods are free or during maintenance. Drop `DotIcon` and the soft fill.
- Update the KB `ui-kit` entry and any snapshot or class assertions.
- First failing test: `frontend/src/components/ui/StatusBadge.test.tsx` checks that no `*-soft` background class remains and that the label and marker are rendered. Add a `ClusterChip` test in `AppShell.test.tsx`.

## D2. One live Hardware panel, updated every 2 s (SLURM-107)

- Backend: `src/sdweb/live/routes.py` (and `poller.py`) push `cluster.node` stats every 2 s. Queue and pods stay at 5 s. Add `node.age_s`, or a timestamp, so the UI can show freshness.
- Frontend: `components/ClusterCards.tsx`: a new `HardwarePanel` that reads `useLive().cluster.node`. It has meters (GPU %, GPU mem, CPU %, RAM), temperature and power, and "updated Ns ago". It shows "not reporting" when `live_stats` is false or the stats are older than 15 s. Remove the hardware `StatTile`s from `ClusterTiles` and remove `HardwareCard`'s `usePolled`. `Home.tsx` uses the panel.
- First failing tests: `tests/web/test_live.py::test_node_stats_pushed_every_2s` and `frontend/src/components/hardware.test.tsx::shows not reporting when stale`.

## D3. Cluster now: pod map with names, queue and Notify (SLURM-108)

- `components/ClusterNow.tsx`: pods row from `cluster.pods_total`. Running jobs from `cluster.queue` fill their pod slots, with initials, name and pod count. Free slots are empty. The header shows "N of M pods free · K queued" and lists queued users with their wait. It also holds the Notify control (moved from `pages/Notify.tsx`, same `newjob.notify`/`setNotify` API). `id="cluster-now"` and `id="notify"` serve as anchors.
- `Home.tsx` renders it at the top, under the maintenance notice. `ClusterCard`'s "Who's running" and pod blocks become this strip.
- First failing test: `frontend/src/components/clusterNow.test.tsx`: two running jobs of 2 and 1 pods on 8 pods render 3 labelled slots and 5 free, a queued job is listed, and the notify subscribe call is made.

## D4. Jobs on the dashboard; slimmer navigation (SLURM-109)

- Move the Jobs page's list into `components/JobsPanel.tsx`: Mine/Everyone, All/Running/Pending/Finished, the outcome filter, and the row actions (logs, rerun, extend, cancel). On Mine it keeps the job cards and the "ends in N minutes" banners. `Home.tsx` layout: Cluster now (full width), then the Jobs panel (2/3) with **New job** in its header, then the side column with Hardware, Health and quick links.
- `app/Sidebar.tsx` NAV: remove `/new`, `/jobs` and `/notify`.
- `app/routes.tsx`: `/jobs` and `/notify` redirect to `/#jobs` and `/#notify`. `/jobs/:id` stays. `sectionOf` maps `/jobs/:id` and `/new` to Dashboard for the title and breadcrumbs.
- Delete `pages/Jobs.tsx` and `pages/Notify.tsx` (their tests move to the panel and strip tests).
- First failing test: `app/navigation.test.ts` asserts the nav has no New job, Jobs or Notify entries, and that `/jobs` and `/notify` redirect.

## D5. Usage without Hardware stats and Cluster status (SLURM-110)

- `pages/Usage.tsx` and `components/UsageTabs.tsx`: remove the two tabs (drop `UsageTabs` if one tab is left). `/usage/hardware` and `/usage/cluster` redirect to `/#hardware` and `/#cluster-now`. Update the KB `usage-hardware-stats-and-cluster-status-pages` entry.
- First failing test: `pages/usage.test.tsx` checks there are no Hardware stats or Cluster status tabs and that the old URLs redirect.

## D6. Dashboard integration test (tests D4) (SLURM-111)

- `frontend/src/pages/Home.test.tsx`: with a fake live feed, the dashboard shows Cluster now with names and pods, the Jobs panel (Mine and Everyone switch, filters), one hardware panel (each metric label appears exactly once on the page), the Health list and the New job button. Also: the old URLs land on the right anchors, and no tinted badge classes appear.

## D7. Release and live upgrade (manual, devops) (SLURM-112)

1. Release `dev` into `main` once GitHub CI is green.
2. Off-cluster, run `deploy/build-web-image.sh <main sha> 994 986 web.tar`, copy the tar to the login node, then `git pull` and `./install.sh --upgrade --image web.tar --answers <file>`.
3. Verify: `/api/health` OK, the dashboard shows Cluster now with live names, Hardware updates every ~2 s, the nav has no New job, Jobs or Notify entries, `/jobs` redirects, and the badges use the new style. Run `test_ops_smoke.py`.

## Task analysis

| Step | Manual work | Security flags | Lane | Hours | Tested by | KB seeds |
|---|---|---|---|---|---|---|
| D1 | none | none | auto | 3 | own unit tests, plus D6's badge check | ui_system "Status badge style" (decision) |
| D2 | none | none (no new data; live feed only) | auto | 4 | own unit tests | update usage/hardware entry |
| D3 | none | none (usernames already shown) | auto | 4 | own unit tests | ui_system "Cluster now strip" |
| D4 | none | none | auto | 6 | **D6** | ui_system "Dashboard layout v2" |
| D5 | none | none | auto | 1.5 | own unit tests | none (updates the existing entry) |
| D6 | none | none | auto | 2 | n/a (test task) | none |
| D7 | release + build + upgrade 2 h, verify 0.5 h (devops) | infra | human (manual) | 2.5 | D6 and the ops smoke test on live | setup "Live upgrade: dashboard consolidation" |

Notes:
- No task touches auth, permissions, secrets, migrations or dependencies. D2 changes the live feed's timing only.
- D1, D2, D3 and D5 are independent and can run in parallel. D4 depends on D2 and D3, because it composes the layout. D6 depends on D4, and D7 on all of them.
- Every task is frontend-heavy, so each runs the frontend CI steps (eslint, tsc, vitest, vite build).
