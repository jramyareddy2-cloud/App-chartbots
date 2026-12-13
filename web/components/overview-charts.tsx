"use client";

import * as React from "react";
import { CLOUD_LABEL, STATUS_LABEL, money } from "@/lib/estate";
import { cn } from "@/lib/utils";
import type { Cloud, Resource } from "@/lib/types";

/* Colours are roles defined in globals.css (--series-*, status tokens), validated
   with the dataviz palette script for the light (#ffffff) and dark (#111827) cards. */

function useWidth<T extends HTMLElement>() {
  const ref = React.useRef<T>(null);
  const [w, setW] = React.useState(0);
  React.useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function LiveDot() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 dark:text-emerald-300">
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
      </span>
      LIVE
    </span>
  );
}

/* Eases a number from its previous value to the new one (counts up on first show). */
function useTween(target: number, ms = 1000) {
  const [v, setV] = React.useState(0);
  const from = React.useRef(0);
  React.useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { from.current = target; setV(target); return; }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / ms)), e = 1 - Math.pow(1 - k, 3);
      const cur = a + (target - a) * e;
      setV(cur); from.current = cur;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function Card({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-4 border bg-card p-5", className)}>
      <header>
        <h2 className="flex items-center gap-2 text-base font-semibold">{title}<LiveDot /></h2>
        {sub && <p className="text-[13px] text-muted-foreground">{sub}</p>}
      </header>
      {children}
    </section>
  );
}

/* ---------- Donut (pie) with a legend that carries every figure ---------- */

interface Part { key: string; label: string; value: number; color: string; shown: string }

