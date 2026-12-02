import { useCallback, useEffect, useState } from "react";

import { type EmailRow, type SettingValues, adminOps } from "../../api/adminOps";
import { ApiError } from "../../api/client";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorState } from "../../components/ui/ErrorState";
import { Notice } from "../../components/ui/Notice";
import { Skeleton } from "../../components/ui/Skeleton";
import { useToast } from "../../components/ui/Toast";
import { inputClass } from "./AdminLayout";

const ADDRESS = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;
const LABEL: Record<EmailRow["status"], string> = { sent: "Sent", pending: "Queued", failed: "Failed", held: "Held" };
const when = (iso: string) => new Date(iso).toLocaleString();

/** Email settings and the outbox: the send switch, the contact address shown in every
 * mail's footer, a test mail, and what was sent, newest first (bodies are never shown). */
export function Emails() {
  const toast = useToast();
  const [settings, setSettings] = useState<SettingValues | null>(null);
  const [contact, setContact] = useState("");
  const [rows, setRows] = useState<EmailRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    setFailed(false);
    Promise.all([adminOps.settings(), adminOps.emails()]).then(([s, m]) => {
      setSettings(s.settings);
      setContact(s.settings.contact_email ?? "");
      setRows(m.emails);
      setMore(m.has_more);
    }, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  if (failed) return <Card title="Emails"><ErrorState title="Couldn't load the emails." onRetry={load} /></Card>;
  if (!settings || !rows) return <Card title="Emails"><Skeleton variant="row" count={4} label="Loading emails" /></Card>;

  const trimmed = contact.trim();
  const bad = trimmed !== "" && !ADDRESS.test(trimmed);
  const changed = trimmed !== (settings.contact_email ?? "");
  const on = settings.mail_enabled;

  async function save(changes: Partial<SettingValues>, what: string) {
    setBusy(what);
    try {
      const r = await adminOps.saveSettings(changes);
      setSettings(r.settings);
      setContact(r.settings.contact_email ?? "");
      toast({ tone: "ok", message: what === "switch" ? (r.settings.mail_enabled ? "Email sending is on." : "Email sending is off.") : "Contact email saved." });
    } catch (e) {
      toast({ tone: "danger", message: e instanceof ApiError && e.message ? e.message : "That didn't save." });
    } finally {
      setBusy("");
    }
  }

  async function sendTest() {
    setBusy("test");
    try {
      const r = await adminOps.sendTestEmail();
      toast({ tone: "ok", message: `Test email queued for ${r.to}.` });
      setRows((await adminOps.emails()).emails);
    } catch (e) {
      toast({ tone: "danger", message: e instanceof ApiError && e.message ? e.message : "The test email didn't queue." });
    } finally {
      setBusy("");
    }
  }

  async function older() {
    const last = rows![rows!.length - 1]?.id;
    const r = await adminOps.emails(last);
    setRows([...rows!, ...r.emails]);
    setMore(r.has_more);
  }

  return (
    <div className="space-y-6">
      <Card title="Sending">
        <div className="grid max-w-xl gap-5 text-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-text">Email sending is {on ? "on" : "off"}</p>
              <p className="text-text-dim">{on ? "Queued mail goes out within a minute."
                : "New mail is held in the list below and goes out when you turn sending on."}</p>
            </div>
            <Button variant={on ? "secondary" : "primary"} role="switch" aria-checked={on}
                    aria-label="Email sending" loading={busy === "switch"}
                    onClick={() => save({ mail_enabled: !on }, "switch")}>{on ? "Turn off" : "Turn on"}</Button>
          </div>
          {!on && <Notice tone="warning">Sending is off. Password links and alerts are not being delivered.</Notice>}
          <label className="text-text-dim">Contact email (shown in every email's footer; empty for none)
            <input className={`${inputClass} mt-1`} type="email" value={contact}
                   aria-invalid={bad || undefined} onChange={(e) => setContact(e.target.value)} />
            {bad && <span role="alert" className="mt-1 block text-danger">Enter one valid email address.</span>}
          </label>
          <div className="flex flex-wrap gap-3">
            <Button disabled={bad || !changed} loading={busy === "contact"}
                    onClick={() => save({ contact_email: trimmed || null }, "contact")}>Save contact email</Button>
            <Button variant="secondary" loading={busy === "test"} onClick={sendTest}>Send test email</Button>
          </div>
        </div>
      </Card>
      <Card title="Outbox">
        {rows.length === 0 ? <EmptyState title="No email yet">Mail the site sends will be listed here.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm [&_th]:py-2 [&_th]:font-medium [&_td]:py-2">
              <thead className="text-text-dim">
                <tr><th>When</th><th>Kind</th><th>To</th><th>Subject</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    <td className="whitespace-nowrap pr-3">{when(r.created_at)}</td>
                    <td className="pr-3"><code>{r.kind}</code></td>
                    <td className="pr-3">{r.to}</td>
                    <td className="pr-3">{r.subject}</td>
                    <td>
                      <span className="font-medium">{LABEL[r.status]}</span>
                      {r.last_error && r.status === "failed" && <span className="block text-danger">{r.last_error}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && <div className="mt-3"><Button variant="secondary" size="sm" onClick={older}>Show older</Button></div>}
      </Card>
    </div>
  );
}
