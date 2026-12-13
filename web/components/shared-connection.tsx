"use client";

import * as React from "react";
import { CheckCircle2, Link2, Loader2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { SharedCloud } from "@/lib/types";

/* Entitlements page: the administrator connects one Google account (for example jramyareddy2@gmail.com)
   that entitled people can run Live as. Their projects then land in that account's console. */
export function SharedConnection() {
  const [s, setS] = React.useState<SharedCloud | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => api.sharedCloud().then(setS).catch(() => setS(null)), []);
  React.useEffect(() => {
    load();
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel("rca-cloud-signin"); ch.onmessage = (e) => { setBusy(false); load(); if (e.data?.ok) toast.success(e.data.message); else if (e.data?.message) toast.error(e.data.message); }; } catch { /* older browsers */ }
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { ch?.close(); window.removeEventListener("focus", onFocus); };
  }, [load]);

  function connect() {
    const w = window.open("/auth/cloud/gcp/start?shared=1", "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) return toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
    setBusy(true);
    window.setTimeout(() => setBusy(false), 5 * 60_000);
  }
  async function disconnect() {
    if (!window.confirm(`Stop sharing ${s?.who}? People will need their own Google sign-in for Live runs.`)) return;
    setBusy(true);
    try { await api.sharedCloudDisconnect(); toast("Shared Google Cloud connection removed."); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not remove it."); }
    finally { setBusy(false); }
  }

  if (!s?.admin) return null;
  return (
    <section className="rounded-2xl border bg-card" aria-labelledby="shared-h">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Link2 className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="shared-h" className="font-semibold">Shared Google Cloud connection</h2>
          {s.connected ? (
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              <span>Connected as <b className="text-foreground">{s.who}</b>{s.at ? ` · by ${s.by} on ${new Date(s.at).toLocaleDateString()}` : ""}</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Not connected. Each person has to sign in to Google with their own account for Live runs.</p>
          )}
        </div>
        {s.connected ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={connect} disabled={busy || !s.configured}>{busy ? <Loader2 className="animate-spin" /> : <Link2 className="size-4" />}Reconnect</Button>
            <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy}><Unlink className="size-4" />Disconnect</Button>
          </div>
        ) : (
          <Button size="sm" onClick={connect} disabled={busy || !s.configured}>{busy ? <Loader2 className="animate-spin" /> : <Link2 className="size-4" />}{busy ? "Waiting for Google…" : "Connect a Google account"}</Button>
        )}
      </div>
      <ul className="space-y-1 border-t px-5 py-4 text-sm text-muted-foreground">
        <li>People with a Google Cloud entitlement (an organization or No organization) can run Live <b className="text-foreground">as this Google account</b>, without knowing its password.</li>
        <li>Their projects are created in the same organization → environment → application → project structure and appear in this account&apos;s Google Cloud console.</li>
        <li>Entitlements still decide where each person may create projects. Activity records both the person and the Google account used.</li>
        <li>While the Google sign-in app is in <b className="text-foreground">Testing</b>, Google ends this connection after 7 days; use Reconnect when Live reports it has expired.</li>
      </ul>
    </section>
  );
}
