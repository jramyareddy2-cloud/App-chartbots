"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Check, CircleHelp, CircleX, ClipboardCheck, FileCode2, Loader2, MessageSquareText, OctagonX, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { A2SurfaceView } from "@/components/a2ui/surface";
import { apply, getPath, setPath, type Surfaces } from "@/components/a2ui/model";
import { A2Inspector } from "@/components/a2ui-inspector";
import { CodeBlock } from "@/components/code-block";
import { FlowSteps } from "@/components/page-banner";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { CLOUD_LABEL, money } from "@/lib/estate";
import { cn } from "@/lib/utils";
import type { Cloud, Spec, Target, TargetInfo, TargetPlan, UserAction } from "@/lib/types";

const PRESETS: Record<"demo" | Cloud, string[]> = {
  demo: [
    "A small production Postgres on Google Cloud for the orders service",
    "Two Azure VMs for a staging API in West Europe",
    "Large AKS cluster for the analytics team, production, West US 2",
    "Serverless image resizer on Cloud Run, cheap as possible",
  ],
  gcp: ["A small Cloud Storage bucket for backups", "The cheapest Cloud Run service for a test API", "A small Postgres database for staging"],
  azure: ["A storage account for logs, cheapest option", "A small Linux VM for a jump box", "A small web app for a demo"],
};

const STAGES = ["Validate request", "Check regional quota", "Plan changes", "Create resource", "Configure network and tags", "Health check"];

type Turn = { role: "user" | "assistant"; content: string; note?: string; mode?: string };
type Stage = { state: "wait" | "run" | "done" | "fail"; detail: string };

const tkey = (t: Target | null) => (t ? `${t.cloud}:${t.id}` : "demo");

function parseTarget(v: string | null): Target | null {
  if (!v || v === "demo") return null;
  const i = v.indexOf(":");
  const cloud = v.slice(0, i), id = v.slice(i + 1);
  return (cloud === "gcp" || cloud === "azure") && id ? { cloud, id } : null;
}

/* ------------------------------------------------------------------ target picker */

function TargetPicker({ target, onChange, disabled }: { target: Target | null; onChange: (t: Target | null) => void; disabled: boolean }) {
  const { operatorToken, setOperatorToken } = useApp();
  const [list, setList] = React.useState<TargetInfo[]>([]);
  const [canList, setCanList] = React.useState<Record<string, boolean>>({});
  const [authorized, setAuthorized] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  const [pass, setPass] = React.useState("");
  const [manualCloud, setManualCloud] = React.useState<Cloud>("gcp");
  const [manualId, setManualId] = React.useState("");

  const load = React.useCallback(async (token: string) => {
    setLoading(true);
    try {
      const r = await api.targets(token || undefined);
      setList(r.targets); setCanList(r.can_list); setAuthorized(r.authorized); setErrors(r.errors);
      if (token && r.authorized) setOperatorToken(token);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not list projects");
    } finally {
      setLoading(false);
    }
  }, [setOperatorToken]);

  React.useEffect(() => { load(operatorToken); }, [load, operatorToken]);

  const anyLive = canList.gcp || canList.azure;
  const known = target && list.some((t) => tkey(t) === tkey(target));
  const option = (key: string, on: boolean, title: React.ReactNode, sub: React.ReactNode, pick: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={pick}
      className={cn("w-full border bg-card px-3 py-2 text-left text-sm hover:border-primary disabled:opacity-60", on && "border-primary ring-1 ring-primary")}>
      <span className="block font-semibold">{title}</span>
      <span className="block text-muted-foreground">{sub}</span>
    </button>
  );

  return (
    <section aria-labelledby="target-h" className="space-y-3 border bg-background/60 p-4">
      <h2 id="target-h" className="text-sm font-semibold">Target project</h2>
      <div role="radiogroup" aria-labelledby="target-h" className="space-y-2">
        {option("demo", !target, "Sample estate (Lumen Retail)", "Demo data. Provision runs the simulated pipeline.", () => onChange(null))}
        {list.map((t) => option(tkey(t), tkey(t) === tkey(target), <>{t.label} <span className="font-normal text-muted-foreground">· {CLOUD_LABEL[t.cloud]}{t.managed ? " · made by R-Cloud-AI" : ""}</span></>,
          `${t.detail}. Plan only: writes Terraform, creates nothing.`, () => onChange({ cloud: t.cloud, id: t.id })))}
        {target && !known && option(tkey(target), true, <>{target.id} <span className="font-normal text-muted-foreground">· {CLOUD_LABEL[target.cloud]}</span></>,
          "Entered by hand. Plan only: writes Terraform, creates nothing.", () => {})}
      </div>

      {anyLive && !authorized && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); load(pass); }}>
          <div className="min-w-48 flex-1 space-y-1">
            <label htmlFor="tpass" className="text-xs font-semibold">Operator passcode, to list your real projects</label>
            <Input id="tpass" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} disabled={disabled} />
          </div>
          <Button type="submit" variant="outline" disabled={disabled || !pass || loading}>{loading && <Loader2 className="animate-spin" />} List projects</Button>
        </form>
      )}
      {!anyLive && (
        <p className="text-xs text-muted-foreground">
          Listing your real projects needs Google Cloud or Azure credentials on the server (see the README). You can still type a project below; readiness then shows what to check.
        </p>
      )}
      {Object.entries(errors).map(([c, m]) => <p key={c} className="text-xs text-brick">{CLOUD_LABEL[c as Cloud]}: {m}</p>)}

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Type a project ID or resource group</summary>
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (manualId.trim()) onChange({ cloud: manualCloud, id: manualId.trim() }); }}>
          <div className="flex gap-1">
            {(["gcp", "azure"] as Cloud[]).map((c) => (
              <button key={c} type="button" aria-pressed={manualCloud === c} onClick={() => setManualCloud(c)} disabled={disabled}
                className={cn("rounded-md border px-2.5 py-1.5 text-xs", manualCloud === c ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                {CLOUD_LABEL[c]}
              </button>
            ))}
          </div>
          <Input aria-label="Project ID or resource group" className="min-w-40 flex-1" value={manualId} onChange={(e) => setManualId(e.target.value)}
            placeholder={manualCloud === "gcp" ? "my-project-id" : "rg-my-group"} disabled={disabled} />
          <Button type="submit" variant="outline" size="sm" disabled={disabled || !manualId.trim()}>Use</Button>
        </form>
      </details>
    </section>
  );
}

