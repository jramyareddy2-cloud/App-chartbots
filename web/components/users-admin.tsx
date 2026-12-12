"use client";

import * as React from "react";
import { Check, KeyRound, Loader2, Trash2, UserX, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { toast } from "sonner";
import { PageBanner } from "@/components/page-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Status = "pending" | "approved" | "disabled";
interface Account { email: string; name: string; status: Status; created: number; approved_by?: string; approved_at?: number; reset_requested_at?: number; cloud_email?: string; }

const BADGE: Record<Status, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  approved: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  disabled: "border-slate-400/30 bg-slate-400/10 text-muted-foreground",
};
const LABEL: Record<Status, string> = { pending: "Waiting", approved: "Approved", disabled: "Disabled" };

export function UsersAdmin() {
  const [data, setData] = React.useState<{ ready: boolean; backend: string; accounts: Account[] } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [resetFor, setResetFor] = React.useState<string | null>(null);
  const [newPw, setNewPw] = React.useState("");
  const [confirmDel, setConfirmDel] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const r = await fetch("/auth/admin/accounts", { cache: "no-store" });
    if (r.ok) setData(await r.json());
    else toast.error("Couldn't load accounts.");
  }, []);
  React.useEffect(() => { load(); }, [load]);

  async function act(email: string, action: string, extra: Record<string, string> = {}) {
    setBusy(email + action);
    const r = await fetch("/auth/admin/accounts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, action, ...extra }) });
    const d = (await r.json().catch(() => ({}))) as { detail?: string };
    setBusy(null);
    if (!r.ok) return toast.error(d.detail ?? "That didn't work.");
    toast.success({ approve: `Approved ${email}.`, disable: `Disabled ${email}.`, delete: `Deleted ${email}.`, reset: `New password set for ${email}.` }[action] ?? "Done.");
    setResetFor(null); setNewPw(""); setConfirmDel(null);
    await load();
    window.dispatchEvent(new Event("rca-accounts-changed"));
  }

  const list = data?.accounts ?? [];
  const count = (s: Status) => list.filter((a) => a.status === s).length;

  return (
    <div className="space-y-6">
      <PageBanner eyebrow="Users" title="Who can sign in" icon={Users}
        text="People who use Create an account on the login page wait here until you approve them. Only approved accounts can sign in. Forgotten passwords show up here too: use Set password, then send the person their new password."
        stats={[
          { label: "Waiting", value: count("pending"), tone: count("pending") ? "warn" : undefined },
          { label: "Approved", value: count("approved"), tone: "ok" },
          { label: "Disabled", value: count("disabled") },
          { label: "Reset requests", value: list.filter((a) => a.reset_requested_at).length, tone: list.some((a) => a.reset_requested_at) ? "warn" : undefined },
        ]} />

      {data && !data.ready && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          Accounts can&apos;t be stored on this site yet: connect Upstash Redis to the website project in Vercel (Storage → Upstash Redis, free plan) and redeploy.
        </p>
      )}

      <section className="rounded-2xl border bg-card">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <h2 className="font-semibold">Accounts</h2>
          {data && <span className="text-xs text-muted-foreground">Stored in: {data.backend}</span>}
        </div>
        {!data ? (
          <p className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon={Users} title="No account requests yet" hint={<>People who use Create an account on the login page appear here for approval. The site&apos;s own administrator accounts aren&apos;t listed.</>} />
        ) : (
          <ul className="divide-y">
            {list.map((a) => (
              <li key={a.email} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary uppercase" aria-hidden>{a.name.slice(0, 1)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{a.name}</p>
                    <p className="truncate text-sm text-muted-foreground">{a.email}</p>
                    <p className="truncate text-xs text-muted-foreground">Entitlement email: {a.cloud_email ?? <span className="text-amber-700 dark:text-amber-300">not given</span>}</p>
                  </div>
                  {a.reset_requested_at && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                      <KeyRound className="size-3" />Password reset requested
                    </span>
                  )}
                  <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", BADGE[a.status])}>{LABEL[a.status]}</span>
                  <span className="hidden text-xs text-muted-foreground sm:block">Requested {new Date(a.created).toLocaleDateString()}</span>
                </div>
                <div className="flex flex-wrap gap-2 pl-12">
                  {a.status !== "approved" && (
                    <Button size="sm" onClick={() => act(a.email, "approve")} disabled={!!busy}>
                      {busy === a.email + "approve" ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}Approve
                    </Button>
                  )}
                  {a.status === "approved" && (
                    <Button size="sm" variant="outline" onClick={() => act(a.email, "disable")} disabled={!!busy}><UserX className="size-4" />Disable</Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => { setResetFor(resetFor === a.email ? null : a.email); setNewPw(""); }} disabled={!!busy}><KeyRound className="size-4" />Set password</Button>
                  <Button size="sm" variant="ghost" className="text-brick" onClick={() => (confirmDel === a.email ? act(a.email, "delete") : setConfirmDel(a.email))} disabled={!!busy}>
                    <Trash2 className="size-4" />{confirmDel === a.email ? "Click again to delete" : a.status === "pending" ? "Reject" : "Delete"}
                  </Button>
                </div>
                {resetFor === a.email && (
                  <form className="flex flex-wrap items-center gap-2 pl-12" onSubmit={(e) => { e.preventDefault(); act(a.email, "reset", { password: newPw }); }}>
                    <label htmlFor={`pw-${a.email}`} className="sr-only">New password for {a.email}</label>
                    <Input id={`pw-${a.email}`} type="password" autoComplete="new-password" placeholder="New password (10+ characters)" className="h-9 max-w-xs" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                    <Button size="sm" type="submit" disabled={newPw.length < 10 || !!busy}>Save password</Button>
                    <span className="text-xs text-muted-foreground">Tell them the new password yourself.</span>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        Disabling an account stops new sign-ins at once. A session that is already open lasts until it expires (up to 12 hours).
      </p>
    </div>
  );
}
