import { useEffect, useState } from "react";

import { ApiError } from "../api/client";
import { clockSeconds, compact, type QueueJob } from "../api/jobs";
import { useLive } from "../api/live";
import { newjob } from "../api/newjob";
import { initials } from "../app/UserMenu";
import { input } from "./controls";
import { BellIcon } from "./icons";
import { Button } from "./ui/Button";

const pods = (n: number) => `${n} pod${n === 1 ? "" : "s"}`;

/** "Email me when N pods are free": one subscription per account, sent once. */
function NotifyMe() {
  const [wanted, setWanted] = useState<number | null | undefined>(undefined);
  const [count, setCount] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => { newjob.notify().then((r) => setWanted(r.wanted_pods), () => setWanted(null)); }, []);

  async function run(action: () => Promise<unknown>, next: number | null) {
    setError("");
    try {
      await action();
      setWanted(next);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : "That didn't work.");
    }
  }

  return (
    <div id="notify" className="flex flex-col gap-1.5 sm:items-end">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm text-text-dim">Email me when pods are free
          <input type="number" min={1} value={count} aria-label="Pods wanted"
                 className={`${input} ml-2 w-20`} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
        <Button icon={<BellIcon />} onClick={() => run(() => newjob.setNotify(count), count)}>
          {wanted ? "Change" : "Notify me"}
        </Button>
        {wanted ? <Button variant="secondary" onClick={() => run(() => newjob.stopNotify(), null)}>Stop</Button> : null}
      </div>
      {wanted ? <p className="text-sm text-text-dim">{`You'll get one email when ${wanted} pods are free.`}</p> : null}
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

function waiting(job: QueueJob) {
  const s = clockSeconds(job.time_used);
  return s == null ? "0m" : compact(s);
}

/** Who is working right now: one slot per pod, running jobs spanning theirs. */
export function ClusterNow() {
  const { cluster, jobs: mine } = useLive();
  if (!cluster) return null;

  const mineIds = new Set((mine ?? []).map((j) => j.job_id));
  const running = cluster.queue.filter((j) => j.state === "RUNNING");
  const queued = cluster.queue.filter((j) => j.state === "PENDING");
  const total = cluster.pods_total;
  const free = total - cluster.pods_used;
  const explained = running.reduce((n, j) => n + j.pods, 0);
  const other = Math.max(0, cluster.pods_used - explained);
  const empty = Math.max(0, total - explained - other);
  const summary = running.map((j) => `${j.user} ${pods(j.pods)}`).join(", ");

  return (
    <section id="cluster-now" aria-label="Cluster now" className="scroll-mt-20 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="text-md font-semibold text-text">Cluster now</h2>
          <p className="text-sm text-text-dim">{`${free} of ${total} pods free · ${queued.length} queued`}</p>
        </div>
        <NotifyMe />
      </div>

      <div role="img" aria-label={`${cluster.pods_used} of ${total} pods in use${summary ? `: ${summary}` : ""}`}
           className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(total, 1)}, minmax(0, 1fr))` }}>
        {running.map((j) => (
          <div key={j.job_id} data-testid="pod-segment" style={{ gridColumn: `span ${Math.max(j.pods, 1)}` }}
               title={`${j.user}, ${pods(j.pods)}${j.time_left_s != null ? `, ${compact(j.time_left_s)} left` : ""}`}
               className={`flex min-h-14 min-w-0 flex-col justify-center overflow-hidden rounded-md border px-2 py-1.5 text-xs ${
                 mineIds.has(j.job_id) ? "border-accent bg-accent-soft text-accent"
                   : "border-border-strong bg-surface-2 text-text"}`}>
            <span className="truncate font-semibold">{initials(j.user)}{j.pods > 1 && <span className="hidden sm:inline"> {j.user}</span>}</span>
            <span className="truncate text-text-dim">{pods(j.pods)}</span>
          </div>
        ))}
        {Array.from({ length: other }, (_, i) => (
          <div key={`o${i}`} data-testid="pod-other" title="In use"
               className="flex min-h-14 min-w-0 items-center justify-center rounded-md border border-border-strong bg-surface-2 text-xs text-text-dim">
            in use
          </div>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <div key={`f${i}`} data-testid="pod-free" title="Free"
               className="flex min-h-14 min-w-0 items-center justify-center rounded-md border border-dashed border-border text-xs text-text-dim">
            free
          </div>
        ))}
      </div>

      <ul className="sr-only">
        {running.map((j) => <li key={j.job_id}>{`${j.user} has ${pods(j.pods)}`}</li>)}
      </ul>

      {queued.length > 0 && (
        <p className="mt-3 text-sm text-text-dim">
          Queued: {queued.map((j) => `${j.user} (${pods(j.pods)}, waiting ${waiting(j)})`).join(", ")}
        </p>
      )}
    </section>
  );
}
