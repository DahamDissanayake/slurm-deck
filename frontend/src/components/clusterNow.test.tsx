import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueJob } from "../api/jobs";
import type { Live } from "../api/live";
import { ClusterNow } from "./ClusterNow";

const live = vi.hoisted(() => ({ value: null as unknown as Live }));
vi.mock("../api/live", () => ({ useLive: () => live.value }));

const notify = vi.hoisted(() => ({
  notify: vi.fn(), setNotify: vi.fn(), stopNotify: vi.fn(),
}));
vi.mock("../api/newjob", () => ({ newjob: notify }));

const job = (over: Partial<QueueJob> = {}): QueueJob => ({
  job_id: "1", name: "train", state: "RUNNING", user: "amasha", pods: 2,
  time_used: "1:00:00", time_limit: "8:00:00", time_left_s: 25200, ...over,
});

beforeEach(() => {
  notify.notify.mockReset().mockResolvedValue({ wanted_pods: null });
  notify.setNotify.mockReset().mockResolvedValue({});
  live.value = {
    connected: true, jobs: [], banners: [],
    cluster: {
      node: null, pods_total: 8, pods_used: 3, disk: null, maintenance: null,
      queue: [job(), job({ job_id: "2", user: "hassan", pods: 1 }),
              job({ job_id: "3", user: "yenuli", state: "PENDING", time_used: "0:04:00", time_left_s: null })],
    },
  };
});

describe("ClusterNow", () => {
  it("shows one labelled segment per running job and free slots for the rest", () => {
    render(<ClusterNow />);
    const map = screen.getByRole("img", { name: /3 of 8 pods in use/ });
    expect(within(map).getAllByTestId("pod-segment")).toHaveLength(2);
    expect(within(map).getByText("amasha")).toBeInTheDocument();
    expect(within(map).getByText("2 pods")).toBeInTheDocument();
    expect(within(map).getAllByTestId("pod-free")).toHaveLength(5);
  });

  it("writes the header and lists queued jobs", () => {
    render(<ClusterNow />);
    expect(screen.getByText("5 of 8 pods free · 1 queued")).toBeInTheDocument();
    expect(screen.getByText(/yenuli \(2 pods, waiting 4m\)/)).toBeInTheDocument();
  });

  it("shows the current subscription and removes it", async () => {
    notify.notify.mockResolvedValue({ wanted_pods: 2 });
    notify.stopNotify.mockResolvedValue({});
    render(<ClusterNow />);
    expect(await screen.findByText(/when 2 pods are free/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(notify.stopNotify).toHaveBeenCalled());
  });

  it("subscribes with the chosen number of pods", async () => {
    render(<ClusterNow />);
    const input = await screen.findByLabelText("Pods wanted");
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Notify me" }));
    await waitFor(() => expect(notify.setNotify).toHaveBeenCalledWith(3));
  });
});
