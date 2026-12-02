import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../../components/ui/Toast";
import { mockFetch } from "../../test/fetch";
import { Emails } from "./Emails";

afterEach(() => vi.unstubAllGlobals());

const SETTINGS = { default_time_limit: "08:00:00", extension_cap_hours: 24, submit_rate_per_hour: 20,
                   mail_enabled: true, maintenance_banner: null, terminal_jobs_enabled: true,
                   disk_alert_percent: 90, cluster_location: null, contact_email: null };
const settings = { body: { settings: SETTINGS, partition_max_s: 86400 } };
const row = (id: number, status: string, extra = {}) => ({ id, created_at: "2026-12-01T09:00:00Z", kind: "set_password",
  to: `u${id}@x.org`, subject: `Subject ${id}`, status, sent_at: null, attempts: 0, last_error: null, ...extra });
const emails = { body: { emails: [row(2, "held"), row(1, "sent")], has_more: false } };
const page = () => render(<ToastProvider><Emails /></ToastProvider>);

describe("Emails", () => {
  it("lists the outbox newest first with a held state", async () => {
    mockFetch({ "GET /api/admin/settings": settings, "GET /api/admin/emails?limit=100": emails });
    page();
    expect(await screen.findByText("Subject 2")).toBeInTheDocument();
    expect(screen.getByText("Held")).toBeInTheDocument();
    expect(screen.getByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Email sending is on")).toBeInTheDocument();
  });

  it("turns sending off with a clear state", async () => {
    const calls = mockFetch({ "GET /api/admin/settings": settings, "GET /api/admin/emails?limit=100": emails,
      "PUT /api/admin/settings": { body: { settings: { ...SETTINGS, mail_enabled: false }, partition_max_s: null } } });
    page();
    fireEvent.click(await screen.findByRole("switch", { name: "Email sending" }));
    expect(await screen.findByText("Email sending is off")).toBeInTheDocument();
    expect(JSON.parse(calls.find((c) => c.method === "PUT")?.body ?? "{}")).toEqual({ mail_enabled: false });
  });

  it("validates the contact email before saving", async () => {
    const calls = mockFetch({ "GET /api/admin/settings": settings, "GET /api/admin/emails?limit=100": emails,
      "PUT /api/admin/settings": { body: { settings: { ...SETTINGS, contact_email: "help@x.org" }, partition_max_s: null } } });
    page();
    const field = await screen.findByLabelText(/Contact email/);
    fireEvent.change(field, { target: { value: "nope" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter one valid email address.");
    expect(screen.getByRole("button", { name: "Save contact email" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "help@x.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Save contact email" }));
    expect(await screen.findByText("Contact email saved.")).toBeInTheDocument();
    expect(JSON.parse(calls.find((c) => c.method === "PUT")?.body ?? "{}")).toEqual({ contact_email: "help@x.org" });
  });

  it("sends a test email and toasts the result", async () => {
    mockFetch({ "GET /api/admin/settings": settings, "GET /api/admin/emails?limit=100": emails,
      "POST /api/admin/emails/test": { body: { to: "dinuka@x.org" } } });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Send test email" }));
    expect(await screen.findByText("Test email queued for dinuka@x.org.")).toBeInTheDocument();
  });
});
