"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Check, ChevronsUpDown, CircleHelp, CircleX, ClipboardCheck, Cpu, FileCode2, Loader2, MessageSquareText, OctagonX, Search, Sparkles, Wand2 } from "lucide-react";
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
import { DeleteRequestCard } from "@/components/delete-request";
import type { Cloud, Spec, Target, TargetInfo, TargetPlan, UserAction } from "@/lib/types";

const PRESETS: Record<"demo" | Cloud, string[]> = {
  demo: [
    "A small production Postgres on Google Cloud for the orders service",
    "Two Azure VMs for a staging API in West Europe",
    "Large AKS cluster for the analytics team, production, West US 2",
    "Serverless image resizer on Cloud Run, cheap as possible",
  ],
  gcp: ["A small Cloud Storage bucket for backups", "Enable the BigQuery and Pub/Sub APIs", "The cheapest Cloud Run service for a test API", "A small Postgres database for staging"],
  azure: ["A storage account for logs, cheapest option", "Register the Storage and Key Vault providers", "A small Linux VM for a jump box", "A small web app for a demo"],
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
  type Opt = { key: string; target: Target | null; title: string; sub: string };
  const opts: Opt[] = [
    { key: "demo", target: null, title: "Sample estate (Lumen Retail)", sub: "Demo data · simulated pipeline" },
    ...list.map((t) => ({ key: tkey(t), target: { cloud: t.cloud, id: t.id }, title: t.label,
      sub: `${CLOUD_LABEL[t.cloud]}${t.managed ? " · made by R-Cloud-AI" : ""} · ${t.detail}` })),
  ];
  if (target && !opts.some((o) => o.key === tkey(target))) opts.push({ key: tkey(target), target, title: target.id, sub: `${CLOUD_LABEL[target.cloud]} · entered by hand` });

  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [hi, setHi] = React.useState(0);
  const box = React.useRef<HTMLDivElement>(null);
  const qn = q.trim().toLowerCase();
  const shown = opts.filter((o) => !qn || `${o.title} ${o.sub} ${o.target?.id ?? ""}`.toLowerCase().includes(qn));
  // Typing an ID that isn't listed offers it as a project (Google Cloud) or resource group (Azure).
  const typed = q.trim();
  // Only when nothing listed matches, or the text is long enough to be a real ID (6+ characters).
  const custom: Opt[] = typed && /^[A-Za-z0-9._()-]{3,90}$/.test(typed) && !opts.some((o) => o.target?.id === typed)
      && (!shown.some((o) => o.target) || typed.length >= 6)
    ? (["gcp", "azure"] as Cloud[]).map((c) => ({ key: `use:${c}`, target: { cloud: c, id: typed }, title: `Use "${typed}"`, sub: c === "gcp" ? "as a Google Cloud project ID" : "as an Azure resource group" }))
    : [];
  const items = [...shown, ...custom];
  const current = opts.find((o) => o.key === tkey(target)) ?? opts[0];

  React.useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  React.useEffect(() => setHi(0), [q, open]);

  function pick(o: Opt) { onChange(o.target); setOpen(false); setQ(""); }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (items[hi]) pick(items[hi]); }
    else if (e.key === "Escape") { setOpen(false); }
  }

  return (
    <section aria-label="Target project" className="min-w-0 space-y-1.5">
      <label htmlFor="target-q" className="text-sm font-semibold">Target project</label>
      <div ref={box} className="relative">
        {!open ? (
          <button type="button" id="target-btn" aria-haspopup="listbox" aria-expanded={false} disabled={disabled}
            onClick={() => { setQ(""); setOpen(true); setTimeout(() => document.getElementById("target-q")?.focus(), 0); }}
            className="flex h-10 w-full items-center gap-2 rounded-lg border bg-card px-3 text-left text-sm hover:border-primary disabled:opacity-60">
            <span className="min-w-0 flex-1 truncate"><span className="font-medium">{current.title}</span> <span className="text-muted-foreground">· {current.sub}</span></span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ) : (
          <div className="flex h-10 items-center gap-2 rounded-lg border border-primary bg-card px-3 ring-1 ring-primary">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input id="target-q" role="combobox" aria-expanded aria-controls="target-list" aria-autocomplete="list"
              aria-activedescendant={items[hi] ? `topt-${hi}` : undefined} autoComplete="off"
              value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
              placeholder="Search projects, or type a project ID" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </div>
        )}
        {open && (
          <ul id="target-list" role="listbox" aria-label="Projects"
            className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-popover p-1 text-sm shadow-lg">
            {items.map((o, i) => (
              <li key={o.key} id={`topt-${i}`} role="option" aria-selected={o.key === tkey(target)}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setHi(i)}
                className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5", i === hi && "bg-accent")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{o.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{o.sub}</span>
                </span>
                {o.key === tkey(target) && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
              </li>
            ))}
            {!items.length && <li className="px-2.5 py-2 text-muted-foreground">No match. Type a full project ID to use it.</li>}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {target ? "Plan only: writes Terraform for this project and creates nothing." : "Demo data: Provision runs the simulated pipeline."}
        {!anyLive && " Listing your real projects needs a cloud sign-in or server credentials; you can still type an ID in the search."}
      </p>
      {anyLive && !authorized && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); load(pass); }}>
          <Input id="tpass" type="password" aria-label="Operator passcode, to list your real projects" placeholder="Operator passcode to list projects"
            className="h-8 flex-1 text-xs" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} disabled={disabled} />
          <Button type="submit" size="sm" variant="outline" disabled={disabled || !pass || loading}>{loading && <Loader2 className="animate-spin" />}List</Button>
        </form>
      )}
      {Object.entries(errors).map(([c, m]) => <p key={c} className="text-xs text-brick">{CLOUD_LABEL[c as Cloud]}: {m}</p>)}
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
          {plan.live ? (plan.ready ? "Ready to apply" : `${plan.blockers} blocker${plan.blockers === 1 ? "" : "s"}`) : "Not checked live"}
          {plan.spec.kind === "apis" ? "" : plan.monthly ? ` · about ${money(plan.monthly)}/mo if applied` : " · usage-based pricing"}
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

  // Claude is opt-in here: every Claude draft uses API credit. The choice is remembered in this browser.
  const [useClaude, setUseClaude] = React.useState(false);
  React.useEffect(() => { setUseClaude(localStorage.getItem("rca-planner") === "claude"); }, []);
  const setPlanner = (v: boolean) => { setUseClaude(v); localStorage.setItem("rca-planner", v ? "claude" : "builtin"); };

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
      const r = await api.agentTurn(m, history, target, useClaude);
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

  const who = useClaude && health?.claude ? "The Advanced planner" : "The built-in planner";
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-[15px] text-muted-foreground">
        Describe a resource in plain English. {who} answers in A2UI with an editable plan.{" "}
        {target
          ? <>For your real {target.cloud === "gcp" ? "project" : "resource group"} <b className="text-foreground">{target.id}</b>, the plan ends with readiness checks and Terraform, then stops: nothing is created.</>
          : "On the sample estate, Provision runs a simulated pipeline; your real accounts are not touched."}
      </p>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section aria-label="Conversation" className="min-w-0 space-y-4">
          <TargetPicker target={target} onChange={chooseTarget} disabled={busy} />
          {target && <DeleteRequestCard key={tkey(target)} cloud={target.cloud} projectId={target.id} />}
          <PlannerChoice value={useClaude} onChange={setPlanner} claudeReady={!!health?.claude} disabled={busy} />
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
              {turns.length > 0 && (
                <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={reset} disabled={busy}>Start over</Button>
              )}
            </div>
          </form>
          {!turns.length && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Or start from one of these:</p>
              <div className="flex flex-col items-start gap-2">
                {PRESETS[target ? target.cloud : "demo"].map((p, i) => {
                  const az = /azure|aks|\bvm/i.test(p) && !/google|cloud run/i.test(p) || target?.cloud === "azure";
                  return (
                    <Button key={p} variant="outline" size="sm" onClick={() => send(p)} disabled={busy}
                      style={{ animationDelay: `${i * 70}ms` }}
                      className="rca-ts-in group h-auto gap-2 py-1.5 text-left whitespace-normal transition-transform hover:-translate-y-0.5 hover:border-primary">
                      <span className={cn("rounded px-1 text-[10px] font-bold", az ? "bg-sky-500/10 text-sky-700 dark:text-sky-300" : "bg-blue-500/10 text-blue-700 dark:text-blue-300")}>{az ? "AZ" : "GCP"}</span>
                      {p}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
          <ol className="space-y-3" aria-live="polite">
            {turns.map((t, i) => (
              <li key={i} className={cn("border-l-4 px-3 py-2 text-sm", t.role === "user" ? "border-primary bg-card" : "border-muted-foreground/40")}>
                <span className="mb-0.5 block text-xs font-semibold text-muted-foreground">
                  {t.role === "user" ? "You" : t.mode === "claude" ? "Advanced planner" : "Built-in planner"}
                </span>
                {t.content}
                {t.note && <span className="mt-1 block text-xs text-muted-foreground">{t.note}</span>}
              </li>
            ))}
            {busy && turns[turns.length - 1]?.role === "user" && (
              <li className="rca-ts-in flex items-center gap-2 border-l-4 border-primary/40 px-3 py-2 text-sm text-muted-foreground">
                <span className="text-xs font-semibold">{useClaude && health?.claude ? "Advanced planner" : "Built-in planner"}</span>
                <span className="inline-flex gap-1" aria-label="Drafting the plan">
                  {[0, 1, 2].map((d) => <span key={d} className="size-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${d * 150}ms` }} />)}
                </span>
                drafting the plan…
              </li>
            )}
          </ol>
        </section>

        <section aria-label="Plan" className="space-y-6">
          {plan?.root ? (
            <div key={turns.length} className="rca-ts-in"><A2SurfaceView surface={plan} busy={busy} onAction={onAction} onChange={onChange} /></div>
          ) : !stages && !tplan ? (
            <div className="border bg-card p-6">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Sparkles className="size-5" /></span>
                <div>
                  <h2 className="text-lg font-semibold">Your plan will appear here</h2>
                  <p className="text-sm text-muted-foreground">{who} answers in A2UI, so the plan arrives as a form you can edit, not a wall of text.</p>
                </div>
              </div>
              <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <FlowSteps steps={[
                  { icon: MessageSquareText, title: "Describe it", text: "Plain English: what, where, how big, which environment." },
                  { icon: Sparkles, title: `${useClaude && health?.claude ? "The Advanced planner" : "The planner"} drafts a plan`, text: "Cloud, type, region, size and count, with cost and quota checked." },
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

/* Which planner drafts the plan. Built-in is the default; Claude is opt-in because it uses API credit. */
function PlannerChoice({ value, onChange, claudeReady, disabled }: { value: boolean; onChange: (v: boolean) => void; claudeReady: boolean; disabled?: boolean }) {
  const opts = [
    { v: false, icon: Cpu, title: "Built-in planner", text: "Instant, rule-based" },
    { v: true, icon: Wand2, title: "Advanced planner", text: claudeReady ? "AI-drafted, detailed" : "Not configured on the server" },
  ];
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold" id="planner-h">Planner</p>
      <div role="radiogroup" aria-labelledby="planner-h" className="grid grid-cols-2 gap-2">
        {opts.map((o) => {
          const on = value === o.v, off = o.v && !claudeReady;
          return (
            <button key={o.title} type="button" role="radio" aria-checked={on} disabled={disabled || off} onClick={() => onChange(o.v)}
              className={cn("flex min-w-0 items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left transition-all hover:-translate-y-0.5 hover:border-primary disabled:pointer-events-none disabled:opacity-50",
                on && "border-primary ring-1 ring-primary")}>
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-md transition-colors", on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                <o.icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{o.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{o.text}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
