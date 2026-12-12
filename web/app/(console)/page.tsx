"use client";

import * as React from "react";
import Link from "next/link";
import { Activity, AlertTriangle, Boxes, Gauge, Wallet } from "lucide-react";
import { PageBanner } from "@/components/page-banner";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ResourceDialog } from "@/components/resource-dialog";
import { HealthDonut, RunRateTrend, SpendDonut } from "@/components/overview-charts";
import { StatusPill } from "@/components/status-pill";
import { LiveActivity } from "@/components/live-activity";
import { useApp } from "@/components/app-provider";
import { CLOUD_LABEL, SCOPE, money, slo } from "@/lib/estate";
import { cn } from "@/lib/utils";
import type { Cloud, Resource } from "@/lib/types";

const ORDER: Record<string, number> = { failing: 0, failed: 1, degraded: 2, provisioning: 3, healthy: 4 };

function Tile({ r, onOpen }: { r: Resource; onOpen: () => void }) {
  const bad = r.status === "failing" || r.status === "failed";
  return (
    <button type="button" onClick={onOpen}
      className={cn(
        "group flex min-h-28 flex-col gap-2 border bg-card p-3.5 text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
        bad && "border-brick border-l-4", r.status === "degraded" && "border-l-4 border-l-ochre",
      )}>
      <span className="flex items-start justify-between gap-2">
        <span className="font-semibold leading-tight break-all">{r.name}</span>
        <StatusPill status={r.status} className="shrink-0" />
      </span>
      <span className="text-sm text-muted-foreground">{r.label} · {r.region}</span>
      <span className="mt-auto flex justify-between gap-2 text-sm">
        <span>{r.size}{r.count > 1 ? ` × ${r.count}` : ""}</span>
        <span>{r.cost > 0 ? `${money(r.cost)}/mo` : "—"}</span>
      </span>
    </button>
  );
}

export default function EstatePage() {
  const { resources, loading, error } = useApp();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const open = resources.find((r) => r.id === openId) ?? null;

  const incidents = resources.filter((r) => r.incident);
  const byCloud = (c: Cloud) => resources.filter((r) => r.cloud === c).sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.name.localeCompare(b.name));
  const cost = (c?: Cloud) => resources.filter((r) => !c || r.cloud === c).reduce((a, r) => a + r.cost, 0);
  const atRisk = resources.filter((r) => r.status !== "failed" && slo(r).used >= 0.5);
  const count = (c: Cloud) => incidents.filter((r) => r.cloud === c).length;

  if (error && !resources.length)
    return (
      <div className="max-w-xl space-y-3">
        <h1 className="text-3xl font-bold tracking-tight">The API is not reachable</h1>
        <p className="text-muted-foreground">Start the FastAPI backend (<code>uvicorn app.main:app --port 8000</code> in <code>api/</code>) or set <code>API_URL</code> for this site. Error: {error}</p>
      </div>
    );

  const headline = loading
    ? "Loading the estate…"
    : incidents.length
      ? `${incidents.length} open incident${incidents.length > 1 ? "s" : ""}: ${count("gcp")} on Google Cloud, ${count("azure")} on Azure`
      : "Every resource is healthy";

  return (
    <div className="space-y-10">
      <PageBanner eyebrow="Cloud Pulse · Lumen Retail (sample estate)" title={headline} icon={Activity}
        text="Health, cost and service levels for every resource on Google Cloud and Azure, on one screen.">
        {incidents.length > 0 && (
          <Button render={<Link href="/troubleshoot" />} nativeButton={false}>Work the incidents</Button>
        )}
        <Button variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white" render={<Link href="/provision?mode=resource" />} nativeButton={false}>Maintenance request</Button>
        <Button variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white" render={<Link href="/provision?mode=project" />} nativeButton={false}>New project</Button>
      </PageBanner>

      <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
        {[
          { k: "Resources", v: String(resources.length), note: `${resources.filter((r) => r.cloud === "gcp").length} Google Cloud · ${resources.filter((r) => r.cloud === "azure").length} Azure`, icon: Boxes, tone: "text-primary bg-primary/10" },
          { k: "Monthly run-rate", v: money(cost()), note: "List prices, before discounts", icon: Wallet, tone: "text-cyan-600 bg-cyan-500/10 dark:text-cyan-400" },
          { k: "Open incidents", v: String(incidents.length), note: incidents.length ? `${incidents.filter((r) => r.status === "failing" || r.status === "failed").length} failing, ${incidents.filter((r) => r.status === "degraded").length} degraded` : "All clear", icon: AlertTriangle, tone: incidents.length ? "text-brick bg-brick/10" : "text-success bg-success/10" },
          { k: "SLOs at risk", v: String(atRisk.length), note: "Over half the error budget spent", icon: Gauge, tone: atRisk.length ? "text-ochre bg-ochre/10" : "text-success bg-success/10" },
        ].map((m) => (
          <div key={m.k} className="flex items-start gap-3 border bg-card p-4">
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg", m.tone)} aria-hidden><m.icon className="size-5" /></span>
            <div className="min-w-0">
              <dt className="text-sm text-muted-foreground">{m.k}</dt>
              <dd className="text-2xl font-semibold tracking-tight sm:text-[28px]">{loading ? "–" : m.v}</dd>
              <dd className="text-xs text-muted-foreground">{loading ? "" : m.note}</dd>
            </div>
          </div>
        ))}
      </dl>

      {!loading && resources.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
          <RunRateTrend resources={resources} />
          <HealthDonut resources={resources} />
        </div>
      )}

      <LiveActivity />

      <div className="grid gap-8 lg:grid-cols-2">
        {(["gcp", "azure"] as Cloud[]).map((c) => (
          <section key={c} aria-labelledby={`h-${c}`} className="space-y-3">
            <header className="flex items-baseline justify-between gap-3 border-b pb-2">
              <h2 id={`h-${c}`} className="text-lg font-semibold">{CLOUD_LABEL[c]}</h2>
              <span className="text-sm text-muted-foreground">{SCOPE[c]}</span>
            </header>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {byCloud(c).map((r) => <Tile key={r.id} r={r} onOpen={() => setOpenId(r.id)} />)}
            </div>
          </section>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <section aria-labelledby="slo-h" className="space-y-3">
          <h2 id="slo-h" className="text-lg font-semibold">Service levels, last 30 days</h2>
          <div className="border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Resource</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                  <TableHead className="w-[30%]">Error budget used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...resources].filter((r) => r.env === "prod" && r.status !== "failed").sort((a, b) => slo(b).used - slo(a).used).slice(0, 8).map((r) => {
                  const s = slo(r);
                  return (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.target}%</TableCell>
                      <TableCell className="text-right tabular-nums">{s.avail}%</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <div className={cn("h-full bg-primary", s.used >= 1 && "bg-brick", s.used >= 0.5 && s.used < 1 && "bg-ochre")} style={{ width: `${s.used * 100}%` }} />
                          </div>
                          <span className="w-10 text-right text-sm tabular-nums">{Math.round(s.used * 100)}%</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>

        {!loading && resources.length > 0 && <SpendDonut resources={resources} />}
      </div>

      <ResourceDialog res={open} onOpenChange={(o) => !o && setOpenId(null)} />
    </div>
  );
}
