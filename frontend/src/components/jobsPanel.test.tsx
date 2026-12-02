import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueJob } from "../api/jobs";
import type { Live } from "../api/live";
import { mockFetch } from "../test/fetch";
import { JobsPanel } from "./JobsPanel";

const live = vi.hoisted(() => ({ value: null as unknown as Live }));
vi.mock("../api/live", () => ({ useLive: () => live.value }));

afterEach(() => vi.unstubAllGlobals());

const job = (over: Partial<QueueJob> = {}): QueueJob => ({
  job_id: "512", name: "train_1", state: "RUNNING", user: "amasha", pods: 2,
  time_used: "1:00:00", time_limit: "8:00:00", time_left_s: 25200, ...over,
});
const MINE = job();
const MINE_WAITING = job({ job_id: "11", name: "later", state: "PENDING", time_left_s: null });
const OTHER = job({ job_id: "9", name: undefined, user: "kasun" });
const WAITING = job({ job_id: "10", name: undefined, user: "nimal", state: "PENDING", time_left_s: null });

beforeEach(() => {
  live.value = { connected: true, banners: [], jobs: [MINE, MINE_WAITING],
                 cluster: { node: null, pods_total: 8, pods_used: 3, disk: null, maintenance: null,
                            queue: [MINE, OTHER, WAITING, MINE_WAITING] } };
});

const everyone = () => fireEvent.click(screen.getByRole("radio", { name: "Everyone" }));

describe("JobsPanel scope and filters", () => {
  it("opens on Mine as cards, with a New job button", () => {
    mockFetch({});
    render(<JobsPanel />);
    const scope = screen.getByRole("radiogroup", { name: "Whose jobs" });
    expect(within(scope).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Mine", "Everyone"]);
    expect(within(scope).getByRole("radio", { name: "Mine" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("train_1")).toBeInTheDocument();
    expect(screen.queryByText("kasun")).toBeNull();
    expect(screen.getByRole("link", { name: "New job" })).toHaveAttribute("href", "/new");
  });

  it("filters by state, and lists everyone as rows", () => {
    mockFetch({});
    render(<JobsPanel />);
    const filter = screen.getByRole("radiogroup", { name: "Filter jobs" });
    expect(within(filter).getAllByRole("radio").map((r) => r.textContent))
      .toEqual(["All", "Running", "Pending", "Finished"]);
    fireEvent.click(screen.getByRole("radio", { name: "Pending" }));
    expect(screen.queryByText("train_1")).toBeNull();
    expect(screen.getByText("later")).toBeInTheDocument();
    everyone();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("radio", { name: "Running" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("offers cancel and extend on my jobs only", () => {
    mockFetch({});
    render(<JobsPanel />);
    // Mine shows a card per job of mine, each with its own actions.
    expect(screen.getAllByRole("button", { name: "Extend time" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Cancel" }).length).toBeGreaterThan(0);
    everyone();
    const mine = screen.getByText("train_1").closest("li") as HTMLElement;
    expect(within(mine).getByRole("link", { name: "Logs" })).toHaveAttribute("href", "/jobs/512");
    expect(within(mine).getByRole("link", { name: "Rerun" })).toHaveAttribute("href", "/new?rerun=512");
    fireEvent.click(within(mine).getByRole("button", { name: "More actions for job 512" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Extend time", "Cancel job"]);
    const other = screen.getByText("kasun").closest("li") as HTMLElement;
    expect(within(other).queryByRole("link")).toBeNull();
    expect(within(other).queryByRole("button")).toBeNull();
  });

  it("shows expiry warnings on Mine only", () => {
    mockFetch({});
    live.value = { ...live.value, banners: [{ job_id: "512", minutes_left: 10 }] };
    render(<JobsPanel />);
    expect(screen.getByRole("alert")).toHaveTextContent("Job 512 ends in 10 minutes");
    everyone();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when nothing matches, and shows skeletons while loading", () => {
    mockFetch({});
    live.value = { ...live.value, jobs: [] };
    const { unmount } = render(<JobsPanel />);
    expect(screen.getByText("No jobs here")).toBeInTheDocument();
    unmount();
    live.value = { ...live.value, jobs: null };
    render(<JobsPanel />);
    expect(screen.getByRole("status", { name: "Loading jobs" })).toBeInTheDocument();
  });
});

describe("JobsPanel finished", () => {
  const finished = (state: string) => ({ body: { jobs: [job({ job_id: "300", state, time_left_s: null })] } });

  it("loads my history for the period and outcome, and offers Rerun", async () => {
    const calls = mockFetch({ "GET /api/jobs/history?days=30": finished("COMPLETED"),
                              "GET /api/jobs/history?days=7": finished("FAILED") });
    render(<JobsPanel />);
    fireEvent.click(screen.getByRole("radio", { name: "Finished" }));
    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Whose jobs" })).toBeNull();
    expect(screen.getByLabelText("Outcome")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "7" } });
    expect(await screen.findByText("Failed")).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toContain("/api/jobs/history?days=7");
    expect(screen.getByRole("link", { name: "Rerun" })).toHaveAttribute("href", "/new?rerun=300");
  });

  it("shows an error with Retry when history fails", async () => {
    const calls = mockFetch({});
    render(<JobsPanel />);
    fireEvent.click(screen.getByRole("radio", { name: "Finished" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(1));
  });
});
