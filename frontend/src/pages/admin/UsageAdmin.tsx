import { useEffect, useState } from "react";

import { formatBytes } from "../../api/files";
import { type ClusterUsage, DAYS, type DiskUsage, usage } from "../../api/usage";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { ErrorState } from "../../components/ui/ErrorState";

type SortKey = "user" | "gpu_hours" | "cpu_hours" | "jobs";

const jobsOf = (u: { jobs_by_state: Record<string, number> }) =>
  Object.values(u.jobs_by_state).reduce((a, b) => a + b, 0);

/** Everyone's usage over a period, and disk use per user. */
export function UsageAdmin() {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<ClusterUsage | null>(null);
  const [disk, setDisk] = useState<DiskUsage | null>(null);
  const [diskFailed, setDiskFailed] = useState(false);
  const [diskTick, setDiskTick] = useState(0);
  const [refresh, setRefresh] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "gpu_hours", asc: false });

  useEffect(() => {
    setReport(null);
    usage.cluster(days).then(setReport, () => setReport({ users: [],
      total: { gpu_hours: 0, cpu_hours: 0, jobs_by_state: {} } }));
  }, [days]);
  // The agent measures in the background: ask again every 5 s while it is measuring.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    setDiskFailed(false);
    usage.disk(refresh).then((d) => {
      if (!live) return;
      setDisk(d);
      if (d.measuring) timer = setTimeout(() => { setRefresh(false); setDiskTick((n) => n + 1); }, 5000);
    }, () => live && setDiskFailed(true));
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diskTick]);
  const remeasure = () => { setRefresh(true); setDiskTick((n) => n + 1); };
  const minutesAgo = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

  const rows = [...(report?.users ?? [])].sort((a, b) => {
    const [x, y] = sort.key === "user" ? [a.user, b.user]
      : sort.key === "jobs" ? [jobsOf(a), jobsOf(b)] : [a[sort.key], b[sort.key]];
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1);
  });
  const head = (key: SortKey, label: string) => (
    <th className="py-1 font-normal">
      <button type="button"
              onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : key === "user" })}>
        {label}{sort.key === key ? (sort.asc ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );
  return (
    <div className="space-y-6">
      <Card title="Usage by user">
        <label className="mb-4 block text-sm text-text-dim">Period
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}
                  className="ml-2 rounded-sm border border-border bg-surface-2 px-2 py-1 text-text">
            {DAYS.map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
        </label>
        {report && (
          <table className="w-full text-left text-sm [&_th]:py-2 [&_th]:font-medium [&_td]:py-2">
            <thead className="text-text-dim">
              <tr>{head("user", "User")}{head("gpu_hours", "GPU-hours")}
                {head("cpu_hours", "CPU-hours")}{head("jobs", "Jobs")}</tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.user} className="border-t border-border">
                  <td className="py-1 font-mono">{u.user}</td>
                  <td>{u.gpu_hours.toFixed(1)}</td><td>{u.cpu_hours.toFixed(1)}</td>
                  <td>{jobsOf(u)}</td>
                </tr>
              ))}
              <tr className="border-t border-border font-semibold">
                <td className="py-1">Everyone</td><td>{report.total.gpu_hours.toFixed(1)}</td>
                <td>{report.total.cpu_hours.toFixed(1)}</td><td>{jobsOf(report.total)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Disk use by user"
            actions={disk && !disk.measuring && !disk.error
              ? <Button size="sm" variant="secondary" onClick={remeasure}>Refresh</Button> : undefined}>
        {diskFailed || disk?.error ? (
          <ErrorState title={disk?.error || "Couldn't measure disk use."} onRetry={remeasure} />
        ) : !disk || (disk.measuring && disk.users.length === 0) ? (
          <p role="status" className="text-text-dim">Measuring disk use…</p>
        ) : (
          <>
            <p role="status" className="mb-3 text-sm text-text-dim">
              {disk.measuring ? "Measuring disk use…"
                : disk.measured_at ? `measured ${minutesAgo(disk.measured_at)} min ago` : ""}
            </p>
            <table className="w-full text-left text-sm [&_th]:py-2 [&_th]:font-medium [&_td]:py-2">
              <thead className="text-text-dim">
                <tr><th className="py-1 font-normal">User</th><th className="font-normal">Files</th>
                  <th className="font-normal">Job outputs</th><th className="font-normal">Total</th></tr>
              </thead>
              <tbody>
                {disk.users.map((u) => (
                  <tr key={u.user} className="border-t border-border">
                    <td className="py-1 font-mono">{u.user}</td><td>{formatBytes(u.users_bytes)}</td>
                    <td>{formatBytes(u.jobs_bytes)}</td><td>{formatBytes(u.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>
    </div>
  );
}
