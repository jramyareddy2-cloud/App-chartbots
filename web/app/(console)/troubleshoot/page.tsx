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
import { CLOUD_LABEL, ago } from "@/lib/estate";
import { cn } from "@/lib/utils";
import type { RunbookState, UserAction } from "@/lib/types";

function Troubleshoot() {
  const { resources, events, catalog, health, refresh, logA2 } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const [state, setState] = React.useState<RunbookState | null>(null);
  const [surfaces, setSurfaces] = React.useState<Surfaces>({});
  const [busy, setBusy] = React.useState(false);
  const started = React.useRef<string | null>(null);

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
  const mttr = fixes.length ? Math.round(fixes.reduce((a, e) => a + (e.mttr ?? 0), 0) / fixes.length / 60000) : null;
  const pick = (id: string) => { started.current = id; router.replace(`/troubleshoot?res=${encodeURIComponent(id)}`); start(id); };

  return (
    <div className="space-y-8">
      <PageBanner eyebrow="Troubleshoot · scripted runbooks" icon={Stethoscope}
        title={incidents.length ? `${incidents.length} incident${incidents.length > 1 ? "s" : ""} waiting` : "No open incidents"}
        text={<>Each runbook runs the same checks in the same order every time, driven by a LangGraph state machine. You choose the fix; Claude can give a second opinion{health?.claude ? "" : " once ANTHROPIC_API_KEY is set"}.</>}
        stats={[
          { label: "Open incidents", value: incidents.length, tone: incidents.length ? "warn" : "ok" },
          { label: "SEV1", value: sev1, tone: sev1 ? "bad" : "ok" },
          { label: "Runbooks", value: Object.keys(runbooks).length },
          { label: fixes.length ? "Resolved · avg time" : "Resolved", value: fixes.length ? `${fixes.length} · ${mttr} min` : "0", tone: fixes.length ? "ok" : undefined },
        ]} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <aside className="space-y-3" aria-labelledby="inc-h">
          <h2 id="inc-h" className="text-lg font-semibold">Open incidents</h2>
          {incidents.length ? (
            <ul className="space-y-2">
              {incidents.map((r) => {
                const rb = runbooks[r.incident!.rb];
                const on = state?.res_id === r.id;
                return (
                  <li key={r.id}>
                    <button type="button" disabled={busy} onClick={() => pick(r.id)}
                      aria-current={on || undefined}
                      className={cn("w-full space-y-1 border bg-card p-3 text-left hover:border-primary", on && "border-primary ring-1 ring-primary", r.status === "failing" || r.status === "failed" ? "border-l-4 border-l-brick" : "border-l-4 border-l-ochre")}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{rb?.title ?? r.incident!.rb}</span>
                        <span className="text-xs font-bold">{rb?.sev}</span>
                      </span>
                      <span className="block text-sm text-muted-foreground">{r.name} · {CLOUD_LABEL[r.cloud]} · opened {ago(r.incident!.opened)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Everything is healthy. Open a resource on the Estate page and inject a fault to practise.</p>
          )}
        </aside>

        <section aria-label="Runbook" className="space-y-6">
          {busy && !surfaces.runbook && <p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Starting the runbook…</p>}
          {active && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">{active.name}</span>
              <StatusPill status={active.status} />
              <span className="text-muted-foreground">{active.label} · {active.region}</span>
            </div>
          )}
          {surfaces.runbook?.root ? (
            <A2SurfaceView surface={surfaces.runbook} busy={busy} onAction={onAction} onChange={onChange} />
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
            <TabsContent value="lib">
              <ul className="grid gap-2 sm:grid-cols-2">
                {Object.entries(runbooks).map(([id, rb]) => (
                  <li key={id} className="border bg-card p-3 text-sm">
                    <span className="flex justify-between gap-2"><b>{rb.title}</b><span className="text-xs font-bold">{rb.sev}</span></span>
                    <span className="block text-muted-foreground">{rb.cloud === "any" ? "Both clouds" : CLOUD_LABEL[rb.cloud]} · {rb.kinds.join(", ")}</span>
                    <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-muted-foreground">{rb.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                  </li>
                ))}
              </ul>
            </TabsContent>
            <TabsContent value="a2ui"><A2Inspector /></TabsContent>
          </Tabs>
        </section>
      </div>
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
