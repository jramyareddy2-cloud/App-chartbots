"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Activity, ChevronDown, CircleCheckBig, Info, Rocket, Search, Stethoscope, TriangleAlert, X } from "lucide-react";
import { PageBanner } from "@/components/page-banner";
import { ProjectActivity } from "@/components/project-activity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeBlock } from "@/components/code-block";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { ago } from "@/lib/estate";
import type { EstateEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND = {
  ok: { label: "Change", plural: "Changes", icon: CircleCheckBig, dot: "bg-success text-success", chip: "border-success/30 bg-success/10 text-success" },
  fail: { label: "Failure", plural: "Failures", icon: TriangleAlert, dot: "bg-brick text-brick", chip: "border-brick/30 bg-brick/10 text-brick" },
  info: { label: "Note", plural: "Notes", icon: Info, dot: "bg-primary text-primary", chip: "border-primary/30 bg-primary/10 text-primary" },
} as const;

/* Topics are read from the event text, so new kinds of events still land somewhere sensible. */
const TOPICS: { key: string; label: string; re: RegExp }[] = [
  { key: "projects", label: "Projects", re: /project|folder/i },
  { key: "access", label: "Access", re: /entitle|access|approv|account|connection/i },
  { key: "incidents", label: "Incidents", re: /incident|runbook|resolv|postmortem|fault|SEV/i },
  { key: "changes", label: "Deployments", re: /deploy|pipeline|plan|provision|decommission|resource/i },
  { key: "deletions", label: "Deletions", re: /delet|remov/i },
];

const PAGE = 15;
const DAY = 86400000;

function dayLabel(ts: number) {
  const d = new Date(ts); d.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - d.getTime()) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

export default function ActivityPage() {
  const { events, refresh } = useApp();
  const [confirm, setConfirm] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [kind, setKind] = React.useState<"all" | EstateEvent["kind"]>("all");
  const [topic, setTopic] = React.useState("all");
  const [shown, setShown] = React.useState(PAGE);

  // This page refreshes faster than the rest of the console, so new entries show up while you watch.
  React.useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  // Remember what was already on screen; anything that arrives later is highlighted.
  const seen = React.useRef<Set<string> | null>(null);
  const fresh = React.useMemo(() => {
    if (!events.length) return new Set<string>();
    if (!seen.current) { seen.current = new Set(events.map((e) => e.id)); return new Set<string>(); }
    const n = new Set(events.filter((e) => !seen.current!.has(e.id)).map((e) => e.id));
    n.forEach((id) => seen.current!.add(id));
    return n;
  }, [events]);
  const [glow, setGlow] = React.useState<Set<string>>(new Set());
  React.useEffect(() => {
    if (!fresh.size) return;
    setGlow((g) => new Set([...g, ...fresh]));
    const t = setTimeout(() => setGlow(new Set()), 6000);
    return () => clearTimeout(t);
  }, [fresh]);

  const fixes = events.filter((e) => e.mttr);
  const mttrSec = fixes.length ? Math.round(fixes.reduce((a, e) => a + (e.mttr ?? 0), 0) / fixes.length / 1000) : null;
  const mttrText = mttrSec === null ? "" : mttrSec < 120 ? `${mttrSec}s` : `${Math.round(mttrSec / 60)} min`;

  const topics = TOPICS.map((t) => ({ ...t, n: events.filter((e) => t.re.test(e.text)).length })).filter((t) => t.n > 0);
  const needle = q.trim().toLowerCase();
  const list = events.filter((e) =>
    (kind === "all" || e.kind === kind) &&
    (topic === "all" || TOPICS.find((t) => t.key === topic)?.re.test(e.text)) &&
    (!needle || e.text.toLowerCase().includes(needle)));
  const visible = list.slice(0, shown);
  const groups: { day: string; items: EstateEvent[] }[] = [];
  for (const e of visible) {
    const d = dayLabel(e.ts);
    if (groups.at(-1)?.day === d) groups.at(-1)!.items.push(e); else groups.push({ day: d, items: [e] });
  }
  const filtered = kind !== "all" || topic !== "all" || !!needle;

  async function reset() {
    if (!confirm) return setConfirm(true);
    await api.reset();
    setConfirm(false);
    toast("Sandbox estate restored to its starting state");
    await refresh();
  }

  return (
    <div className="space-y-10">
      <PageBanner eyebrow="Activity" icon={Activity} title="Every change, in order"
        text={fixes.length ? `${fixes.length} incident${fixes.length > 1 ? "s" : ""} resolved, in ${mttrText} on average. Every project, plan, failure, fix and access change is recorded here as it happens.` : "Every project, plan, failure, fix and access change is recorded here as it happens."}
        stats={[
          { label: "Events", value: events.length },
          { label: "Changes", value: events.filter((e) => e.kind === "ok").length, tone: "ok" },
          { label: "Failures", value: events.filter((e) => e.kind === "fail").length, tone: events.some((e) => e.kind === "fail") ? "bad" : undefined },
          { label: "Incidents resolved", value: fixes.length },
        ]} />

      {events.length < 4 && (
        <section aria-label="Make something happen" className="grid gap-3 md:grid-cols-2">
          <Link href="/provision?mode=resource" className="group flex items-center gap-4 border bg-card p-5 transition-colors hover:border-primary">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Rocket className="size-5" /></span>
            <span><span className="block font-semibold group-hover:text-primary">Raise a maintenance request</span><span className="text-sm text-muted-foreground">The planner drafts it; the pipeline and its result are logged here.</span></span>
          </Link>
          <Link href="/troubleshoot" className="group flex items-center gap-4 border bg-card p-5 transition-colors hover:border-primary">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ochre/10 text-ochre" aria-hidden><Stethoscope className="size-5" /></span>
            <span><span className="block font-semibold group-hover:text-primary">Work an incident</span><span className="text-sm text-muted-foreground">Each fix and its postmortem is added to this log.</span></span>
          </Link>
        </section>
      )}

      <DayChart events={events} />

      <ProjectActivity />

      <section aria-labelledby="log-h" className="border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Activity className="size-4" /></span>
            <div>
              <h2 id="log-h" className="flex items-center gap-2 font-semibold">
                Event log
                <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
                  <span className="relative flex size-1.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" /><span className="relative inline-flex size-1.5 rounded-full bg-success" /></span>LIVE
                </span>
              </h2>
              <p className="text-sm text-muted-foreground">Newest first · updates every few seconds</p>
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search the log" aria-label="Search the event log" className="pl-8 pr-8" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3" role="group" aria-label="Filter the log">
          <Chip on={kind === "all"} onClick={() => { setKind("all"); setShown(PAGE); }}>All <b>{events.length}</b></Chip>
          {(Object.keys(KIND) as EstateEvent["kind"][]).map((k) => {
            const n = events.filter((e) => e.kind === k).length;
            return <Chip key={k} on={kind === k} onClick={() => { setKind(kind === k ? "all" : k); setShown(PAGE); }}><span className={cn("size-2 rounded-full", KIND[k].dot)} aria-hidden />{KIND[k].plural} <b>{n}</b></Chip>;
          })}
          {topics.length > 0 && <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden />}
          {topics.map((t) => (
            <Chip key={t.key} on={topic === t.key} onClick={() => { setTopic(topic === t.key ? "all" : t.key); setShown(PAGE); }}>{t.label} <b>{t.n}</b></Chip>
          ))}
          {filtered && <button type="button" className="ml-auto text-sm text-primary underline-offset-2 hover:underline" onClick={() => { setKind("all"); setTopic("all"); setQ(""); }}>Clear filters</button>}
        </div>

        <div className="px-5 py-4" aria-live="polite">
          {!events.length && <p className="py-6 text-center text-muted-foreground">Nothing yet. Events appear here as soon as something happens.</p>}
          {events.length > 0 && !list.length && <p className="py-6 text-center text-muted-foreground">No events match{needle ? ` "${q.trim()}"` : " these filters"}.</p>}
          {groups.map((g) => (
            <div key={g.day} className="mb-2 last:mb-0">
              <h3 className="sticky top-0 z-[1] bg-card/95 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">{g.day}</h3>
              <ol className="relative ml-[7px] border-l pl-5">
                {g.items.map((e, i) => {
                  const k = KIND[e.kind];
                  const isNew = glow.has(e.id);
                  return (
                    <li key={e.id} data-event className={cn("relative py-2.5 rca-ts-in", isNew && "rounded-md bg-primary/5 ring-1 ring-primary/30")} style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                      <span className={cn("absolute -left-[26px] top-3.5 grid size-3 place-items-center rounded-full ring-4 ring-card", k.dot)} aria-hidden>
                        {e.kind === "fail" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-brick opacity-40 motion-reduce:hidden" />}
                      </span>
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                        <p className="min-w-0 flex-1 break-words">{e.text}</p>
                        <div className="flex shrink-0 items-center gap-2">
                          {isNew && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary-foreground rca-pop">new</span>}
                          <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", k.chip)}><k.icon className="size-3" aria-hidden />{k.label}</span>
                          <time dateTime={new Date(e.ts).toISOString()} title={new Date(e.ts).toLocaleString()} className="w-16 text-right text-xs tabular-nums text-muted-foreground">{ago(e.ts)}</time>
                        </div>
                      </div>
                      {e.mttr ? <p className="mt-0.5 text-xs text-muted-foreground">Resolved in {Math.max(1, Math.round(e.mttr / 1000))}s</p> : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>

        {list.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
            <span>Showing {visible.length} of {list.length}{filtered ? " matching" : ""} event{list.length > 1 ? "s" : ""}</span>
            {list.length > shown && <Button variant="outline" size="sm" onClick={() => setShown((s) => s + PAGE * 2)}>Show more<ChevronDown className="size-4" aria-hidden /></Button>}
          </div>
        )}
      </section>

      <details className="group border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block font-semibold">Sandbox tools</span>
            <span className="text-sm text-muted-foreground">Seed your own Google Cloud and Azure accounts, or reset the sample estate.</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="grid gap-6 border-t p-5 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Put real resources in your new accounts</h2>
            <p className="text-muted-foreground">
              This console runs on a sandbox estate. To give your new Google Cloud and Azure accounts a small sample estate,
              apply the Terraform in <code>infra/</code> with OpenTofu or Terraform, or run the seed scripts in each cloud&apos;s browser shell.
              Each has a teardown.
            </p>
            <CodeBlock code={`# Google Cloud
cd infra/gcp
tofu init && tofu apply -var project_id=YOUR_PROJECT

# Azure
cd infra/azure
tofu init && tofu apply -var subscription_id=YOUR_SUBSCRIPTION

# remove everything again
tofu destroy`} />
          </div>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Or from Cloud Shell</h2>
            <CodeBlock code={`# Google Cloud Shell
bash scripts/seed-gcp.sh up
bash scripts/seed-gcp.sh down

# Azure Cloud Shell (Bash)
bash scripts/seed-azure.sh up
bash scripts/seed-azure.sh down`} />
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <Button variant={confirm ? "destructive" : "outline"} onClick={reset}>
                {confirm ? "Yes, reset the sandbox" : "Reset the sandbox estate"}
              </Button>
              {confirm && <Button variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button>}
              <span className="text-sm text-muted-foreground">Restores the 14 starting resources and clears the log.</span>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors [&>b]:font-semibold [&>b]:tabular-nums",
        on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:border-primary/50 hover:text-primary [&>b]:text-muted-foreground")}>
      {children}
    </button>
  );
}

/* Events per hour over the last 24 hours: one series, so no legend; each bar has its own tooltip and there is a table for screen readers. */
function DayChart({ events }: { events: EstateEvent[] }) {
  // Times depend on the viewer's clock and locale, so the chart is drawn only in the browser.
  const [now, setNow] = React.useState(0);
  React.useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const HOUR = 3600000;
  const end = Math.ceil(now / HOUR) * HOUR;
  const bins = Array.from({ length: 24 }, (_, i) => {
    const from = end - (24 - i) * HOUR;
    const inBin = events.filter((e) => e.ts >= from && e.ts < from + HOUR);
    return { from, n: inBin.length, fail: inBin.filter((e) => e.kind === "fail").length };
  });
  const max = Math.max(1, ...bins.map((b) => b.n));
  const total = bins.reduce((a, b) => a + b.n, 0);
  const busiest = bins.reduce((a, b) => (b.n > a.n ? b : a), bins[0]);
  const hh = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric" });
  const [hover, setHover] = React.useState<number | null>(null);
  const [table, setTable] = React.useState(false);
  if (!now) return <section aria-label="Last 24 hours" className="h-[212px] border bg-card" />;

  return (
    <section aria-labelledby="day-h" className="border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="day-h" className="font-semibold">Last 24 hours</h2>
          <p className="text-sm text-muted-foreground">
            {total ? <><b className="font-semibold text-foreground tabular-nums">{total}</b> event{total > 1 ? "s" : ""}{busiest.n > 0 && <> · busiest hour {hh(busiest.from)} with {busiest.n}</>}</> : "No activity in the last 24 hours."}
          </p>
        </div>
        <button type="button" className="text-sm text-primary underline-offset-2 hover:underline" onClick={() => setTable((t) => !t)}>{table ? "Show as a chart" : "Show as a table"}</button>
      </div>

      {table ? (
        <div className="mt-4 max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">Hour</th><th className="py-1 font-medium">Events</th><th className="py-1 font-medium">Failures</th></tr></thead>
            <tbody>{bins.map((b) => <tr key={b.from} className="border-t"><td className="py-1">{hh(b.from)}</td><td className="py-1 tabular-nums">{b.n}</td><td className="py-1 tabular-nums">{b.fail}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative mt-4" onMouseLeave={() => setHover(null)}>
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" aria-hidden />
          <span className="pointer-events-none absolute -top-2.5 left-0 bg-card pr-1 text-[11px] tabular-nums text-muted-foreground" aria-hidden>{max}</span>
          <div className="flex h-28 items-end gap-[2px] border-b" role="img" aria-label={`Events per hour over the last 24 hours: ${total} in total.`}>
            {bins.map((b, i) => (
              <div key={b.from} className="group relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
                <div className={cn("w-full origin-bottom rounded-t-[4px] transition-[height,background-color] duration-500 rca-bar",
                  b.n ? (hover === i ? "bg-primary" : "bg-primary/70") : "bg-muted", i === 23 && b.n > 0 && "bg-primary")}
                  style={{ height: b.n ? `${Math.max(6, (b.n / max) * 100)}%` : "2px", animationDelay: `${i * 18}ms` }} />
                {hover === i && (
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md">
                    <b className="block">{hh(b.from)} – {hh(b.from + HOUR)}</b>
                    {b.n} event{b.n === 1 ? "" : "s"}{b.fail ? ` · ${b.fail} failed` : ""}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground" aria-hidden>
            <span>{hh(bins[0].from)}</span><span>{hh(bins[12].from)}</span><span>now</span>
          </div>
        </div>
      )}
    </section>
  );
}
