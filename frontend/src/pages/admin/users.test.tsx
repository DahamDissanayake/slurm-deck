import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockFetch } from "../../test/fetch";
import { AppAccess } from "./AppAccess";
import { Users } from "./Users";

afterEach(() => vi.unstubAllGlobals());

const row = (id: number, username: string, status: string) => ({
  id, username, full_name: username, email: `${username}@x.org`, role: "user", status, last_login_at: null });

describe("Users", () => {
  it("shows a status badge per user and filters with the search box", async () => {
    const calls = mockFetch({
      "GET /api/admin/accounts": { body: { accounts: [row(1, "amy", "active"), row(2, "bob", "suspended")] } },
      "GET /api/admin/accounts?q=bob": { body: { accounts: [row(2, "bob", "suspended")] } },
    });
    render(<Users />);
    expect(await screen.findByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Suspended")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "bob" } });
    await vi.waitFor(() => expect(screen.queryByText("amy")).toBeNull());
    expect(calls.some((c) => c.path.includes("q=bob"))).toBe(true);
  });
});

describe("AppAccess", () => {
  it("shows an empty state when the allow-list is empty", async () => {
    mockFetch({ "GET /api/admin/allowlist": { body: { entries: [] } } });
    render(<AppAccess />);
    expect(await screen.findByText("No allowed domains or emails")).toBeInTheDocument();
  });
});

describe("Role change", () => {
  it("asks first, then promotes and reloads the list", async () => {
    const calls = mockFetch({
      "GET /api/admin/accounts": { body: { accounts: [row(1, "amy", "active")] } },
      "PATCH /api/admin/accounts/1/role": { body: { ...row(1, "amy", "active"), role: "admin" } },
    });
    render(<Users />);
    fireEvent.click(await screen.findByRole("button", { name: "Make admin: amy" }));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Make admin" }));
    await vi.waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toBe('{"role":"admin"}'));
  });

  it("shows the server's refusal in the dialog", async () => {
    mockFetch({
      "GET /api/admin/accounts": { body: { accounts: [{ ...row(1, "amy", "active"), role: "admin" }] } },
      "PATCH /api/admin/accounts/1/role": { status: 409, body: { error: "self", message: "You can't change your own role." } },
    });
    render(<Users />);
    fireEvent.click(await screen.findByRole("button", { name: "Make user: amy" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Make user" }));
    expect(await screen.findByText("You can't change your own role.")).toBeInTheDocument();
  });
});
