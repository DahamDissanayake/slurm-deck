import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueJob } from "../api/jobs";
import type { Live } from "../api/live";
import { mockFetch } from "../test/fetch";
import { Home } from "./Home";

const live = vi.hoisted(() => ({ value: null as unknown as Live }));
vi.mock("../api/live", () => ({ useLive: () => live.value }));

afterEach(() => vi.unstubAllGlobals());

const NODE = { state: "MIXED", cpu_util: 40, cpu_total: 32, mem_used_mb: 20480, mem_total_mb: 131072,
               gpu_util: 55, gpu_mem_used_mb: 8192, gpu_mem_total_mb: 24576, gpu_temp: 61,
               gpu_power_w: 180, shard_total: 8, shard_alloc: 3, live_stats: true, stats_age_s: 1 };
const status = (node: object | null) => ({ body: { node, pods_total: 8, pods_used: 3 } });

const job = (over: Partial<QueueJob> = {}): QueueJob => ({
  job_id: "512", name: "train_1", state: "RUNNING", user: "amasha", pods: 2,
  time_used: "1:00:00", time_limit: "8:00:00", time_left_s: 25200, ...over,
});

beforeEach(() => {
  live.value = {
    connected: true, jobs: [job()], banners: [],
    cluster: { node: NODE, node_at: Date.now(), pods_total: 8, pods_used: 3, disk: null, maintenance: null,
               queue: [job(), job({ job_id: "9", user: "kasun", name: undefined }),
                       job({ job_id: "10", user: "nimal", state: "PENDING", time_left_s: null })] },
  };
});

describe("Home hardware panel", () => {
  it("shows live meters, temperature and power from the live feed only", () => {
    const calls = mockFetch({ "GET /api/cluster/status": status(NODE) });
    render(<Home />);
    const card = screen.getByRole("region", { name: "Hardware" });
    expect(within(card).getByText("61 °C")).toBeInTheDocument();
    expect(within(card).getByText("180 W")).toBeInTheDocument();
    expect(within(card).getByRole("meter", { name: "GPU memory" })).toHaveAttribute("aria-valuenow", "8192");
    expect(card.parentElement).toHaveAttribute("id", "hardware");
    expect(calls.length).toBeGreaterThan(0);   // the Health card polls; Hardware does not
  });

  it("shows a skeleton until the cluster reports, and Not reporting without live stats", () => {
    mockFetch({ "GET /api/cluster/status": status(NODE) });
    const full = live.value;
    live.value = { ...full, cluster: null };
    const { unmount } = render(<Home />);
    expect(screen.getByRole("status", { name: "Loading hardware stats" })).toBeInTheDocument();
    unmount();
    live.value = { ...full, cluster: { ...full.cluster!, node: { ...NODE, live_stats: false } } };
    render(<Home />);
    expect(within(screen.getByRole("region", { name: "Hardware" })).getByText("Not reporting")).toBeInTheDocument();
  });
});

describe("Home health", () => {
  it("shows an error with Retry when the status can't be loaded, and reloads on Retry", async () => {
    const calls = mockFetch({});
    render(<Home />);
    const card = screen.getByRole("region", { name: "Health" });
    fireEvent.click(await within(card).findByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(calls.filter((c) => c.path === "/api/cluster/status").length).toBeGreaterThan(1));
  });

  it("lists health checks as badges, with who is running in Cluster now", async () => {
    mockFetch({ "GET /api/cluster/status": status({ ...NODE, live_stats: false }) });
    render(<Home />);
    const health = screen.getByRole("region", { name: "Health" });
    const row = async (label: string) => (await within(health).findByText(label)).closest("li") as HTMLElement;
    expect(await row("Scheduler")).toHaveTextContent("Ready");
    expect(await row("Live stats")).toHaveTextContent("Stale");
    expect(within(health).queryByText("amasha")).not.toBeInTheDocument();
    const now = screen.getByRole("region", { name: "Cluster now" });
    expect(within(now).getByText("5 of 8 pods free · 1 queued")).toBeInTheDocument();
  });
});

describe("Home layout", () => {
  it("shows Cluster now, the jobs panel with its switch and filters, Health and New job", () => {
    mockFetch({ "GET /api/cluster/status": status(NODE) });
    render(<Home />);
    expect(screen.getByRole("region", { name: "Cluster now" })).toBeInTheDocument();
    const jobs = screen.getByRole("region", { name: "Jobs" });
    expect(jobs.parentElement).toHaveAttribute("id", "jobs");
    expect(jobs.parentElement?.className).toContain("lg:col-span-2");
    expect(within(jobs).getAllByRole("radio").map((r) => r.textContent))
      .toEqual(["Mine", "Everyone", "All", "Running", "Pending", "Finished"]);
    expect(within(jobs).getByRole("link", { name: "New job" })).toHaveAttribute("href", "/new");
    expect(screen.getByRole("region", { name: "Health" })).toBeInTheDocument();
    expect(document.getElementById("notify")).not.toBeNull();
  });

  it("shows each hardware metric once", () => {
    mockFetch({ "GET /api/cluster/status": status(NODE) });
    render(<Home />);
    for (const label of ["GPU", "GPU memory", "CPU", "RAM", "GPU temperature", "GPU power"]) {
      expect(screen.getAllByText(label).length).toBe(1);
    }
  });

  it("uses no tinted soft background on status badges", () => {
    mockFetch({ "GET /api/cluster/status": status(NODE) });
    const { container } = render(<Home />);
    const badges = [...container.querySelectorAll("[title]")].filter((e) => /^[A-Z_]+$/.test(e.getAttribute("title") ?? ""));
    expect(badges.length).toBeGreaterThan(0);
    for (const b of badges) expect(b.className).not.toMatch(/bg-\w+-soft/);
  });

  it("links to files and services, and shows maintenance as a notice", () => {
    mockFetch({ "GET /api/cluster/status": status(NODE) });
    live.value = { ...live.value, cluster: { ...live.value.cluster!, maintenance: "Disk swap tonight" } };
    render(<Home />);
    const quick = screen.getByRole("navigation", { name: "Quick links" });
    expect(within(quick).getByRole("link", { name: "Upload files" })).toHaveAttribute("href", "/files");
    expect(within(quick).getByRole("link", { name: "Notebooks and services" })).toHaveAttribute("href", "/services");
    expect(screen.getByText("Disk swap tonight")).toBeInTheDocument();
  });
});
