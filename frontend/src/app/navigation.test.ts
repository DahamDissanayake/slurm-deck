import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { App } from "./routes";
import { match } from "./navigation";
import { navFor, sectionOf } from "./Sidebar";

vi.mock("./AppShell", () => ({ AppShell: () => null }));

describe("match", () => {
  it.each([
    ["/", "/", {}],
    ["/jobs", "/jobs", {}],
    ["/jobs/:id", "/jobs/512", { id: "512" }],
    ["/files/*", "/files/users/amasha/donn%C3%A9es%2050%25.csv",
     { "*": "users/amasha/données 50%.csv" }],
    ["/jobs/:id", "/jobs", null],
    ["/jobs", "/jobs/512", null],
    ["/admin/*", "/administrator", null],
  ])("%s against %s", (pattern, path, want) => {
    expect(match(pattern, path)).toEqual(want);
  });
});

describe("slimmed navigation", () => {
  it("has no New job, Jobs or Notify entries, and keeps New job and job pages under the dashboard", () => {
    const labels = navFor("user").map((i) => i.label);
    expect(labels).toEqual(["Dashboard", "Files", "Environments", "Models", "Services", "Usage"]);
    for (const path of ["/new", "/jobs/512"]) expect(sectionOf(path)?.label).toBe("Dashboard");
  });

  it("redirects /jobs and /notify to their dashboard anchors", () => {
    for (const [from, to] of [["/jobs", "/#jobs"], ["/notify", "/#notify"]]) {
      window.history.pushState({}, "", from);
      const { unmount } = render(<App />);
      expect(window.location.pathname + window.location.hash).toBe(to);
      unmount();
    }
  });
});
