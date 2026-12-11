"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, CircleX, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { A2SurfaceView } from "@/components/a2ui/surface";
import { apply, getPath, setPath, type Surfaces } from "@/components/a2ui/model";
import { A2Inspector } from "@/components/a2ui-inspector";
import { CodeBlock } from "@/components/code-block";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Spec, UserAction } from "@/lib/types";

const PRESETS = [
  "A small production Postgres on Google Cloud for the orders service",
  "Two Azure VMs for a staging API in West Europe",
  "Large AKS cluster for the analytics team, production, West US 2",
  "Serverless image resizer on Cloud Run, cheap as possible",
];

const STAGES = ["Validate request", "Check regional quota", "Plan changes", "Create resource", "Configure network and tags", "Health check"];

type Turn = { role: "user" | "assistant"; content: string; note?: string; mode?: string };
type Stage = { state: "wait" | "run" | "done" | "fail"; detail: string };

export default function ProvisionPage() {
  const { health, refresh, logA2 } = useApp();
  const [text, setText] = React.useState("");
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [surfaces, setSurfaces] = React.useState<Surfaces>({});
  const [busy, setBusy] = React.useState(false);
  const [stages, setStages] = React.useState<Stage[] | null>(null);
  const [outcome, setOutcome] = React.useState<{ ok: boolean; text: string; resId?: string } | null>(null);
  const [iac, setIac] = React.useState<{ cli: string; terraform: string } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const plan = surfaces["provision"];

  const updateEstimate = React.useCallback((spec: Spec) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const e = await api.estimate(spec);
        setSurfaces((s) => {
          const sf = s["provision"];
          if (!sf) return s;
          return { ...s, provision: { ...sf, data: { ...sf.data, est: e.est, quota: e.quota, tone: e.tone } } };
        });
        setIac({ cli: e.cli, terraform: e.terraform });
      } catch {
        /* the estimate is advisory; keep the last one */
      }
    }, 250);
  }, []);

  async function send(message: string) {
    const m = message.trim();
    if (!m || busy) return;
    const history = turns.map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, { role: "user", content: m }]);
    setText("");
    setBusy(true);
    setStages(null);
    setOutcome(null);
    try {
      const r = await api.agentTurn(m, history);
      logA2("in", r.messages);
      const { surfaces: next, errors } = apply({}, r.messages);
      setSurfaces(next);
      if (errors.length) toast.error(errors.join("; "));
      setTurns((t) => [...t, { role: "assistant", content: r.say, note: r.note, mode: r.mode }]);
      const spec = getPath(next["provision"]?.data, "/spec") as Spec | undefined;
      if (spec) updateEstimate(spec);
      else setIac(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The agent did not answer");
    } finally {
      setBusy(false);
    }
  }

  function onChange(sid: string, path: string, value: unknown) {
    setSurfaces((s) => {
      const sf = s[sid];
      if (!sf) return s;
      const data = setPath(sf.data, path, value);
      if (path.startsWith("/spec")) updateEstimate(data.spec as Spec);
      return { ...s, [sid]: { ...sf, data } };
    });
  }

  async function provision(spec: Spec) {
    setBusy(true);
    setOutcome(null);
    setStages(STAGES.map(() => ({ state: "wait", detail: "" })));
    try {
      const r = await api.provision(spec, (i, state, detail) =>
        setStages((st) => st && st.map((x, j) => (j === i ? { state: state as Stage["state"], detail } : x))),
      );
      if (r.cli && r.terraform) setIac({ cli: r.cli, terraform: r.terraform });
      if (r.ok) {
        setOutcome({ ok: true, text: `${r.res?.name} is live in ${r.res?.region}.`, resId: r.res?.id });
        toast.success(`${r.res?.name} provisioned`);
        setSurfaces({});
      } else {
        setOutcome({ ok: false, text: (r.errors ?? []).join(" "), resId: r.quota ? r.res?.id : undefined });
      }
      await refresh();
    } catch (e) {
      setOutcome({ ok: false, text: e instanceof Error ? e.message : "Provisioning failed" });
    } finally {
      setBusy(false);
    }
  }

  function onAction(a: UserAction) {
    logA2("out", [{ userAction: a }]);
    if (a.name === "provision") provision((a.context.spec ?? getPath(plan?.data, "/spec")) as Spec);
    else if (a.name === "cancel") {
      setSurfaces({});
      setIac(null);
    } else if (a.name === "ask") send(String(a.context.question ?? ""));
  }

  return (
    <div className="space-y-8">
      <section className="max-w-3xl space-y-3">
        <p className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Provision · live agent</p>
        <h1 className="text-3xl font-extrabold tracking-tight text-balance sm:text-5xl">Say what you need. The agent drafts the plan.</h1>
        <p className="text-muted-foreground">
          {health?.claude
            ? `Claude (${health.model}, through Google ADK) answers in A2UI: an editable plan you can change before anything is created.`
            : "Claude isn't configured on the server, so a local rule-based planner builds the same A2UI plan. Set ANTHROPIC_API_KEY on the API to go live."}
        </p>
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section aria-label="Conversation" className="space-y-4">
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="space-y-2">
            <label htmlFor="ask" className="text-sm font-semibold">What should we build?</label>
            <Textarea id="ask" value={text} onChange={(e) => setText(e.target.value)} rows={3}
              placeholder="e.g. A Redis-backed API on Cloud Run in europe-west1 for staging"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} />
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={busy || !text.trim()}>
                {busy && <Loader2 className="animate-spin" />} Draft a plan
              </Button>
              <span className="text-xs text-muted-foreground">Enter sends · Shift+Enter for a new line</span>
            </div>
          </form>
          {!turns.length && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Or start from one of these:</p>
              <div className="flex flex-col items-start gap-2">
                {PRESETS.map((p) => (
                  <Button key={p} variant="outline" size="sm" className="h-auto py-1.5 text-left whitespace-normal" onClick={() => send(p)} disabled={busy}>{p}</Button>
                ))}
              </div>
            </div>
          )}
          <ol className="space-y-3" aria-live="polite">
            {turns.map((t, i) => (
              <li key={i} className={cn("border-l-4 px-3 py-2 text-sm", t.role === "user" ? "border-foreground bg-card" : "border-muted-foreground/40")}>
                <span className="mb-0.5 block text-xs font-semibold text-muted-foreground">
                  {t.role === "user" ? "You" : t.mode === "claude" ? "Claude" : "Local planner"}
                </span>
                {t.content}
                {t.note && <span className="mt-1 block text-xs text-muted-foreground">{t.note}</span>}
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Plan" className="space-y-6">
          {plan?.root ? (
            <A2SurfaceView surface={plan} busy={busy} onAction={onAction} onChange={onChange} />
          ) : !stages ? (
            <div className="grid min-h-64 place-items-center border border-dashed p-8 text-center text-muted-foreground">
              The plan appears here, rendered from the agent&apos;s A2UI messages.
            </div>
          ) : null}

          {stages && (
            <div className="space-y-3 border bg-card p-4">
              <h2 className="font-bold">Pipeline</h2>
              <ol className="space-y-2">
                {stages.map((s, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center" aria-hidden>
                      {s.state === "done" ? <Check className="size-4" /> : s.state === "fail" ? <CircleX className="size-4 text-brick" /> : s.state === "run" ? <Loader2 className="size-4 animate-spin" /> : <span className="size-2 rounded-full bg-muted-foreground/40" />}
                    </span>
                    <span>
                      <span className={cn("font-medium", s.state === "wait" && "text-muted-foreground")}>{STAGES[i]}</span>
                      {s.detail && <span className={cn("block text-muted-foreground", s.state === "fail" && "text-brick")}>{s.detail}</span>}
                    </span>
                  </li>
                ))}
              </ol>
              {outcome && (
                <div className={cn("flex flex-wrap items-center justify-between gap-3 border-l-4 p-3 text-sm", outcome.ok ? "border-foreground" : "border-brick bg-brick/10")}>
                  <span>{outcome.text}</span>
                  {outcome.ok ? (
                    <Button size="sm" variant="outline" render={<Link href="/" />} nativeButton={false}>See it on the estate</Button>
                  ) : outcome.resId ? (
                    <Button size="sm" render={<Link href={`/troubleshoot?res=${encodeURIComponent(outcome.resId)}`} />} nativeButton={false}>Troubleshoot the quota</Button>
                  ) : null}
                </div>
              )}
            </div>
          )}

          <Tabs defaultValue="cli">
            <TabsList>
              <TabsTrigger value="cli">CLI</TabsTrigger>
              <TabsTrigger value="tf">Terraform / OpenTofu</TabsTrigger>
              <TabsTrigger value="a2ui">A2UI stream</TabsTrigger>
            </TabsList>
            <TabsContent value="cli">{iac ? <CodeBlock code={iac.cli} /> : <p className="text-sm text-muted-foreground">The equivalent gcloud or az commands appear once there is a plan.</p>}</TabsContent>
            <TabsContent value="tf">{iac ? <CodeBlock code={iac.terraform} /> : <p className="text-sm text-muted-foreground">Terraform for the plan appears here.</p>}</TabsContent>
            <TabsContent value="a2ui"><A2Inspector /></TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  );
}
