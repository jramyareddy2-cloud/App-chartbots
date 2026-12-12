"use client";

import * as React from "react";
import { Clock, Loader2, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type { Cloud, DeleteRequest } from "@/lib/types";

const when = (ms?: number) => (ms ? new Date(ms).toLocaleString() : "");

/** Ask for a real project or resource group to be deleted. Nothing is deleted until an administrator approves. */
export function DeleteRequestCard({ cloud, projectId, compact = false }: { cloud: Cloud; projectId: string; compact?: boolean }) {
  const [req, setReq] = React.useState<DeleteRequest | null | undefined>(undefined);
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const kind = cloud === "gcp" ? "project" : "resource group";

  const load = React.useCallback(async () => {
    const r = await api.deleteRequests().catch(() => null);
    setReq(r?.requests.find((x) => x.cloud === cloud && x.project_id === projectId) ?? null);
  }, [cloud, projectId]);
  React.useEffect(() => {
    load();
    window.addEventListener("rca-approvals-changed", load);
    return () => window.removeEventListener("rca-approvals-changed", load);
  }, [load]);

  async function send() {
    setBusy(true);
    try {
      setReq(await api.requestDelete(cloud, projectId, reason));
      setOpen(false); setReason("");
      toast.success(`Deletion of ${projectId} requested. An administrator has to approve it.`);
      window.dispatchEvent(new Event("rca-approvals-changed"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The request didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  const waiting = req && (req.status === "pending" || req.status === "failed");
  return (
    <section aria-label={`Delete ${projectId}`} className={compact ? "space-y-2" : "space-y-3 rounded-lg border border-brick/25 bg-brick/5 p-4"}>
      {!compact && (
        <div className="flex items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brick/10 text-brick" aria-hidden><Trash2 className="size-4" /></span>
          <div>
            <h3 className="text-sm font-semibold">Delete this {kind}</h3>
            <p className="text-xs text-muted-foreground">Sends a request to an administrator. {projectId} is only deleted once they approve it.</p>
          </div>
        </div>
      )}
      {req === undefined ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />Checking for requests…</p>
      ) : waiting ? (
        <p className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Deletion requested by {req.requested_by} on {when(req.requested_at)}. Waiting for an administrator to approve.
            {req.status === "failed" && <span className="block text-xs">The last attempt failed: {req.message}</span>}</span>
        </p>
      ) : req?.status === "deleted" ? (
        <p className="flex items-start gap-2 rounded-md bg-success/10 px-3 py-2 text-sm text-success">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Deleted after approval by {req.decided_by} on {when(req.decided_at)}.</span>
        </p>
      ) : open ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label htmlFor={`why-${projectId}`} className="text-xs font-semibold">Reason (optional)</label>
          <Textarea id={`why-${projectId}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Test project, no longer needed" maxLength={300} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}Send to an administrator
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          {req?.status === "rejected" && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><XCircle className="size-3.5" aria-hidden />An earlier request was rejected by {req.decided_by}.</p>
          )}
          <Button type="button" variant="outline" size="sm" className="text-brick" onClick={() => setOpen(true)}>
            <Trash2 className="size-4" />Request deletion of {projectId}
          </Button>
        </div>
      )}
    </section>
  );
}
