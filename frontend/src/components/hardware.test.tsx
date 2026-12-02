import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Cluster } from "../api/live";
import { HardwarePanel } from "./ClusterCards";

const NODE = { gpu_util: 55, gpu_mem_used_mb: 8192, gpu_mem_total_mb: 24576, cpu_util: 40,
               mem_used_mb: 20480, mem_total_mb: 131072, gpu_temp: 61, gpu_power_w: 180,
               live_stats: true, stats_age_s: 1 };
const cluster = (node: object | null, node_at = Date.now()): Cluster =>
  ({ node, node_at, pods_total: 8, pods_used: 3, queue: [], disk: null, maintenance: null }) as unknown as Cluster;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("HardwarePanel", () => {
  it("says not reporting when stale", () => {
    const { rerender } = render(<HardwarePanel cluster={cluster({ ...NODE, stats_age_s: 20 })} />);
    expect(screen.getByText("Not reporting")).toBeInTheDocument();
    expect(screen.queryByText("55%")).not.toBeInTheDocument();
    rerender(<HardwarePanel cluster={cluster({ ...NODE, live_stats: false })} />);
    expect(screen.getByText("Not reporting")).toBeInTheDocument();
    rerender(<HardwarePanel cluster={cluster(null)} />);
    expect(screen.getByText("Not reporting")).toBeInTheDocument();
  });

  it("shows each metric label once", () => {
    render(<HardwarePanel cluster={cluster(NODE)} />);
    for (const label of ["GPU", "GPU memory", "CPU", "RAM", "GPU temperature", "GPU power"]) {
      expect(screen.getAllByText(label, { exact: true })).toHaveLength(1);
    }
    expect(screen.getByText("61 °C")).toBeInTheDocument();
    expect(screen.getByText("180 W")).toBeInTheDocument();
    expect(screen.getByText("8.0 GB of 24.0 GB")).toBeInTheDocument();
  });

  it("shows updated Ns ago and ticks every second", () => {
    render(<HardwarePanel cluster={cluster(NODE)} />);
    expect(screen.getByText("Updated 1s ago")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByText("Updated 4s ago")).toBeInTheDocument();
  });
});
