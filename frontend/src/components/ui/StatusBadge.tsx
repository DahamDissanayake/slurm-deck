import { cx } from "./cx";

type Tone = "running" | "pending" | "ok" | "danger" | "warning" | "neutral";

const MARKERS: Record<Tone, string> = {
  running: "bg-accent", pending: "bg-warning", ok: "bg-ok", danger: "bg-danger", warning: "bg-warning",
  neutral: "bg-text-dim",
};

// [label, tone] by state, upper-cased. Slurm job states first, then systemd
// service states, then the lower-case states other APIs use.
const STATES: Record<string, [string, Tone]> = {
  PENDING: ["Queued", "pending"], REQUEUED: ["Requeued", "pending"], CONFIGURING: ["Starting", "running"],
  RUNNING: ["Running", "running"], COMPLETING: ["Finishing", "running"], RESIZING: ["Resizing", "running"],
  SUSPENDED: ["Suspended", "warning"], PREEMPTED: ["Preempted", "warning"], COMPLETED: ["Completed", "ok"],
  FAILED: ["Failed", "danger"], TIMEOUT: ["Timed out", "danger"], OUT_OF_MEMORY: ["Out of memory", "danger"],
  NODE_FAIL: ["Node failed", "danger"], BOOT_FAIL: ["Boot failed", "danger"], DEADLINE: ["Deadline missed", "danger"],
  CANCELLED: ["Cancelled", "neutral"],
  ACTIVE: ["Active", "ok"], INACTIVE: ["Stopped", "neutral"], ACTIVATING: ["Starting", "pending"],
  DEACTIVATING: ["Stopping", "pending"], RELOADING: ["Reloading", "pending"],
  IDLE: ["Idle", "ok"], MIXED: ["Partly busy", "running"], ALLOCATED: ["Busy", "running"],
  DRAINING: ["Draining", "warning"], DRAINED: ["Drained", "warning"], DOWN: ["Down", "danger"],
  FAIL: ["Failed", "danger"], STALE: ["Stale", "warning"],
  BUILDING: ["Building", "pending"], OK: ["Ready", "ok"], DONE: ["Done", "ok"], ENDED: ["Ended", "neutral"],
};

export const JOB_STATES = ["PENDING", "REQUEUED", "CONFIGURING", "RUNNING", "COMPLETING", "RESIZING", "SUSPENDED",
  "PREEMPTED", "COMPLETED", "FAILED", "TIMEOUT", "OUT_OF_MEMORY", "NODE_FAIL", "BOOT_FAIL", "DEADLINE", "CANCELLED"];
export const SERVICE_STATES = ["active", "inactive", "failed", "activating", "deactivating", "reloading"];

/** One badge for every job and service state: a quiet bordered label with a
 * small solid square in the state colour. The word carries the meaning, so
 * colour is never the only signal. Running pulses softly when motion is allowed. */
export function StatusBadge({ state, className }: { state: string; className?: string }) {
  const key = state.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  const [label, tone] = STATES[key]
    ?? [key ? key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, " ") : "Unknown", "neutral"];
  return (
    <span title={state} className={cx("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm border",
      "border-border bg-surface px-2 text-xs font-medium text-text", className)}>
      <span aria-hidden="true" data-marker data-pulse={tone === "running" || undefined}
            className={cx("inline-block h-2 w-2 shrink-0", MARKERS[tone], tone === "running" && "motion-safe:animate-pulse-soft")} />
      {label}
    </span>
  );
}
