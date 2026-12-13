"use client";

import * as React from "react";
import Link from "next/link";
import { Activity, ArrowRight, Rocket, Stethoscope } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { ago, money } from "@/lib/estate";

/* The hero's Cloud Pulse preview, fed by the same live data as Cloud Pulse itself. */
export function LivePreview() {
  const { resources, loading } = useApp();
  const incidents = resources.filter((r) => r.incident).length;
  const healthy = resources.filter((r) => r.status === "healthy").length;
  const kpis: [string, string][] = [
    ["Resources", String(resources.length)],
    ["Run-rate", money(resources.reduce((a, r) => a + r.cost, 0))],
    ["Incidents", String(incidents)],
    ["Healthy", resources.length ? `${Math.round((healthy / resources.length) * 100)}%` : "–"],
  ];
  return (
    <Link href="/" aria-label="Open Cloud Pulse"
      className="group block rounded-xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl shadow-black/30 backdrop-blur transition-all hover:-translate-y-0.5 hover:border-sky-400/40">
      <div className="mb-3 flex items-center gap-2 text-[12px] text-slate-400">
        <span className="size-2.5 rounded-full bg-red-400/80" /><span className="size-2.5 rounded-full bg-amber-400/80" /><span className="size-2.5 rounded-full bg-emerald-400/80" />
        <span className="ml-2">Cloud Pulse</span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
          <span className="rca-live-dot size-1.5 rounded-full bg-emerald-400" aria-hidden />LIVE
        </span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {kpis.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-white/[0.06] p-2.5">
            <div className="text-[11px] text-slate-400">{k}</div>
            <div className="text-lg font-semibold text-white tabular-nums">{loading ? "–" : v}</div>
          </div>
        ))}
      </div>
      <svg viewBox="0 0 300 90" className="mt-3 h-auto w-full" aria-hidden>
        <defs>
          <linearGradient id="wl-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f47230" stopOpacity="0.35" /><stop offset="1" stopColor="#f47230" stopOpacity="0" /></linearGradient>
          <linearGradient id="wl-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#338ced" stopOpacity="0.35" /><stop offset="1" stopColor="#338ced" stopOpacity="0" /></linearGradient>
        </defs>
        <path className="rca-area-in" d="M0 88 C40 88 50 86 70 60 C85 44 100 50 120 50 C150 50 160 30 180 22 C210 14 240 14 300 10 V90 H0Z" fill="url(#wl-a)" />
        <path className="rca-draw" pathLength={1} d="M0 88 C40 88 50 86 70 60 C85 44 100 50 120 50 C150 50 160 30 180 22 C210 14 240 14 300 10" fill="none" stroke="#f47230" strokeWidth="2" />
        <path className="rca-area-in" d="M0 89 C50 89 70 87 95 82 C110 79 115 40 130 36 C160 30 175 30 195 24 C230 22 260 22 300 22 V90 H0Z" fill="url(#wl-g)" />
        <path className="rca-draw" pathLength={1} d="M0 89 C50 89 70 87 95 82 C110 79 115 40 130 36 C160 30 175 30 195 24 C230 22 260 22 300 22" fill="none" stroke="#338ced" strokeWidth="2" />
        <circle className="rca-now-ring" cx="300" cy="10" r="3" fill="#f47230" />
        <circle className="rca-now-ring" cx="300" cy="22" r="3" fill="#338ced" />
      </svg>
      <span className="mt-2 flex items-center justify-end gap-1 text-[12px] text-sky-300 opacity-0 transition-opacity group-hover:opacity-100">
        Open Cloud Pulse <ArrowRight className="size-3.5" aria-hidden />
      </span>
    </Link>
  );
}

/* "Right now": three live shortcuts under the hero. */
export function RightNow() {
  const { resources, events, catalog, loading } = useApp();
  const open = resources.filter((r) => r.incident);
  const sev1 = open.filter((r) => catalog?.runbooks?.[r.incident!.rb]?.sev === "SEV1").length;
  const last = [...events].sort((a, b) => b.ts - a.ts)[0];
  const items = [
    {
      href: "/troubleshoot", icon: Stethoscope, k: "Incidents to work",
      v: loading ? "–" : open.length ? `${open.length} open${sev1 ? ` · ${sev1} SEV1` : ""}` : "All clear",
      tone: open.length ? "text-brick bg-brick/10" : "text-success bg-success/10", pulse: sev1 > 0,
    },
    {
      href: "/activity", icon: Activity, k: "Latest activity",
      v: loading ? "–" : last ? `${last.text}` : "Nothing yet",
      sub: last ? ago(last.ts) : "", tone: "text-primary bg-primary/10", pulse: false,
    },
    {
      href: "/provision?mode=project", icon: Rocket, k: "Start something new",
      v: "Create a project", sub: "Dry run first, Live when you're ready", tone: "text-cyan-600 bg-cyan-500/10 dark:text-cyan-400", pulse: false,
    },
  ];
  return (
    <section aria-labelledby="now-h" className="rca-reveal min-w-0">
      <h2 id="now-h" className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <span className="rca-live-dot size-2 rounded-full bg-emerald-500" aria-hidden /> Right now
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {items.map((it) => (
          <Link key={it.k} href={it.href}
            className="group flex min-w-0 items-start gap-3 border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md">
            <span className={`relative grid size-10 shrink-0 place-items-center rounded-lg ${it.tone}`} aria-hidden>
              <it.icon className="size-5" />
              {it.pulse && <span className="rca-sev-dot absolute -right-0.5 -top-0.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-muted-foreground">{it.k}</span>
              <span className="block truncate font-semibold" title={it.v}>{it.v}</span>
              {it.sub && <span className="block text-xs text-muted-foreground">{it.sub}</span>}
            </span>
            <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
          </Link>
        ))}
      </div>
    </section>
  );
}
