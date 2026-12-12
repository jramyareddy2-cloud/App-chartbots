"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, CircleCheckBig, ClipboardCheck, FileText, ListChecks, Loader2, Search, Stethoscope } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { A2SurfaceView } from "@/components/a2ui/surface";
import { apply, setPath, type Surfaces } from "@/components/a2ui/model";
import { A2Inspector } from "@/components/a2ui-inspector";
import { StatusPill } from "@/components/status-pill";
import { FlowSteps, PageBanner } from "@/components/page-banner";
import { Button } from "@/components/ui/button";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { CLOUD_LABEL } from "@/lib/estate";
import { cn } from "@/lib/utils";
import type { RunbookState, UserAction } from "@/lib/types";

function Troubleshoot() {
  const { resources, events, catalog, health, refresh, logA2 } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const [state, setState] = React.useState<RunbookState | null>(null);
  const [surfaces, setSurfaces] = React.useState<Surfaces>({});
  const [busy, setBusy] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [sevF, setSevF] = React.useState<string>("all");
  const [libOpen, setLibOpen] = React.useState(false);
  const [libQ, setLibQ] = React.useState("");
  const [now, setNow] = React.useState(() => Date.now());
  const started = React.useRef<string | null>(null);

  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const incidents = resources.filter((r) => r.incident).sort((a, b) => (a.incident!.opened - b.incident!.opened));
  const runbooks = catalog?.runbooks ?? {};

  const start = React.useCallback(async (resId: string) => {
    setBusy(true);
    try {
      const r = await api.runbookStart(resId);
      logA2("in", r.messages);
      setState(r.state);
      setSurfaces(apply({}, r.messages).surfaces);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start the runbook");
    } finally {
      setBusy(false);
    }
  }, [logA2]);

  React.useEffect(() => {
    const id = params.get("res");
    if (id && started.current !== id && resources.some((r) => r.id === id && r.incident)) {
      started.current = id;
      start(id);
    }
  }, [params, resources, start]);

  async function onAction(a: UserAction) {
    logA2("out", [{ userAction: a }]);
    if (a.name === "dismiss") {
      setSurfaces(({ diagnose: _d, ...rest }) => { void _d; return rest; });
      return;
    }
    if (!state) return;
    if (a.name === "close") {
      setState(null);
      setSurfaces({});
      router.replace("/troubleshoot");
      await refresh();
      return;
    }
    setBusy(true);
    try {
      if (a.name === "escalate") {
        const r = await api.diagnose(state);
        logA2("in", r.messages);
        setSurfaces((s) => apply(s, r.messages).surfaces);
        return;
      }
      const r = await api.runbookAct(state, a);
      logA2("in", r.messages);
      if (r.error) toast.error(r.error);
      setState(r.state);
      setSurfaces((s) => {
        const { runbook: _old, ...rest } = s;
        void _old;
        return apply(rest, r.messages).surfaces;
      });
      if (r.state.done) await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The step failed");
    } finally {
      setBusy(false);
    }
  }

  function onChange(sid: string, path: string, value: unknown) {
    setSurfaces((s) => (s[sid] ? { ...s, [sid]: { ...s[sid], data: setPath(s[sid].data, path, value) } } : s));
  }

  const active = state ? resources.find((r) => r.id === state.res_id) : null;
  const sevOf = (r: (typeof incidents)[number]) => runbooks[r.incident!.rb]?.sev ?? "SEV3";
  const sev1 = incidents.filter((r) => sevOf(r) === "SEV1").length;
  const urgent = [...incidents].sort((a, b) => sevOf(a).localeCompare(sevOf(b)) || a.incident!.opened - b.incident!.opened)[0];
  const fixes = events.filter((e) => e.mttr);
  const mttr = fixes.length ? dur(fixes.reduce((a, e) => a + (e.mttr ?? 0), 0) / fixes.length) : null;
  const pick = (id: string) => { started.current = id; router.replace(`/troubleshoot?res=${encodeURIComponent(id)}`); start(id); };
  const ql = q.trim().toLowerCase();
  const shown = incidents.filter((r) => {
    if (sevF !== "all" && sevOf(r) !== sevF) return false;
    if (!ql) return true;
    const rb = runbooks[r.incident!.rb];
    return [rb?.title, r.name, r.label, r.region, CLOUD_LABEL[r.cloud]].some((s) => s?.toLowerCase().includes(ql));
  });
  const sevCount = (s: string) => incidents.filter((r) => sevOf(r) === s).length;
  const activeRb = state ? runbooks[state.rb] : undefined;
  const libQl = libQ.trim().toLowerCase();
  const lib = Object.entries(runbooks).filter(([, rb]) => !libQl || [rb.title, rb.sev, ...rb.kinds, ...rb.steps].some((s) => s.toLowerCase().includes(libQl)));

  return (
    <div className="space-y-8">
      <PageBanner eyebrow="Troubleshoot · scripted runbooks" icon={Stethoscope}
        title={incidents.length ? `${incidents.length} incident${incidents.length > 1 ? "s" : ""} waiting` : "No open incidents"}
        text={<>Each runbook runs the same checks in the same order every time, driven by a LangGraph state machine. You choose the fix; Claude can give a second opinion{health?.claude ? "" : " once ANTHROPIC_API_KEY is set"}.</>}
        stats={[
          { label: "Open incidents", value: incidents.length, tone: incidents.length ? "warn" : "ok" },
          { label: "SEV1", value: sev1, tone: sev1 ? "bad" : "ok" },
          { label: "Runbooks", value: Object.keys(runbooks).length },
          { label: fixes.length ? "Resolved · avg time" : "Resolved", value: fixes.length ? `${fixes.length} · ${mttr}` : "0", tone: fixes.length ? "ok" : undefined },
        ]} />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <aside className="min-w-0 space-y-3" aria-labelledby="inc-h">
          <h2 id="inc-h" className="flex items-center justify-between text-lg font-semibold">
            Open incidents
            {incidents.length > 0 && <span className="text-xs font-normal text-muted-foreground">{shown.length} of {incidents.length}</span>}
          </h2>
          {incidents.length ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input id="inc-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search incidents"
                  aria-label="Search incidents"
                  className="h-9 w-full rounded-md border bg-card pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by severity">
                {["all", ...Array.from(new Set(incidents.map(sevOf))).sort()].map((s) => (
                  <button key={s} type="button" aria-pressed={sevF === s} onClick={() => setSevF(s)}
                    className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                      sevF === s ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary")}>
                    {s === "all" ? "All" : s} <span className="opacity-70">{s === "all" ? incidents.length : sevCount(s)}</span>
                  </button>
                ))}
              </div>
              {shown.length ? (
                <ul className="space-y-2">
                  {shown.map((r, idx) => {
                    const rb = runbooks[r.incident!.rb];
                    const on = state?.res_id === r.id;
                    const sev = sevOf(r);
                    return (
                      <li key={r.id} className="rca-ts-in" style={{ animationDelay: `${idx * 60}ms` }}>
                        <button type="button" disabled={busy} onClick={() => pick(r.id)}
                          aria-current={on || undefined}
                          className={cn("w-full space-y-1 border bg-card p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md", on && "border-primary ring-1 ring-primary", r.status === "failing" || r.status === "failed" ? "border-l-4 border-l-brick" : "border-l-4 border-l-ochre")}>
                          <span className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{rb?.title ?? r.incident!.rb}</span>
                            <span className={cn("flex items-center gap-1.5 text-xs font-bold", sev === "SEV1" && "text-brick")}>
                              {sev === "SEV1" && <span className="rca-sev-dot" aria-hidden />}{sev}
                            </span>
                          </span>
                          <span className="block text-sm text-muted-foreground">{r.name} · {CLOUD_LABEL[r.cloud]} · open {dur(now - r.incident!.opened)}</span>
                          {on && <span className="block text-xs font-medium text-primary">{state?.done ? "Resolved" : "Runbook in progress"}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="border border-dashed p-4 text-center text-sm text-muted-foreground">Nothing matches. <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => { setQ(""); setSevF("all"); }}>Clear filters</button></p>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Everything is healthy. Open a resource on the Estate page and inject a fault to practise.</p>
          )}
        </aside>

        <section aria-label="Runbook" className="min-w-0 space-y-6">
          {busy && !surfaces.runbook && <p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Starting the runbook…</p>}
          {active && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">{active.name}</span>
              <StatusPill status={active.status} />
              <span className="text-muted-foreground">{active.label} · {active.region}</span>
            </div>
          )}
          {state && activeRb && <RunbookProgress state={state} steps={activeRb.steps} busy={busy} now={now} />}
          {state?.done && <Resolved took={now - state.started} />}
          {surfaces.runbook?.root ? (
            <div key={`${state?.i}-${state?.ran}-${state?.done}`} className="rca-ts-in">
              <A2SurfaceView surface={surfaces.runbook} busy={busy} onAction={onAction} onChange={onChange} />
            </div>
          ) : !busy ? (
            <div className="border bg-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Stethoscope className="size-5" /></span>
                  <div>
                    <h2 className="text-lg font-semibold">Pick an incident to run its runbook</h2>
                    <p className="text-sm text-muted-foreground">Or start with the most urgent one.</p>
                  </div>
                </div>
                {urgent && (
                  <Button onClick={() => pick(urgent.id)}>
                    Start: {runbooks[urgent.incident!.rb]?.title ?? urgent.name} ({sevOf(urgent)})<ArrowRight />
                  </Button>
                )}
              </div>
              <FlowSteps className="mt-6" steps={[
                { icon: Search, title: "Confirm the symptom", text: "Reads metrics and logs to prove the alert is real." },
                { icon: ListChecks, title: "Collect evidence", text: "Runs the same checks every time and shows each command and output." },
                { icon: ClipboardCheck, title: "Choose a fix", text: "Two or more options with their trade-offs. Nothing runs until you pick." },
                { icon: CircleCheckBig, title: "Verify and write up", text: "Checks the fix worked, closes the incident and drafts a postmortem." },
              ]} />
              <p className="mt-6 flex items-center gap-2 border-t pt-4 text-sm text-muted-foreground">
                <FileText className="size-4" aria-hidden /> Postmortems land on the Activity page.
              </p>
            </div>
          ) : null}
          {surfaces.diagnose?.root && (
            <div className="border-l-4 border-primary pl-4">
              <A2SurfaceView surface={surfaces.diagnose} busy={busy} onAction={onAction} onChange={onChange} />
            </div>
          )}

          <Tabs defaultValue="lib">
            <TabsList>
              <TabsTrigger value="lib">Runbook library</TabsTrigger>
              <TabsTrigger value="a2ui">A2UI stream</TabsTrigger>
            </TabsList>
            <TabsContent value="lib" className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input id="lib-q" type="search" value={libQ} onChange={(e) => setLibQ(e.target.value)} placeholder={`Search ${Object.keys(runbooks).length} runbooks`}
                  aria-label="Search runbooks"
                  className="h-9 w-full rounded-md border bg-card pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
              </div>
              <ul className="grid gap-2 sm:grid-cols-2">
                {(libOpen || libQl ? lib : lib.slice(0, 4)).map(([id, rb]) => (
                  <li key={id}>
                    <details className="group border bg-card p-3 text-sm transition-colors hover:border-primary">
                      <summary className="cursor-pointer list-none">
                        <span className="flex justify-between gap-2"><b>{rb.title}</b><span className="text-xs font-bold">{rb.sev}</span></span>
                        <span className="block text-muted-foreground">{rb.cloud === "any" ? "Both clouds" : CLOUD_LABEL[rb.cloud]} · {rb.kinds.join(", ")} · {rb.steps.length} steps <span className="text-primary group-open:hidden">· show</span></span>
                      </summary>
                      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-muted-foreground">{rb.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                    </details>
                  </li>
                ))}
              </ul>
              {!lib.length && <p className="text-sm text-muted-foreground">No runbook matches “{libQ}”.</p>}
              {!libQl && lib.length > 4 && (
                <button type="button" onClick={() => setLibOpen((o) => !o)} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
                  {libOpen ? "Show fewer" : `Show all ${lib.length} runbooks`}
                </button>
              )}
            </TabsContent>
            <TabsContent value="a2ui"><A2Inspector /></TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  );
}

function dur(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/* Stepper above the active runbook: progress bar, elapsed clock and one dot per runbook step. */
function RunbookProgress({ state, steps, busy, now }: { state: RunbookState; steps: string[]; busy: boolean; now: number }) {
  const total = steps.length;
  const doneCount = state.done ? total : Math.min(total, state.i + (state.ran ? 1 : 0));
  const pct = Math.round((doneCount / Math.max(1, total)) * 100);
  const current = Math.min(state.i, total - 1);
  return (
    <div className="space-y-3 border bg-card p-4" aria-label="Runbook progress">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">
          {state.done ? "All steps complete" : <>Step {current + 1} of {total}: {steps[current]}</>}
          {busy && !state.done && <Loader2 className="ml-2 inline size-4 animate-spin text-primary" aria-label="Working" />}
        </span>
        <span className="flex items-center gap-3 text-muted-foreground">
          <span className="tabular-nums" aria-label="Elapsed time">⏱ {dur(now - state.started)}</span>
          <span className="font-semibold tabular-nums text-foreground">{pct}%</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-gradient-to-r from-primary to-cyan-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const done = state.done || i < state.i || (i === state.i && state.ran);
          const on = !state.done && i === state.i;
          return (
            <li key={s} className="min-w-0 text-center">
              <span className={cn("mx-auto grid size-7 place-items-center rounded-full border-2 text-xs font-bold transition-colors duration-500",
                done ? "border-emerald-600 bg-emerald-600 text-white" : on ? "rca-step-on border-primary bg-primary/10 text-primary" : "border-muted-foreground/30 text-muted-foreground")}>
                {done ? <CircleCheckBig className="size-4" aria-hidden /> : i + 1}
              </span>
              <span className={cn("mt-1 block truncate text-[11px] leading-tight", on ? "font-semibold text-foreground" : "text-muted-foreground")} title={s}>{s}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Resolved({ took }: { took: number }) {
  const dots = React.useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    return { dx: `${Math.cos(a) * 70}px`, dy: `${Math.sin(a) * 40}px`, c: ["#2563eb", "#06b6d4", "#10b981", "#f59e0b"][i % 4] };
  }), []);
  return (
    <div className="rca-ts-in relative flex items-center gap-3 overflow-hidden border border-emerald-600/40 bg-emerald-50 p-4 text-sm dark:bg-emerald-950/30" role="status">
      <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
        <CircleCheckBig className="size-5" aria-hidden />
        {dots.map((d, i) => (
          <span key={i} className="rca-tour-burst absolute size-1.5 rounded-full" aria-hidden
            style={{ background: d.c, ["--dx" as string]: d.dx, ["--dy" as string]: d.dy, animationDelay: `${i * 20}ms` }} />
        ))}
      </span>
      <span>
        <b className="block text-emerald-800 dark:text-emerald-300">Incident resolved in {dur(took)}</b>
        <span className="text-muted-foreground">The fix is verified and the postmortem is on the Activity page.</span>
      </span>
    </div>
  );
}

export default function TroubleshootPage() {
  return (
    <React.Suspense fallback={null}>
      <Troubleshoot />
    </React.Suspense>
  );
}
