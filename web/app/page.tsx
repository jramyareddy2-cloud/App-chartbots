"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ResourceDialog } from "@/components/resource-dialog";
import { StatusPill } from "@/components/status-pill";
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
        "group flex min-h-28 flex-col gap-2 border bg-card p-3.5 text-left transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
        bad && "border-brick border-l-4", r.status === "degraded" && "border-l-4 border-l-ochre",
      )}>
      <span className="flex items-start justify-between gap-2">
        <span className="font-semibold leading-tight break-all">{r.name}</span>
        <StatusPill status={r.status} className="shrink-0" />
      </span>
      <span className="text-sm text-muted-foreground">{r.label} · {r.region}</span>
      <span className="mt-auto flex justify-between text-sm tabular-nums">
        <span>{r.size}{r.count > 1 ? ` × ${r.count}` : ""}</span>
        <span>{money(r.cost)}/mo</span>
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
        <h1 className="text-3xl font-extrabold tracking-tight">The API is not reachable</h1>
        <p className="text-muted-foreground">Start the FastAPI backend (<code>uvicorn app.main:app --port 8000</code> in <code>api/</code>) or set <code>API_URL</code> for this site. Error: {error}</p>
      </div>
    );

  const headline = loading
    ? "Loading the estate…"
    : incidents.length
      ? `${incidents.length} open incident${incidents.length > 1 ? "s" : ""}: ${count("gcp")} on Google Cloud, ${count("azure")} on Azure`
      : "Every resource is healthy";
  const maxCloud = Math.max(cost("gcp"), cost("azure"), 1);

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <p className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Estate · Lumen Retail</p>
        <h1 className="max-w-4xl text-3xl font-extrabold tracking-tight text-balance sm:text-5xl">{headline}</h1>
        <div className="flex flex-wrap gap-2">
          {incidents.length > 0 && (
            <Button render={<Link href="/troubleshoot" />} nativeButton={false}>Work the incidents</Button>
          )}
          <Button variant="outline" render={<Link href="/provision" />} nativeButton={false}>Provision something</Button>
        </div>
      </section>

      <dl className="grid grid-cols-2 border-y sm:grid-cols-4">
        {[
          ["Resources", String(resources.length)],
          ["Monthly run-rate", money(cost())],
          ["Open incidents", String(incidents.length)],
          ["Error budget over half spent", String(atRisk.length)],
        ].map(([k, v], i) => (
          <div key={k} className={cn("px-1 py-4 sm:px-4", i > 0 && "sm:border-l", i % 2 === 1 && "border-l sm:border-l", i > 1 && "border-t sm:border-t-0")}>
            <dt className="text-sm text-muted-foreground">{k}</dt>
            <dd className="text-3xl font-bold">{loading ? "–" : v}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-8 lg:grid-cols-2">
        {(["gcp", "azure"] as Cloud[]).map((c) => (
          <section key={c} aria-labelledby={`h-${c}`} className="space-y-3">
            <header className="flex items-baseline justify-between gap-3 border-b-2 border-foreground pb-2">
              <h2 id={`h-${c}`} className="text-xl font-bold">{CLOUD_LABEL[c]}</h2>
              <span className="text-sm text-muted-foreground">{SCOPE[c]}</span>
            </header>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {byCloud(c).map((r) => <Tile key={r.id} r={r} onOpen={() => setOpenId(r.id)} />)}
            </div>
          </section>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="slo-h" className="space-y-3">
          <h2 id="slo-h" className="text-xl font-bold">Service levels, last 30 days</h2>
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
                          <div className="h-2 flex-1 bg-muted" aria-hidden>
                            <div className={cn("h-full bg-foreground/70", s.used >= 1 && "bg-brick", s.used >= 0.5 && s.used < 1 && "bg-ochre")} style={{ width: `${s.used * 100}%` }} />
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

        <section aria-labelledby="cost-h" className="space-y-3">
          <h2 id="cost-h" className="text-xl font-bold">Spend by cloud</h2>
          <div className="space-y-4 border bg-card p-4">
            {(["gcp", "azure"] as Cloud[]).map((c) => (
              <div key={c} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{CLOUD_LABEL[c]}</span>
                  <span className="font-semibold tabular-nums">{money(cost(c))}/mo</span>
                </div>
                <div className="h-3 bg-muted" aria-hidden>
                  <div className="h-full bg-foreground" style={{ width: `${(cost(c) / maxCloud) * 100}%` }} />
                </div>
              </div>
            ))}
            <p className="text-sm text-muted-foreground">List prices for the sizes shown; no discounts or egress.</p>
          </div>
        </section>
      </div>

      <ResourceDialog res={open} onOpenChange={(o) => !o && setOpenId(null)} />
    </div>
  );
}
