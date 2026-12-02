import { useState } from "react";

import { type AccountRow, admin } from "../../api/admin";
import { ApiError } from "../../api/client";
import { Button } from "../../components/ui/Button";
import { Notice } from "../../components/ui/Notice";
import { useToast } from "../../components/ui/Toast";

/** "Make admin" or "Make user", asking first. Disabled accounts can't be promoted. */
export function RoleButton({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = account.role === "admin" ? "user" : "admin";
  const label = next === "admin" ? "Make admin" : "Make user";

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await admin.setRole(account.id, next);
      toast({ tone: "ok", message: `${account.username} is now ${next === "admin" ? "an admin" : "a user"}.` });
      setAsking(false);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError && e.message ? e.message : "The role didn't change.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setAsking(true)}
              aria-label={`${label}: ${account.username}`}>{label}</Button>
      {asking && (
        <div role="dialog" aria-label={`${label}?`} className="mt-3 grid gap-3 rounded-md border border-border bg-surface p-4 text-left text-sm">
          <p>{next === "admin"
            ? `${account.username} will be able to manage users, settings and the cluster.`
            : `${account.username} will lose access to the admin pages.`}</p>
          {error && <Notice tone="danger" alert>{error}</Notice>}
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={confirm}>{label}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setAsking(false); setError(""); }}>Cancel</Button>
          </div>
        </div>
      )}
    </>
  );
}
