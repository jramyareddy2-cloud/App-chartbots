"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CodeBlock } from "@/components/code-block";
import { StatusPill } from "@/components/status-pill";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { CLOUD_LABEL, ago, money, series, slo } from "@/lib/estate";
import type { Resource } from "@/lib/types";

function Spark({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values, 1);
  const w = 280, h = 56;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (v / max) * (h - 4) - 2}`).join(" ");
  return (
    <figure className="m-0">
      <figcaption className="mb-1 text-xs text-muted-foreground">{label}</figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-14 w-full" role="img" aria-label={`${label}, last 24 hours`}>
        <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
    </figure>
  );
}

export function ResourceDialog({ res, onOpenChange }: { res: Resource | null; onOpenChange: (o: boolean) => void }) {
  const { refresh } = useApp();
  const [iac, setIac] = React.useState<{ cli: string; terraform: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setIac(null);
    if (res) api.iac(res).then(setIac).catch(() => setIac(null));
  }, [res]);

  if (!res) return null;
  const s = slo(res);

  async function inject(rb: string, title: string) {
    setBusy(true);
    try {
      await api.inject(res!.id, rb);
      toast(`Fault injected on ${res!.name}: ${title}`);
      await refresh();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not inject the fault");
    } finally {
      setBusy(false);
    }
  }

  async function decommission() {
    setBusy(true);
    try {
      await api.decommission(res!.id);
      toast(`${res!.name} decommissioned`);
      await refresh();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not decommission");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!res} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-3 text-xl font-bold">
            {res.name} <StatusPill status={res.status} />
          </DialogTitle>
          <DialogDescription>
            {res.label} · {CLOUD_LABEL[res.cloud]} · {res.region} · {res.env} · created {ago(res.created)}
          </DialogDescription>
        </DialogHeader>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          {[
            ["Size", `${res.size}${res.count > 1 ? ` × ${res.count}` : ""}`],
            ["Monthly cost", money(res.cost)],
            ["Availability", res.status === "failed" ? "—" : `${s.avail}%`],
            ["p95 latency", res.status === "failed" ? "—" : `${s.p95} ms`],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-base font-semibold">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-4 sm:grid-cols-2">
          <Spark values={series(res, 48, 40, 18)} label="CPU %" />
          <Spark values={series(res, 48, s.base, 30)} label="p95 latency (ms)" />
        </div>

        {res.incident && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-brick bg-brick/10 p-3 text-sm">
            <span>Open incident since {ago(res.incident.opened)}.</span>
            <Button render={<Link href={`/troubleshoot?res=${encodeURIComponent(res.id)}`} />} size="sm" nativeButton={false}>
              Open the runbook
            </Button>
          </div>
        )}

        <Tabs defaultValue="cli">
          <TabsList>
            <TabsTrigger value="cli">{res.cloud === "gcp" ? "gcloud" : "az CLI"}</TabsTrigger>
            <TabsTrigger value="tf">Terraform / OpenTofu</TabsTrigger>
          </TabsList>
          <TabsContent value="cli"><CodeBlock code={iac?.cli ?? "Loading…"} /></TabsContent>
          <TabsContent value="tf"><CodeBlock code={iac?.terraform ?? "Loading…"} /></TabsContent>
        </Tabs>

        <section aria-labelledby="chaos-h" className="space-y-2">
          <h3 id="chaos-h" className="text-sm font-semibold">Practice: inject a fault</h3>
          {res.inject.length ? (
            <div className="flex flex-wrap gap-2">
              {res.inject.map((f) => (
                <Button key={f.id} variant="outline" size="sm" disabled={busy || !!res.incident} onClick={() => inject(f.id, f.title)}>
                  {f.sev} · {f.title}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No runbook covers this kind of resource yet.</p>
          )}
          {res.incident && <p className="text-xs text-muted-foreground">Resolve the open incident before injecting another fault.</p>}
        </section>

        <div className="flex justify-end border-t pt-4">
          <Button variant="destructive" disabled={busy} onClick={decommission}>Decommission</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
