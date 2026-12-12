"use client";

import * as React from "react";
import Link from "next/link";
import { CircleCheck, CircleX, Info, Pause, Play, Radio, Search } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { cn } from "@/lib/utils";
import type { EstateEvent } from "@/lib/types";

/* Cloud Pulse's live feed: polls every few seconds, slides new events in with a short highlight,
   and keeps every "x seconds ago" ticking. Pause stops polling; the page's motion respects reduced motion. */

type Filter = "all" | "ok" | "fail" | "info";
const POLL_MS = 5000;
const SHOW = 3; // latest events shown; search and filters look through all of them
const KIND: Record<EstateEvent["kind"], { icon: typeof Info; tone: string; label: string }> = {
  ok: { icon: CircleCheck, tone: "text-success bg-success/10", label: "Success" },
  fail: { icon: CircleX, tone: "text-brick bg-brick/10", label: "Failed" },
  info: { icon: Info, tone: "text-primary bg-primary/10", label: "Info" },
};

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export function LiveActivity() {
  const { events, refresh, loading } = useApp();
  const [paused, setPaused] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [query, setQuery] = React.useState("");
  const [now, setNow] = React.useState(() => Date.now());
  const [lastPoll, setLastPoll] = React.useState(() => Date.now());
  const seen = React.useRef<Set<string> | null>(null);
  const [fresh, setFresh] = React.useState<Set<string>>(new Set());

  // Poll while the tab is visible and not paused.
  React.useEffect(() => {
    if (paused) return;
    const tick = () => { if (document.visibilityState === "visible") refresh().then(() => setLastPoll(Date.now())); };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => clearInterval(t);
  }, [paused, refresh]);

  // Clock for the relative times.
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // Events that weren't there on the previous poll get the slide-in and highlight.
  React.useEffect(() => {
    if (loading) return; // the first load is history, not news
    const ids = events.map((e) => e.id);
    if (seen.current === null) { seen.current = new Set(ids); return; }
    const added = ids.filter((id) => !seen.current!.has(id));
    ids.forEach((id) => seen.current!.add(id));
    if (!added.length) return;
    setFresh(new Set(added));
    const t = setTimeout(() => setFresh(new Set()), 4000);
    return () => clearTimeout(t);
  }, [events, loading]);

  const sorted = [...events].sort((a, b) => b.ts - a.ts);
  const q = query.trim().toLowerCase();
  const matches = sorted.filter((e) => (filter === "all" || e.kind === filter) && (!q || e.text.toLowerCase().includes(q)));
  const shown = matches.slice(0, SHOW);
  const lastHour = sorted.filter((e) => now - e.ts < 3600_000);
  const count = (k: EstateEvent["kind"]) => lastHour.filter((e) => e.kind === k).length;

  return (
    <section aria-labelledby="live-h" className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Radio className="size-4" /></span>
          <div>
            <h2 id="live-h" className="flex items-center gap-2 font-semibold">
              Live activity
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide",
                paused ? "bg-muted text-muted-foreground" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300")}>
                <span className="relative flex size-2">
                  {!paused && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
                  <span className={cn("relative inline-flex size-2 rounded-full", paused ? "bg-muted-foreground" : "bg-emerald-500")} />
                </span>
                {paused ? "PAUSED" : "LIVE"}
              </span>
            </h2>
            <p className="text-xs text-muted-foreground" aria-live="off">
              {paused ? "Updates paused" : `Updated ${ago(now - lastPoll)} · refreshes every ${POLL_MS / 1000}s`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="live-q" className="sr-only">Search activity</label>
            <input id="live-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search activity"
              className="h-8 w-44 rounded-lg border bg-background pr-2 pl-8 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 sm:w-52" />
          </div>
          <div className="flex rounded-lg border p-0.5 text-xs" role="group" aria-label="Filter activity">
            {([["all", `All`], ["ok", `Success ${count("ok")}`], ["fail", `Failed ${count("fail")}`], ["info", `Info ${count("info")}`]] as [Filter, string][]).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
                className={cn("rounded-md px-2.5 py-1 font-medium transition-colors", filter === k ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {l}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Resume live updates" : "Pause live updates"}
            className="grid size-8 place-items-center rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground">
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
        </div>
      </header>

      {shown.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {q ? `Nothing matches “${query.trim()}”.` : `No ${filter === "all" ? "" : KIND[filter as EstateEvent["kind"]].label.toLowerCase() + " "}activity yet.`}
        </p>
      ) : (
        <ol className="relative divide-y" aria-live="polite">
          {shown.map((e) => {
            const k = KIND[e.kind];
            const isNew = fresh.has(e.id);
            return (
              <li key={e.id} className={cn("relative flex items-start gap-3 px-4 py-3", isNew && "rca-feed-in")}>
                {isNew && <span className="rca-feed-glow pointer-events-none absolute inset-0" aria-hidden />}
                <span className={cn("relative mt-0.5 grid size-7 shrink-0 place-items-center rounded-full", k.tone)}>
                  <k.icon className="size-4" aria-label={k.label} />
                </span>
                <p className="relative min-w-0 flex-1 text-sm">{e.text}</p>
                <span className="relative shrink-0 text-xs tabular-nums text-muted-foreground" title={new Date(e.ts).toLocaleString()}>
                  {isNew ? <span className="font-semibold text-primary">new · </span> : null}{ago(now - e.ts)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <footer className="flex items-center justify-between border-t px-4 py-2.5 text-xs text-muted-foreground">
        <span>
          {q || filter !== "all"
            ? `Latest ${shown.length} of ${matches.length} match${matches.length === 1 ? "" : "es"}`
            : `Latest ${shown.length} · ${lastHour.length} event${lastHour.length === 1 ? "" : "s"} in the last hour`}
        </span>
        <Link href="/activity" className="font-medium text-primary underline-offset-2 hover:underline">See all activity →</Link>
      </footer>
    </section>
  );
}