/* ------------------------------------------------------------------ readiness result for a real target */

function ReadinessView({ plan }: { plan: TargetPlan }) {
  const icon = { pass: <Check className="size-4" />, fail: <CircleX className="size-4 text-brick" />, unknown: <CircleHelp className="size-4 text-muted-foreground" /> };
  return (
    <div className="space-y-3 border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">Readiness for {plan.target.id}</h2>
        <span className="text-sm text-muted-foreground">
          {plan.live ? (plan.ready ? "Ready to apply" : `${plan.blockers} blocker${plan.blockers === 1 ? "" : "s"}`) : "Not checked live"} · about {money(plan.monthly)}/mo if applied
        </span>
      </div>
      <ul className="space-y-2">
        {plan.checks.map((c) => (
          <li key={c.label} className="flex gap-3 text-sm">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center" aria-hidden>{icon[c.status]}</span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{c.label}</span>
              <span className={cn("block text-muted-foreground", c.status === "fail" && "text-brick")}>{c.detail}</span>
              {c.fix && <code className="mt-1 block overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs whitespace-pre">{c.fix}</code>}
            </span>
          </li>
        ))}
      </ul>
      {!plan.live && <p className="text-xs text-muted-foreground">Live checks need cloud credentials and the operator passcode. Run the commands above to check by hand.</p>}
      <div className="flex items-start gap-3 bg-ink p-3 text-slate-100">
        <OctagonX className="mt-0.5 size-5 shrink-0 text-brick" aria-hidden />
        <p className="text-sm"><b>STOP.</b> {plan.stop}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ main */

export function AddResource() {
  const { health, refresh, logA2, operatorToken } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const target = React.useMemo(() => parseTarget(params.get("target")), [params]);
  const [text, setText] = React.useState("");
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [surfaces, setSurfaces] = React.useState<Surfaces>({});
  const [busy, setBusy] = React.useState(false);
  const [stages, setStages] = React.useState<Stage[] | null>(null);
  const [outcome, setOutcome] = React.useState<{ ok: boolean; text: string; resId?: string } | null>(null);
  const [tplan, setTplan] = React.useState<TargetPlan | null>(null);
  const [iac, setIac] = React.useState<{ cli: string; terraform: string } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const plan = surfaces["provision"];

  const reset = () => { setTurns([]); setSurfaces({}); setStages(null); setOutcome(null); setTplan(null); setIac(null); };
  const chooseTarget = (t: Target | null) => {
    if (tkey(t) === tkey(target)) return;
    reset();
    router.replace(`/provision?mode=resource${t ? `&target=${t.cloud}:${encodeURIComponent(t.id)}` : ""}`, { scroll: false });
  };

  const updateEstimate = React.useCallback((spec: Spec) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const e = await api.estimate(spec, target);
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
  }, [target]);

  async function send(message: string) {
    const m = message.trim();
    if (!m || busy) return;
    const history = turns.map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, { role: "user", content: m }]);
    setText("");
    setBusy(true);
    setStages(null);
    setOutcome(null);
    setTplan(null);
    try {
      const r = await api.agentTurn(m, history, target);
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

  async function writePlan(spec: Spec) {
    if (!target) return;
    setBusy(true);
    try {
      const r = await api.targetPlan(spec, target, operatorToken || undefined);
      setTplan(r);
      setIac({ cli: r.cli, terraform: r.terraform });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not write the plan");
    } finally {
      setBusy(false);
    }
  }

  function onAction(a: UserAction) {
    logA2("out", [{ userAction: a }]);
    const spec = (a.context.spec ?? getPath(plan?.data, "/spec")) as Spec;
    if (a.name === "provision") {
      if (target) writePlan(spec);
      else provision(spec);
    }
    else if (a.name === "cancel") {
      setSurfaces({});
      setIac(null);
      setTplan(null);
    } else if (a.name === "ask") send(String(a.context.question ?? ""));
  }

  const who = health?.claude ? `Claude (${health.model}, through Google ADK)` : "A local rule-based planner (Claude isn't configured)";
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-muted-foreground">
        Describe a resource in plain English. {who} answers in A2UI with an editable plan.{" "}
        {target
          ? <>For your real {target.cloud === "gcp" ? "project" : "resource group"} <b className="text-foreground">{target.id}</b>, the plan ends with readiness checks and Terraform, then stops: nothing is created.</>
          : "On the sample estate, Provision runs a simulated pipeline; your real accounts are not touched."}
      </p>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section aria-label="Conversation" className="space-y-4">
          <TargetPicker target={target} onChange={chooseTarget} disabled={busy} />
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="space-y-2">
            <label htmlFor="ask" className="text-sm font-semibold">What should we build{target ? ` in ${target.id}` : ""}?</label>
            <Textarea id="ask" value={text} onChange={(e) => setText(e.target.value)} rows={3}
              placeholder={target ? `e.g. ${PRESETS[target.cloud][0]}` : "e.g. A Redis-backed API on Cloud Run in europe-west1 for staging"}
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
                {PRESETS[target ? target.cloud : "demo"].map((p) => (
                  <Button key={p} variant="outline" size="sm" className="h-auto py-1.5 text-left whitespace-normal" onClick={() => send(p)} disabled={busy}>{p}</Button>
                ))}
              </div>
            </div>
          )}
          <ol className="space-y-3" aria-live="polite">
            {turns.map((t, i) => (
              <li key={i} className={cn("border-l-4 px-3 py-2 text-sm", t.role === "user" ? "border-primary bg-card" : "border-muted-foreground/40")}>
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
          ) : !stages && !tplan ? (
            <div className="border bg-card p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Sparkles className="size-5" /></span>
                <div>
                  <h2 className="text-lg font-semibold">Your plan will appear here</h2>
                  <p className="text-sm text-muted-foreground">Claude answers in A2UI, so the plan arrives as a form you can edit, not a wall of text.</p>
                </div>
              </div>
              <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <FlowSteps steps={[
                  { icon: MessageSquareText, title: "Describe it", text: "Plain English: what, where, how big, which environment." },
                  { icon: Sparkles, title: "Claude drafts a plan", text: "Cloud, type, region, size and count, with cost and quota checked." },
                  { icon: ClipboardCheck, title: "Review and edit", text: "Change any field; the estimate updates as you go." },
                  { icon: FileCode2, title: "Provision or write Terraform", text: "Sample estate: a 6-stage pipeline. Real project: Terraform, then STOP." },
                ]} />
                <div className="hidden space-y-3 rounded-xl border bg-muted/40 p-4 lg:block" aria-hidden>
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Plan preview</p>
                  {["w-2/3", "w-1/2", "w-3/4", "w-2/5"].map((w, i) => (
                    <div key={i} className="space-y-1.5">
                      <div className="h-2.5 w-16 animate-pulse rounded bg-muted-foreground/15" />
                      <div className={cn("h-8 animate-pulse rounded-md border bg-card", w)} style={{ animationDelay: `${i * 150}ms` }} />
                    </div>
                  ))}
                  <div className="flex gap-2 pt-2">
                    <div className="h-8 w-24 animate-pulse rounded-md bg-primary/25" />
                    <div className="h-8 w-20 animate-pulse rounded-md border bg-card" />
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {tplan && <ReadinessView plan={tplan} />}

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
                <div className={cn("flex flex-wrap items-center justify-between gap-3 border-l-4 p-3 text-sm", outcome.ok ? "border-success bg-success/10" : "border-brick bg-brick/10")}>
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

          <Tabs defaultValue={target ? "tf" : "cli"} key={tkey(target)}>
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