function Donut({ parts, centre, centreLabel, ariaLabel, centreNum, fmt }: {
  parts: Part[]; centre: string; centreLabel: string; ariaLabel: string; centreNum?: number; fmt?: (n: number) => string;
}) {
  const [hover, setHover] = React.useState<string | null>(null);
  const [on, setOn] = React.useState(false);
  React.useEffect(() => { const t = setTimeout(() => setOn(true), 60); return () => clearTimeout(t); }, []);
  const tween = useTween(centreNum ?? 0);
  const centreShown = centreNum !== undefined && fmt ? fmt(tween) : centre;
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const R = 80, W = 22, C = 2 * Math.PI * R, GAP = parts.length > 1 ? 3 : 0;
  let acc = 0;
  const arcs = parts.map((p) => {
    const len = (p.value / total) * C;
    const a = { ...p, dash: Math.max(0, len - GAP), offset: -acc, pct: Math.round((p.value / total) * 100) };
    acc += len;
    return a;
  });
  const active = arcs.find((a) => a.key === hover);
  return (
    <div className="@container"><div className="flex flex-col items-center gap-5 @[26rem]:flex-row">
      <div className="relative size-[176px] shrink-0">
        <svg viewBox="0 0 200 200" className="size-full -rotate-90" role="img" aria-label={ariaLabel}>
          <circle cx="100" cy="100" r={R} fill="none" stroke="var(--muted)" strokeWidth={W} />
          {arcs.map((a) => (
            <circle key={a.key} cx="100" cy="100" r={R} fill="none" stroke={a.color} strokeWidth={hover === a.key ? W + 6 : W}
              strokeDasharray={`${on ? a.dash : 0} ${C}`} strokeDashoffset={on ? a.offset : 0} className="rca-arc cursor-pointer"
              style={{ transitionDelay: on ? `${arcs.indexOf(a) * 120}ms, ${arcs.indexOf(a) * 120}ms, 0ms` : undefined }}
              onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)}>
              <title>{`${a.label}: ${a.shown} (${a.pct}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-2xl font-semibold tracking-tight">{active ? active.shown : centreShown}</div>
            <div className="text-xs text-muted-foreground">{active ? `${active.label} · ${active.pct}%` : centreLabel}</div>
          </div>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5 text-sm">
        {arcs.map((a) => (
          <li key={a.key} onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)}
            className={cn("flex items-center gap-2 rounded-md px-2 py-1", hover === a.key && "bg-muted")}>
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: a.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{a.label}</span>
            <span className="font-medium whitespace-nowrap tabular-nums">{a.shown}</span>
            <span className="w-10 text-right text-muted-foreground tabular-nums">{a.pct}%</span>
          </li>
        ))}
      </ul>
    </div></div>
  );
}

const STATUS_COLOR: Record<string, string> = {
  healthy: "var(--success)", degraded: "var(--ochre)", failing: "var(--brick)", failed: "var(--brick)", provisioning: "var(--primary)",
};

export function HealthDonut({ resources }: { resources: Resource[] }) {
  const order = ["healthy", "degraded", "failing", "failed", "provisioning"];
  const parts = order
    .map((s) => ({ s, n: resources.filter((r) => r.status === s).length }))
    .filter((x) => x.n > 0)
    .map(({ s, n }) => ({ key: s, label: STATUS_LABEL[s] ?? s, value: n, color: STATUS_COLOR[s], shown: String(n) }));
  const healthy = resources.filter((r) => r.status === "healthy").length;
  const pct = resources.length ? Math.round((healthy / resources.length) * 100) : 0;
  return (
    <Card title="Resource health" sub={`${healthy} of ${resources.length} resources healthy`}>
      <Donut parts={parts} centre={`${pct}%`} centreNum={pct} fmt={(n) => `${Math.round(n)}%`} centreLabel="healthy" ariaLabel={`Resource health: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`} />
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = {
  vm: "Virtual machines", k8s: "Kubernetes", sql: "Databases", storage: "Storage", serverless: "Serverless apps", network: "Networking",
};
/* Fixed slot per service type, so a type keeps its colour whatever else is present. */
const KIND_SLOT: Record<string, number> = { vm: 1, k8s: 2, sql: 3, storage: 4, serverless: 5, network: 6 };

export function SpendDonut({ resources }: { resources: Resource[] }) {
  const total = resources.reduce((a, r) => a + r.cost, 0);
  const parts = Object.keys(KIND_SLOT)
    .map((k) => ({ k, v: resources.filter((r) => r.kind === k).reduce((a, r) => a + r.cost, 0) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .map(({ k, v }) => ({ key: k, label: KIND_LABEL[k] ?? k, value: v, color: `var(--series-${KIND_SLOT[k]})`, shown: money(v) }));
  const by = (c: Cloud) => resources.filter((r) => r.cloud === c).reduce((a, r) => a + r.cost, 0);
  return (
    <Card title="Spend by service type" sub={`${money(by("gcp"))} on ${CLOUD_LABEL.gcp} · ${money(by("azure"))} on ${CLOUD_LABEL.azure}, a month`}>
      <Donut parts={parts} centre={money(total)} centreNum={total} fmt={(n) => money(Math.round(n))} centreLabel="a month" ariaLabel={`Monthly spend by service: ${parts.map((p) => `${p.label} ${p.shown}`).join(", ")}`} />
    </Card>
  );
}

/* ---------- Run-rate trend: one line per cloud, crosshair tooltip ---------- */

const WEEKS = 16;
const CLOUD_COLOR: Record<Cloud, string> = { gcp: "var(--series-1)", azure: "var(--series-2)" };

export function RunRateTrend({ resources }: { resources: Resource[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hi, setHi] = React.useState<number | null>(null);
  const week = 7 * 86_400_000;
  const now = Date.now();
  const points = Array.from({ length: WEEKS }, (_, i) => {
    const t = now - (WEEKS - 1 - i) * week;
    const sum = (c: Cloud) => resources.filter((r) => r.cloud === c && r.created <= t).reduce((a, r) => a + r.cost, 0);
    return { t, gcp: sum("gcp"), azure: sum("azure") };
  });
  const H = 240, padL = 52, padR = w < 520 ? 16 : 96, padT = 12, padB = 28;
  const max = Math.max(100, ...points.flatMap((p) => [p.gcp, p.azure]));
  const step = max > 1000 ? 250 : max > 400 ? 100 : 50;
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step).filter((_, i, a) => a.length <= 6 || i % 2 === 0);
  const x = (i: number) => padL + (i / (WEEKS - 1)) * Math.max(1, w - padL - padR);
  const y = (v: number) => padT + (1 - v / top) * (H - padT - padB);
  /* Smooth "mountain" area through the weekly values. Monotone cubic (Fritsch-Carlson):
     the curve passes through every weekly point and never overshoots between them. */
  const path = (c: Cloud) => {
    const P = points.map((p, i) => [x(i), y(p[c])] as const);
    const n = P.length;
    const d = P.slice(0, -1).map((p, i) => (P[i + 1][1] - p[1]) / (P[i + 1][0] - p[0]));
    const m = P.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = Math.hypot(a, b);
      if (h > 3) { m[i] = (3 * a * d[i]) / h; m[i + 1] = (3 * b * d[i]) / h; }
    }
    let out = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = (P[i + 1][0] - P[i][0]) / 3;
      out += `C${(P[i][0] + dx).toFixed(1)},${(P[i][1] + m[i] * dx).toFixed(1)} ${(P[i + 1][0] - dx).toFixed(1)},${(P[i + 1][1] - m[i + 1] * dx).toFixed(1)} ${P[i + 1][0].toFixed(1)},${P[i + 1][1].toFixed(1)}`;
    }
    return out;
  };
  const area = (c: Cloud) => `${path(c)}L${x(WEEKS - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;
  const date = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const last = points[WEEKS - 1];
  const first = points[0];
  const growth = first.gcp + first.azure ? Math.round(((last.gcp + last.azure) / (first.gcp + first.azure) - 1) * 100) : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left - padL) / Math.max(1, w - padL - padR)) * (WEEKS - 1));
    setHi(Math.min(WEEKS - 1, Math.max(0, i)));
  };
  const h = hi === null ? null : points[hi];

  return (
    <Card className="xl:col-span-2" title="Monthly run-rate, last 16 weeks"
      sub={`${money(last.gcp + last.azure)} a month now${growth !== null ? `, ${growth >= 0 ? "up" : "down"} ${Math.abs(growth)}% since ${date(first.t)}` : ""}. Built from each resource's creation date; deleted resources are not counted.`}>
      <div className="flex flex-wrap gap-4 text-[13px] text-muted-foreground">
        {(["gcp", "azure"] as Cloud[]).map((c) => (
          <span key={c} className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={{ background: `linear-gradient(${CLOUD_COLOR[c]}, transparent)`, borderTop: `2px solid ${CLOUD_COLOR[c]}` }} aria-hidden />{CLOUD_LABEL[c]}</span>
        ))}
      </div>
      <div ref={ref} className="relative h-[240px]">
        {w > 0 && (
          <svg width={w} height={H} className="absolute inset-0 touch-none" role="img"
            aria-label={`Monthly run-rate by cloud over 16 weeks. Now ${CLOUD_LABEL.gcp} ${money(last.gcp)}, ${CLOUD_LABEL.azure} ${money(last.azure)}.`}
            onPointerMove={onMove} onPointerLeave={() => setHi(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">{money(t)}</text>
              </g>
            ))}
            {[0, Math.round((WEEKS - 1) / 2), WEEKS - 1].map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === WEEKS - 1 ? "end" : "middle"} className="fill-muted-foreground text-[11px]">{i === WEEKS - 1 ? "This week" : date(points[i].t)}</text>
            ))}
            <defs>
              {(["gcp", "azure"] as Cloud[]).map((c) => (
                <linearGradient key={c} id={`rr-fill-${c}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={CLOUD_COLOR[c]} stopOpacity={0.2} />
                  <stop offset="0.85" stopColor={CLOUD_COLOR[c]} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            {(["azure", "gcp"] as Cloud[]).map((c) => (
              <path key={c} d={area(c)} fill={`url(#rr-fill-${c})`} className="rca-area-in rca-morph" />
            ))}
            {(["azure", "gcp"] as Cloud[]).map((c) => (
              <path key={`${c}-${w}`} d={path(c)} pathLength={1} fill="none" stroke={CLOUD_COLOR[c]} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round"
                className="rca-draw rca-morph" style={{ animationDelay: c === "gcp" ? "0.15s" : "0s" }} />
            ))}
            {w >= 520 && (["gcp", "azure"] as Cloud[]).map((c) => {
              const other = c === "gcp" ? "azure" : "gcp";
              const gap = y(last[c]) - y(last[other]);
              const dy = Math.abs(gap) < 16 ? (gap < 0 ? -8 : 8) : 0;
              return (
                <text key={c} x={x(WEEKS - 1) + 8} y={y(last[c]) + dy} dy="0.32em" className="fill-foreground text-[12px] font-medium">
                  {money(last[c])}<tspan className="fill-muted-foreground font-normal"> {c === "gcp" ? "GCP" : "Azure"}</tspan>
                </text>
              );
            })}
            {(["gcp", "azure"] as Cloud[]).map((c) => (
              <g key={c}>
                {/* A soft light that travels along the line, then the pulsing "now" point. */}
                <circle r={3.5} fill={CLOUD_COLOR[c]} opacity={0} className="rca-glint" style={{ filter: `drop-shadow(0 0 4px ${CLOUD_COLOR[c]})` }}>
                  <set attributeName="opacity" to="0.85" begin={c === "gcp" ? "1.8s" : "2.4s"} />
                  <animateMotion dur={c === "gcp" ? "5s" : "6s"} begin={c === "gcp" ? "1.8s" : "2.4s"} repeatCount="indefinite" path={path(c)} />
                </circle>
                <circle cx={x(WEEKS - 1)} cy={y(last[c])} r={4} fill={CLOUD_COLOR[c]} className="rca-now-ring" />
                <circle cx={x(WEEKS - 1)} cy={y(last[c])} r={4} fill={CLOUD_COLOR[c]} stroke="var(--card)" strokeWidth={2} />
              </g>
            ))}
            {h && hi !== null && (
              <g pointerEvents="none">
                <line x1={x(hi)} x2={x(hi)} y1={padT} y2={H - padB} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.5} />
                {(["gcp", "azure"] as Cloud[]).map((c) => (
                  <circle key={c} cx={x(hi)} cy={y(h[c])} r={4.5} fill={CLOUD_COLOR[c]} stroke="var(--card)" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}
        {h && hi !== null && (
          <div className="pointer-events-none absolute top-2 z-10 min-w-[170px] rounded-md border bg-popover px-3 py-2 text-[13px] shadow-md"
            style={x(hi) > w / 2 ? { right: w - x(hi) + 12 } : { left: x(hi) + 12 }}>
            <div className="mb-1 font-medium">Week of {date(h.t)}</div>
            {(["gcp", "azure"] as Cloud[]).map((c) => (
              <div key={c} className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-muted-foreground"><span className="size-2 rounded-full" style={{ background: CLOUD_COLOR[c] }} />{CLOUD_LABEL[c]}</span>
                <span className="tabular-nums">{money(h[c])}</span>
              </div>
            ))}
            <div className="mt-1 flex justify-between gap-4 border-t pt-1 font-medium"><span>Total</span><span className="tabular-nums">{money(h.gcp + h.azure)}</span></div>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 font-medium">Week of</th><th className="py-1 text-right font-medium">{CLOUD_LABEL.gcp}</th><th className="py-1 text-right font-medium">Azure</th><th className="py-1 text-right font-medium">Total</th></tr></thead>
            <tbody>{points.map((p) => (
              <tr key={p.t} className="border-b last:border-0"><td className="py-1">{date(p.t)}</td><td className="py-1 text-right tabular-nums">{money(p.gcp)}</td><td className="py-1 text-right tabular-nums">{money(p.azure)}</td><td className="py-1 text-right tabular-nums">{money(p.gcp + p.azure)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
