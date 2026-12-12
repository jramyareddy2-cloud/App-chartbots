"use client";

import * as React from "react";
import { Check, Loader2, LogIn, ShieldCheck, X } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { toast } from "sonner";
import { PageBanner } from "@/components/page-banner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { Cloud, CloudSignIn, DeleteRequest } from "@/lib/types";
import { cn } from "@/lib/utils";

const CLOUD: Record<Cloud, string> = { gcp: "Google Cloud", azure: "Azure" };
const BADGE: Record<DeleteRequest["status"], [string, string]> = {
  pending: ["Waiting", "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"],
  failed: ["Failed, retry", "border-brick/30 bg-brick/10 text-brick"],
  deleted: ["Deleted", "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"],
  rejected: ["Rejected", "border-slate-400/30 bg-slate-400/10 text-muted-foreground"],
};

/** Administrators approve or reject project deletions here. Approving deletes with the administrator's own cloud sign-in. */
export function ApprovalsAdmin() {
  const [rows, setRows] = React.useState<DeleteRequest[] | null>(null);
  const [signin, setSignin] = React.useState<Record<Cloud, CloudSignIn> | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [r, s] = await Promise.all([api.deleteRequests().catch(() => null), api.cloudStatus().catch(() => null)]);
    setRows(r?.requests ?? []); setSignin(s);
  }, []);
  React.useEffect(() => {
    load();
    // The sign-in window reports back on this channel when it finishes.
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("rca-cloud-signin") : null;
    if (bc) bc.onmessage = () => load();
    const onStorage = (e: StorageEvent) => { if (e.key === "rca-cloud-signin") load(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", load);
    return () => { bc?.close(); window.removeEventListener("storage", onStorage); window.removeEventListener("focus", load); };
  }, [load]);

  function signIn(c: Cloud) {
    const w = window.open(`/auth/cloud/${c}/start`, "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
  }

  async function decide(r: DeleteRequest, action: "approve" | "reject") {
    if (action === "approve" && confirm !== r.id) return setConfirm(r.id);
    setBusy(r.id + action);
    try {
      const out = await api.decideDelete(r.id, action);
      if (out.status === "deleted") toast.success(`${r.project_id} deleted.`);
      else if (out.status === "rejected") toast(`Request for ${r.project_id} rejected.`);
      else toast.error(`Deleting ${r.project_id} failed: ${out.message ?? "unknown error"}`);
      setConfirm(null);
      await load();
      window.dispatchEvent(new Event("rca-approvals-changed"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }

  const list = rows ?? [];
  const open = list.filter((r) => r.status === "pending" || r.status === "failed");
  const done = list.filter((r) => r.status === "deleted" || r.status === "rejected");

  const row = (r: DeleteRequest, actions: boolean) => {
    const me = signin?.[r.cloud];
    return (
      <li key={r.id} className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium"><code className="font-mono text-sm">{r.project_id}</code> <span className="text-xs text-muted-foreground">· {CLOUD[r.cloud]}</span></p>
            <p className="text-sm text-muted-foreground">Requested by {r.requested_by} · {new Date(r.requested_at).toLocaleString()}</p>
            {r.reason && <p className="text-sm">Reason: {r.reason}</p>}
            {r.decided_by && <p className="text-xs text-muted-foreground">{r.status === "rejected" ? "Rejected" : r.status === "deleted" ? "Approved" : "Last tried"} by {r.decided_by} · {new Date(r.decided_at ?? 0).toLocaleString()}</p>}
            {r.message && <p className={cn("text-xs", r.status === "failed" ? "text-brick" : "text-muted-foreground")}>{r.message}</p>}
          </div>
          <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", BADGE[r.status][1])}>{BADGE[r.status][0]}</span>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">
            {me?.connected ? (
              <Button size="sm" variant={confirm === r.id ? "destructive" : "default"} onClick={() => decide(r, "approve")} disabled={!!busy}>
                {busy === r.id + "approve" ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                {confirm === r.id ? `Yes, delete ${r.project_id}` : "Approve and delete"}
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => signIn(r.cloud)} disabled={!me?.configured}>
                <LogIn className="size-4" />{me?.configured ? `Sign in to ${CLOUD[r.cloud]} to approve` : `${CLOUD[r.cloud]} sign-in isn't set up`}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => (confirm === r.id ? setConfirm(null) : decide(r, "reject"))} disabled={!!busy}>
              <X className="size-4" />{confirm === r.id ? "Keep it" : "Reject"}
            </Button>
            {me?.connected && <span className="text-xs text-muted-foreground">Deletes as {me.who}.</span>}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <PageBanner eyebrow="Approvals" title="Project deletions" icon={ShieldCheck}
        text="Anyone can ask for a project or resource group to be deleted. Nothing is deleted until an administrator approves it here, using their own cloud sign-in."
        stats={[
          { label: "Waiting", value: open.length, tone: open.length ? "warn" : undefined },
          { label: "Deleted", value: list.filter((r) => r.status === "deleted").length, tone: "ok" },
          { label: "Rejected", value: list.filter((r) => r.status === "rejected").length },
        ]} />
      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-5 py-4 font-semibold">Waiting for you</h2>
        {!rows ? <p className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading…</p>
          : open.length ? <ul className="divide-y">{open.map((r) => row(r, true))}</ul>
          : <EmptyState icon={ShieldCheck} title="All clear" hint="No deletion requests are waiting. New requests from the Maintenance tab show up here." />}
      </section>
      {done.length > 0 && (
        <section className="rounded-2xl border bg-card">
          <h2 className="border-b px-5 py-4 font-semibold">Decided</h2>
          <ul className="divide-y">{done.map((r) => row(r, false))}</ul>
        </section>
      )}
      <p className="text-xs text-muted-foreground">Google keeps a deleted project restorable for 30 days. An Azure resource group is deleted with everything in it.</p>
    </div>
  );
}
