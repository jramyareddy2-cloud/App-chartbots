"use client";

import * as React from "react";
import { CheckCircle2, Link2, Loader2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Cloud, SharedCloud } from "@/lib/types";

/* Entitlements page: the administrator connects one account per cloud (a Google account for Google Cloud,
   a Microsoft account for Azure) that entitled people can run Live as. Their projects then land in that
   account's console. */
const CLOUDS: { c: Cloud; name: string; account: string; badge: string; who: string }[] = [
  { c: "gcp", name: "Google Cloud", account: "Google", badge: "GCP", who: "a Google Cloud entitlement (an organization or No organization)" },
  { c: "azure", name: "Azure", account: "Microsoft", badge: "AZ", who: "an Azure entitlement" },
];

export function SharedConnection() {
  const [s, setS] = React.useState<Partial<Record<Cloud, SharedCloud | null>>>({});
  const [busy, setBusy] = React.useState<Cloud | null>(null);
  const load = React.useCallback(async () => {
    const [g, a] = await Promise.all(CLOUDS.map((x) => api.sharedCloud(x.c).catch(() => null)));
    setS({ gcp: g, azure: a });
  }, []);
  React.useEffect(() => {
    load();
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel("rca-cloud-signin"); ch.onmessage = (e) => { setBusy(null); load(); if (e.data?.ok) toast.success(e.data.message); else if (e.data?.message) toast.error(e.data.message); }; } catch { /* older browsers */ }
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { ch?.close(); window.removeEventListener("focus", onFocus); };
  }, [load]);

  function connect(c: Cloud) {
    const w = window.open(`/auth/cloud/${c}/start?shared=1`, "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) return toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
    setBusy(c);
    window.setTimeout(() => setBusy(null), 5 * 60_000);
  }
  async function disconnect(c: Cloud, name: string, account: string) {
    if (!window.confirm(`Stop sharing ${s[c]?.who}? People will need their own ${account} sign-in for ${name} Live runs.`)) return;
    setBusy(c);
    try { await api.sharedCloudDisconnect(c); toast(`Shared ${name} connection removed.`); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not remove it."); }
    finally { setBusy(null); }
  }

  if (!s.gcp?.admin && !s.azure?.admin) return null;
  return (
    <section className="rounded-2xl border bg-card" aria-labelledby="shared-h">
      <div className="flex items-center gap-3 px-5 pt-4 pb-2">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Link2 className="size-4" /></span>
        <div>
          <h2 id="shared-h" className="font-semibold">Shared cloud connections</h2>
          <p className="text-sm text-muted-foreground">Connect one account per cloud. Entitled people run Live as it, without knowing its password.</p>
        </div>
      </div>
      <ul className="divide-y px-5">
        {CLOUDS.map(({ c, name, account, badge, who }) => {
          const x = s[c];
          const waiting = busy === c;
          return (
            <li key={c} className="flex flex-wrap items-center gap-3 py-3">
              <span className={cn("grid h-6 w-9 place-items-center rounded text-[11px] font-bold",
                c === "gcp" ? "bg-[var(--series-1)]/15 text-[var(--series-1)]" : "bg-[var(--series-2)]/15 text-[var(--series-2)]")}>{badge}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{name}</p>
                {!x ? (
                  <p className="text-xs text-muted-foreground">Checking…</p>
                ) : x.connected ? (
                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-3.5 text-success" aria-hidden />
                    <span>Connected as <b className="text-foreground">{x.who}</b>{x.at ? ` · by ${x.by} on ${new Date(x.at).toLocaleDateString()}` : ""}. People with {who} can use it.</span>
                  </p>
                ) : !x.configured ? (
                  <p className="text-xs text-muted-foreground">{account} sign-in isn&apos;t set up on this site yet, so this can&apos;t be connected.</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Not connected. Each person signs in to {account} with their own account for Live runs.</p>
                )}
              </div>
              {x?.connected ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => connect(c)} disabled={!!busy || !x.configured}>{waiting ? <Loader2 className="animate-spin" /> : <Link2 className="size-4" />}Reconnect</Button>
                  <Button size="sm" variant="ghost" onClick={() => disconnect(c, name, account)} disabled={!!busy}><Unlink className="size-4" />Disconnect</Button>
                </div>
              ) : (
                <Button size="sm" onClick={() => connect(c)} disabled={!!busy || !x?.configured}>
                  {waiting ? <Loader2 className="animate-spin" /> : <Link2 className="size-4" />}{waiting ? `Waiting for ${account}…` : `Connect a ${account} account`}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="space-y-1 border-t px-5 py-4 text-sm text-muted-foreground">
        <li>Projects are created in the same organization → environment → application → project structure and appear in the connected account&apos;s console.</li>
        <li>Entitlements still decide where each person may create projects. Activity records both the person and the cloud account used.</li>
        <li>While the Google sign-in app is in <b className="text-foreground">Testing</b>, Google ends its connection after 7 days; use Reconnect when Live reports it has expired.</li>
      </ul>
    </section>
  );
}
