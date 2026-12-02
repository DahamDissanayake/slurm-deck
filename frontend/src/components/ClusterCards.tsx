import { type ReactNode, useCallback, useEffect, useState } from "react";

import type { Cluster } from "../api/live";
import { usePolled } from "../api/poll";
import { type ClusterStatus, usage } from "../api/usage";
import { BoltIcon, GpuIcon, ServerIcon, ThermometerIcon } from "./icons";
import { Card } from "./ui/Card";
import { EmptyState } from "./ui/EmptyState";
import { ErrorState } from "./ui/ErrorState";
import { Meter } from "./ui/Meter";
import { Skeleton } from "./ui/Skeleton";
import { StatusBadge } from "./ui/StatusBadge";

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;
const pct = (n: number) => `${Math.round(n)}%`;

/** The cluster status, refreshed every few seconds; Retry reloads it. */
function useStatus() {
  const [attempt, setAttempt] = useState(0);
  // `attempt` is a dependency only so that Retry makes usePolled load again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => usage.status(), [attempt]);
  const { data, failed } = usePolled(load, 5000);
  return { data, failed, retry: () => setAttempt((a) => a + 1) };
}

function Row({ label, value, meter }: { label: string; value: string; meter: { value: number; max: number } }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-md">
        <span className="text-text-dim">{label}</span>
        <span className="font-medium tabular-nums text-text">{value}</span>
      </div>
      <Meter label={label} {...meter} />
    </div>
  );
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-md bg-surface-2 px-3 py-2.5">
      <span aria-hidden="true" className="inline-flex text-text-dim [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      <div>
        <div className="text-xs text-text-dim">{label}</div>
        <div className="text-md font-medium tabular-nums text-text">{value}</div>
      </div>
    </div>
  );
}

const STALE_AFTER_S = 15;

/** Whole seconds since the stats file was written, counting up between pushes. */
function useStatsAge(cluster: Cluster | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const node = cluster?.node;
  if (!node || node.stats_age_s == null) return null;
  return Math.max(0, Math.round(node.stats_age_s + (now - (cluster.node_at ?? now)) / 1000));
}

/** GPU, CPU and RAM as meters, with temperature and power, from the live feed. */
export function HardwarePanel({ cluster }: { cluster: Cluster | null }) {
  const age = useStatsAge(cluster);
  if (!cluster) return <Card title="Hardware" icon={<GpuIcon />}><Skeleton count={5} label="Loading hardware stats" /></Card>;
  const node = cluster.node;
  const fresh = node !== null && node.live_stats && age !== null && age <= STALE_AFTER_S;
  return (
    <Card title="Hardware" icon={<GpuIcon />}>
      {!node || !fresh ? (
        <EmptyState icon={<GpuIcon />} title="Not reporting" className="py-8">
          The GPU node has not sent fresh stats.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <Row label="GPU" value={pct(node.gpu_util)} meter={{ value: node.gpu_util, max: 100 }} />
          <Row label="GPU memory" value={`${gb(node.gpu_mem_used_mb)} of ${gb(node.gpu_mem_total_mb)}`}
               meter={{ value: node.gpu_mem_used_mb, max: node.gpu_mem_total_mb }} />
          <Row label="CPU" value={pct(node.cpu_util)} meter={{ value: node.cpu_util, max: 100 }} />
          <Row label="RAM" value={`${gb(node.mem_used_mb)} of ${gb(node.mem_total_mb)}`}
               meter={{ value: node.mem_used_mb, max: node.mem_total_mb }} />
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Fact icon={<ThermometerIcon />} label="GPU temperature" value={`${node.gpu_temp} °C`} />
            <Fact icon={<BoltIcon />} label="GPU power" value={`${node.gpu_power_w.toFixed(0)} W`} />
          </div>
          <p className="text-xs text-text-dim">Updated {age}s ago</p>
        </div>
      )}
    </Card>
  );
}

function body(status: ReturnType<typeof useStatus>, ok: (data: ClusterStatus) => ReactNode, loading: string) {
  const { data, failed, retry } = status;
  if (data) return ok(data);
  if (failed) return <ErrorState title="Couldn't reach the cluster" onRetry={retry} className="py-8" />;
  return <Skeleton count={5} label={loading} />;
}

function Check({ label, state, detail }: { label: string; state: string; detail?: string }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="text-md text-text">{label}</span>
      <span className="flex items-center gap-2">
        {detail && <span className="text-xs text-text-dim">{detail}</span>}
        <StatusBadge state={state} />
      </span>
    </li>
  );
}

/** Scheduler, GPU node and live-stats health checks. */
export function ClusterCard({ status }: { status: ReturnType<typeof useStatus> }) {
  return (
    <Card title="Cluster" icon={<ServerIcon />}>
      {body(status, (d) => {
        const node = d.node;
        return (
          <>
            <ul className="divide-y divide-border">
              <Check label="Scheduler" state="OK" />
              <Check label="GPU node" detail={node?.state.toLowerCase()}
                     state={node ? node.state.split(/[*~#!%$@^-]/)[0].toUpperCase() : "DOWN"} />
              <Check label="Live stats" state={node?.live_stats ? "OK" : "STALE"} />
            </ul>
          </>
        );
      }, "Loading cluster status")}
    </Card>
  );
}

export { useStatus };
