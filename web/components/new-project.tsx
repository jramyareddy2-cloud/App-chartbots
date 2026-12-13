"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { toast } from "sonner";
import { Check, ChevronRight, CircleSlash, CircleX, Eye, FileCode2, FolderPlus, FolderTree, KeyRound, ListChecks, Loader2, Network, OctagonX, PlugZap, Receipt, ShieldAlert, Sparkles, TriangleAlert, Wrench, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { A2SurfaceView } from "@/components/a2ui/surface";
import { apply, setPath, type Surfaces } from "@/components/a2ui/model";
import { CodeBlock } from "@/components/code-block";
import { ProjectTree } from "@/components/project-tree";
import { useApp } from "@/components/app-provider";
import { api } from "@/lib/api";
import { CLOUD_LABEL } from "@/lib/estate";
import { cn, orgLabel } from "@/lib/utils";
import { DeleteRequestCard } from "@/components/delete-request";
import type { SharedCloud, Cloud, CloudSignIn, Entitlement, ProjectNode, ProjectOptions, ProjectReport, ProjectSpec, StepResult, StepStatus } from "@/lib/types";


// Every field starts empty; only the APIs a project can't work without are pre-selected.
const orgSlug = (n: string) => n.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);

function blank(cloud: Cloud, o: ProjectOptions | null): ProjectSpec {
  return {
    cloud, project_id: "", display_name: "", region: "",
    apis: o ? o.apis[cloud].filter((a) => a.required).map((a) => a.id) : [],
    identity: "", network: false, cidr: "", env: "", owner: "", org: "", app: "", org_id: "",
  };
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,29}$/;
// Mirrors the server: GCP adds "-" and 4 characters to the name for the project ID, so names stop at 25.
const RULES: Record<Cloud, { name: RegExp; nameMsg: string }> = {
  gcp: { name: /^[a-z][a-z0-9-]{2,23}[a-z0-9]$/, nameMsg: "4-25 lowercase letters, digits or hyphens, starting with a letter." },
  azure: { name: /^[a-z][a-z0-9-]{2,58}[a-z0-9]$/, nameMsg: "4-60 lowercase letters, digits or hyphens, starting with a letter." },
};

/** Field-by-field problems, mirroring the server's checks, so mistakes show as you type. */
function problems(s: ProjectSpec): Record<string, string> {
  const r = RULES[s.cloud], e: Record<string, string> = {};
  const need = (k: keyof ProjectSpec, ok: boolean, msg: string) => { if (!ok) e[k] = String(s[k] ?? "") ? msg : "Required."; };
  if (s.cloud === "gcp") { if (!SLUG.test(s.org)) e.org = "Choose an organization."; }
  else need("org", SLUG.test(s.org), "2-30 lowercase letters, digits or hyphens.");
  need("env", ["dev", "staging", "prod"].includes(s.env), "Choose one.");
  need("app", SLUG.test(s.app), "2-30 lowercase letters, digits or hyphens.");
  need("display_name", r.name.test(s.display_name), r.nameMsg);
  need("region", !!s.region, "Choose one.");
  if (s.network) need("cidr", /^(10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}\/(1[6-9]|2[0-4])$/.test(s.cidr), "A private range from /16 to /24, for example 10.10.0.0/20.");
  return e;
}

function Chip({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
      className={cn("rounded-md border px-3 py-1.5 text-sm transition-colors disabled:opacity-60",
        on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary")}>
      {children}
    </button>
  );
}

function Field({ label, hint, children, htmlFor, error, ok }: { label: string; hint?: string; children: React.ReactNode; htmlFor?: string; error?: string; ok?: boolean }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="flex items-center gap-1.5 text-sm font-semibold">
        {label}
        {ok && <Check className="size-3.5 text-success" aria-label="done" />}
      </label>
      {children}
      {error ? <p className="text-xs text-brick" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const ICON: Record<StepStatus, React.ReactNode> = {
  wait: <span className="size-2 rounded-full bg-muted-foreground/40" />,
  run: <Loader2 className="size-4 animate-spin" />,
  pending: <Loader2 className="size-4 animate-spin" />,
  done: <Check className="size-4" />,
  warn: <TriangleAlert className="size-4 text-ochre" />,
  failed: <CircleX className="size-4 text-brick" />,
  skipped: <CircleSlash className="size-4 text-muted-foreground" />,
};

type Row = { id: string; label: string; status: StepStatus; res?: StepResult; t0?: number; t1?: number; attempts?: number };

const fmtDur = (ms: number) => { const t = Math.max(0, Math.round(ms / 1000)); return t < 60 ? `${t}s` : `${Math.floor(t / 60)}m ${String(t % 60).padStart(2, "0")}s`; };

const STEP_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  folders: FolderTree, create: FolderPlus, read: Eye, apis: PlugZap, identity: KeyRound, network: Network,
  terraform: FileCode2, cost: Receipt, report: ListChecks, remediation: Wrench,
};
const STEP_TEXT: Record<string, string> = {
  folders: "Finds or creates org / env / app: folders on Google Cloud, tags on Azure.",
  create: "A blank container with your chosen ID, name and labels.",
  read: "Confirms it exists and reads its parent, state and billing link.",
  apis: "Switches on only the APIs or providers you picked.",
  identity: "An identity for automation, created with no keys and no roles.",
  network: "A network and subnet, only if you turned it on.",
  terraform: "The same setup as code, written for review, never applied.",
  cost: "What the setup costs per month, and what would add charges.",
  report: "Pass, fix and note checks on the new project's settings.",
  remediation: "Each fix with its command, ready to run when you choose.",
};

const DRAFT_KEY = "rca-new-project-draft";

type Wiz = { title: string; hint: string; heading: string; sub: (c: Cloud) => string; icon: React.ComponentType<{ className?: string }>; keys: string[] };
const WIZ: Wiz[] = [
  { title: "Destination", hint: "Where it goes", heading: "Where should it live?", icon: FolderTree, keys: ["org", "env", "app"],
    sub: (c) => c === "gcp" ? "Pick the cloud, then the organization, environment and application folders." : "Pick the cloud, then the organization, environment and application. Azure keeps this path as tags." },
  { title: "Project", hint: "Project name", heading: "Name it", icon: FolderPlus, keys: ["display_name"],
    sub: (c) => c === "gcp" ? "Name the project. Its ID, service account and owner label are set for you." : "Name the resource group. Its managed identity and owner tag are set for you." },
  { title: "Settings", hint: "Region and services", heading: "Choose settings", icon: PlugZap, keys: ["region", "cidr"],
    sub: (c) => c === "gcp" ? "Default region, the APIs to switch on and an optional network." : "Location, the resource providers to register and an optional network." },
  { title: "Review & run", hint: "Check and start", heading: "Review and run", icon: ListChecks, keys: [],
    sub: () => "Check everything, pick dry run or live, and start. The workflow stops before anything is applied." },
];

export function NewProject() {
  const { refresh, health, operatorToken: token, setOperatorToken: setToken } = useApp();
  const [opts, setOpts] = React.useState<ProjectOptions | null>(null);
  const [spec, setSpec] = React.useState<ProjectSpec>(() => blank("gcp", null));
  const [tried, setTried] = React.useState(false);
  const [step, setStep] = React.useState(0);
  // The unfinished form is kept in this browser, so a refresh or a visit to another page doesn't lose it.
  const restored = React.useRef(false);
  const [draftNote, setDraftNote] = React.useState(false);
  React.useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (d?.spec && (d.spec.display_name || d.spec.app || d.spec.env || d.spec.region)) {
        restored.current = true;
        setSpec({ ...blank(d.spec.cloud === "azure" ? "azure" : "gcp", null), ...d.spec });
        setStep(Math.min(Math.max(0, Number(d.step) || 0), WIZ.length - 1));
        setDraftNote(true);
      }
    } catch { /* a broken draft is ignored */ }
  }, []);
  const resultsRef = React.useRef<HTMLElement>(null);
  const [touched, setTouched] = React.useState<Set<string>>(new Set());
  const [tree, setTree] = React.useState<ProjectNode[] | null>(null);
  const loadTree = React.useCallback(() => api.projectTree().then((t) => setTree(t.projects)).catch(() => setTree([])), []);
  React.useEffect(() => { loadTree(); }, [loadTree]);
  const [mode, setMode] = React.useState<"dry" | "live">("dry");
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [running, setRunning] = React.useState(false);
  const [runMode, setRunMode] = React.useState<"dry" | "live">("dry");
  const [dryOpen, setDryOpen] = React.useState(false);
  const [created, setCreated] = React.useState<{ spec: ProjectSpec; number: string } | null>(null);
  const [stopped, setStopped] = React.useState(false);
  const [tf, setTf] = React.useState<string | null>(null);
  const [cost, setCost] = React.useState<StepResult["cost"] | null>(null);
  const [report, setReport] = React.useState<ProjectReport | null>(null);
  const [surfaces, setSurfaces] = React.useState<Surfaces>({});
  const [ranSpec, setRanSpec] = React.useState<{ spec: ProjectSpec; mode: "dry" | "live" } | null>(null);
  // Interactive run controls: step-by-step pauses, stop, retry from a failed step, and a live clock.
  const [stepMode, setStepMode] = React.useState(false);
  const stepModeRef = React.useRef(false);
  React.useEffect(() => { stepModeRef.current = stepMode; }, [stepMode]);
  const [pausedAt, setPausedAt] = React.useState<string | null>(null);
  const pauseResolve = React.useRef<((go: boolean) => void) | null>(null);
  const cancelRef = React.useRef(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [failedIdx, setFailedIdx] = React.useState<number | null>(null);
  const runRef = React.useRef<{ spec: ProjectSpec; mode: "dry" | "live"; ctx: Record<string, unknown> } | null>(null);
  const [runCtx, setRunCtx] = React.useState<Record<string, unknown>>({});
  const [runT, setRunT] = React.useState<{ t0: number; t1?: number } | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  function resume(go: boolean) { const r = pauseResolve.current; pauseResolve.current = null; setPausedAt(null); r?.(go); }
  function stopRun() { cancelRef.current = true; setCancelling(true); if (pauseResolve.current) resume(false); }

  React.useEffect(() => {
    api.projectOptions().then((o) => { setOpts(o); setSpec((s) => (restored.current ? s : { ...s, apis: blank(s.cloud, o).apis })); }).catch(() => toast.error("The API is not reachable"));
  }, []);

  // Live mode: the person signs in to the cloud in a popup; the site keeps the token in an encrypted cookie.
  const [signin, setSignin] = React.useState<Record<Cloud, CloudSignIn> | null>(null);
  const [signingIn, setSigningIn] = React.useState(false);
  const signinFor = React.useRef<"live" | "orgs">("live");
  const [orgs, setOrgs] = React.useState<{ id: string; name: string }[] | null>(null);
  const [ent, setEnt] = React.useState<(Entitlement & { admin: boolean; any: boolean }) | null>(null);
  React.useEffect(() => { api.myEntitlements().then(setEnt).catch(() => setEnt(null)); }, []);
  const [reqBusy, setReqBusy] = React.useState(false);
  async function requestAccess() {
    const want = spec.cloud === "azure" ? "azure" : spec.org_id ? `org:${spec.org_id}|${spec.org}` : "no_org";
    setReqBusy(true);
    try {
      const r = await api.requestAccess([want]);
      setEnt((e) => (e ? { ...e, request: r } : e));
      toast.success("Request sent. An administrator will see it on the Entitlements page.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not send the request."); }
    finally { setReqBusy(false); }
  }
  const [orgErr, setOrgErr] = React.useState<string | null>(null);
  const [sharedAll, setShared] = React.useState<Partial<Record<Cloud, SharedCloud | null>>>({});
  const loadSignin = React.useCallback(async () => {
    const [st, o, sh] = await Promise.all([api.cloudStatus().catch(() => null), api.projectOptions().catch(() => null), Promise.all([api.sharedCloud("gcp").catch(() => null), api.sharedCloud("azure").catch(() => null)])]);
    if (st) setSignin(st);
    setShared({ gcp: sh[0], azure: sh[1] });
    if (o) setOpts(o);
    return st;
  }, []);
  React.useEffect(() => { loadSignin(); }, [loadSignin]);
  React.useEffect(() => {
    // The sign-in window reports back over a same-site channel (window.opener is cut by the providers'
    // Cross-Origin-Opener-Policy). Storage events and window focus are fallbacks.
    let last = 0;
    function handle(d: { type?: string; ok?: boolean; message?: string; at?: number } | null) {
      if (!d || d.type !== "rca-cloud-signin") return;
      const at = d.at || Date.now();
      if (last && at - last < 3000) return; // the same result can arrive on more than one channel
      last = at;
      setSigningIn(false);
      if (d.ok) loadSignin().then(() => { if (signinFor.current === "live") setMode("live"); toast.success(d.message); });
      else toast.error(d.message);
    }
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel("rca-cloud-signin"); ch.onmessage = (e) => handle({ ...e.data, at: Date.now() }); } catch { /* older browsers */ }
    const onMsg = (e: MessageEvent) => { if (e.origin === window.location.origin) handle({ ...e.data, at: Date.now() }); };
    const onStorage = (e: StorageEvent) => { if (e.key === "rca-cloud-signin" && e.newValue) { try { handle(JSON.parse(e.newValue)); } catch { /* ignore */ } } };
    const onFocus = () => { loadSignin(); };
    window.addEventListener("message", onMsg);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    return () => { ch?.close(); window.removeEventListener("message", onMsg); window.removeEventListener("storage", onStorage); window.removeEventListener("focus", onFocus); };
  }, [loadSignin]);
  const cloudName = spec.cloud === "gcp" ? "Google Cloud" : "Microsoft Azure";
  const me = signin?.[spec.cloud];
  const connected = !!me?.connected;
  const needPasscode = mode === "live" && !connected;
  const gcpSignedIn = !!signin?.gcp.connected;
  React.useEffect(() => {
    if (!gcpSignedIn) { setOrgs(null); setOrgErr(null); return; }
    api.gcpOrgs().then((r) => {
      setOrgs(r.orgs); setOrgErr(r.error ?? null);
      // One organization: use it by default, so projects land in its env / app folders.
      // "No organization" stays available in the drop-down.
      if (r.orgs.length === 1) setSpec((sp) => (sp.cloud === "gcp" && !sp.org_id
        ? { ...sp, org_id: r.orgs[0].id, org: orgSlug(r.orgs[0].name) }
        : sp));
    }).catch(() => setOrgErr("Could not list organizations."));
  }, [gcpSignedIn, spec.cloud]);
  // The organization's ID comes with the choice; nobody types it.
  function pickOrg(v: string) {
    const o = orgChoices.find((x) => x.id === v);
    setSpec((s) => ({ ...s, org_id: o ? o.id : "", org: o ? orgSlug(o.name) : v === "none" ? "no-org" : "" }));
    setTouched((t) => new Set(t).add("org"));
  }
  const orgValue = spec.org_id || (spec.org === "no-org" ? "none" : "");
  // Organizations to offer: the ones your Google sign-in can see, plus the ones an administrator entitled you to.
  const orgChoices = React.useMemo(() => {
    const m = new Map<string, { id: string; name: string }>();
    for (const o of [...(orgs ?? []), ...(ent?.orgs ?? []), ...(ent?.known_orgs ?? [])]) if (!m.has(o.id)) m.set(o.id, o);
    return [...m.values()];
  }, [orgs, ent]);
  const entitledOrg = (id: string) => !!ent && (ent.admin || ent.orgs.some((o) => o.id === id));
  const destLabel = spec.cloud === "azure" ? "Azure resource groups" : spec.org_id ? `organization ${orgChoices.find((o) => o.id === spec.org_id)?.name ?? spec.org_id}` : "projects without an organization";
  // null = can't tell yet (no destination chosen or entitlements not loaded).
  const entitled: boolean | null = !ent ? null : ent.admin ? true
    : spec.cloud === "azure" ? ent.azure
    : spec.org_id ? entitledOrg(spec.org_id)
    : spec.org === "no-org" ? ent.no_org : null;
  // The shared connection for this cloud, when an administrator set one up and you're entitled to that cloud.
  const shared = sharedAll[spec.cloud] ?? null;
  const sharedReady = !!shared?.connected && !!shared.can_use;
  const account = spec.cloud === "gcp" ? "Google" : "Microsoft";
  async function runAsShared(forWhat: "live" | "orgs" = "live") {
    signinFor.current = forWhat;
    setSigningIn(true);
    try {
      const r = await api.sharedCloudUse(spec.cloud);
      await loadSignin();
      if (forWhat === "live") setMode("live");
      toast.success(`Using the shared ${cloudName} connection: ${r.who}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not use the shared connection.");
    } finally {
      setSigningIn(false);
    }
  }
  function signInOwn(forWhat: "live" | "orgs" = "live") {
    signinFor.current = forWhat;
    const w = window.open(`/auth/cloud/${spec.cloud}/start`, "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) return toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
    setSigningIn(true);
    window.setTimeout(() => setSigningIn(false), 5 * 60_000);
  }
  function chooseLive(forWhat: "live" | "orgs" = "live") {
    signinFor.current = forWhat;
    if (connected) return forWhat === "live" ? setMode("live") : undefined;
    if (sharedReady) return void runAsShared(forWhat);
    if (me?.configured) {
      const w = window.open(`/auth/cloud/${spec.cloud}/start`, "rca-cloud-signin", "popup,width=520,height=700");
      if (!w) return toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
      setSigningIn(true);
      // w.closed can't be trusted once the provider cuts the link, so just stop waiting after a while.
      window.setTimeout(() => setSigningIn(false), 5 * 60_000);
      return;
    }
    if (opts?.server_live[spec.cloud]) return setMode("live");
    toast.error(`${cloudName} sign-in isn't set up on this site yet. Ask the site owner to add its OAuth client.`);
  }
  async function signOutCloud() {
    await api.cloudSignOut(spec.cloud).catch(() => null);
    setMode("dry");
    await loadSignin();
    toast(`Signed out of ${cloudName}.`);
  }

  const set = <K extends keyof ProjectSpec>(k: K, v: ProjectSpec[K]) => { setSpec((s) => ({ ...s, [k]: v })); setTouched((t) => new Set(t).add(k)); };
  const switchCloud = (c: Cloud) => {
    // Organizations differ per cloud: GCP's come from the console, Azure's is a tag you type.
    setSpec((s) => ({ ...blank(c, opts), env: s.env, app: s.app }));
    setMode("dry"); setTried(false); setTouched(new Set(["env", "app"]));
  };
  React.useEffect(() => {
    if (running || ranSpec) return; // after a run, the form is not kept as a draft
    const t = setTimeout(() => {
      if (spec.display_name || spec.app || spec.env || spec.region) localStorage.setItem(DRAFT_KEY, JSON.stringify({ spec, step }));
    }, 300);
    return () => clearTimeout(t);
  }, [spec, step, running, ranSpec]);
  // Duplicate names: checked as you type; the next free name (…-002, …-003) is offered.
  const [nameInfo, setNameInfo] = React.useState<{ name: string; taken: boolean; suggestion: string | null; checking?: boolean } | null>(null);
  const baseErrs = problems(spec);
  React.useEffect(() => {
    const n = spec.display_name;
    if (!n || baseErrs.display_name) { setNameInfo(null); return; }
    setNameInfo((x) => (x && x.name === n ? x : { name: n, taken: false, suggestion: null, checking: true }));
    const t = setTimeout(() => {
      api.projectNameCheck(spec.cloud, n).then((r) => setNameInfo((x) => (x?.name === n ? { name: n, taken: r.taken, suggestion: r.suggestion } : x))).catch(() => setNameInfo(null));
    }, 450);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.display_name, spec.cloud, signin?.gcp.connected]);
  const dupMsg = nameInfo?.taken && nameInfo.name === spec.display_name ? `${spec.display_name} already exists.${nameInfo.suggestion ? ` Try ${nameInfo.suggestion}.` : ""}` : null;
  const errs = dupMsg ? { ...baseErrs, display_name: dupMsg } : baseErrs;
  const runOk = !!rows && !running && rows.every((x) => x.status === "done" || x.status === "warn" || x.status === "skipped") && !rows.some((x) => x.res?.summary?.startsWith("Not run"));
  const show = (k: string) => (tried || touched.has(k) ? errs[k] : undefined);
  const required = ["org", "env", "app", "display_name", "region", ...(spec.network ? ["cidr"] : [])];
  const done = required.filter((k) => !errs[k]).length;
  // A new name means a new project: forget any ID the server made for the old one.
  const setName = (v: string) => { setSpec((s) => ({ ...s, display_name: v, project_id: "", identity: "" })); setTouched((t) => new Set(t).add("display_name")); };
  async function suggest() {
    const first = spec.cloud === "gcp" ? `${spec.app}-${spec.env}-001`.slice(0, 25).replace(/-+$/, "") : `rg-${spec.app}-${spec.env}-001`;
    const r = await api.projectNameCheck(spec.cloud, first).catch(() => null);
    setName(r?.taken && r.suggestion ? r.suggestion : first);
  }
  const catalog = opts?.apis[spec.cloud] ?? [];
  const toggleApi = (id: string) => set("apis", spec.apis.includes(id) ? spec.apis.filter((a) => a !== id) : [...spec.apis, id]);

  function startFresh() {
    localStorage.removeItem(DRAFT_KEY);
    restored.current = false;
    setSpec(blank(spec.cloud, opts)); setStep(0); setTouched(new Set()); setTried(false); setDraftNote(false);
  }

  async function run() {
    if (!opts) return;
    if (Object.keys(errs).length) {
      setTried(true);
      return toast.error(`Fill in ${Object.keys(errs).length} more field${Object.keys(errs).length > 1 ? "s" : ""} first.`);
    }
    if (mode === "live" && !connected && !token) return toast.error(`Sign in to ${cloudName} first: choose Live.`);
    if (mode === "live" && entitled === false) return toast.error(`You don't have an entitlement to create ${destLabel}. Ask an administrator, or use Dry run.`);
    const nc = await api.projectNameCheck(spec.cloud, spec.display_name).catch(() => null);
    if (nc?.taken) {
      setNameInfo({ name: spec.display_name, taken: true, suggestion: nc.suggestion }); setStep(1);
      return toast.error(`${spec.display_name} already exists.${nc.suggestion ? ` Use ${nc.suggestion} instead.` : ""}`);
    }
    // The server makes the project ID, service account and owner label, then every step uses its copy.
    let sp: ProjectSpec;
    try {
      sp = (await api.projectValidate(spec)).spec;
    } catch (e) {
      return toast.error(e instanceof Error ? e.message : "Check the form.");
    }
    setSpec(sp);
    setTf(null); setCost(null); setReport(null); setSurfaces({});
    await execute(sp, mode, 0, {});
  }

  async function execute(sp: ProjectSpec, runMode: "dry" | "live", from: number, ctx0: Record<string, unknown>) {
    if (!opts) return;
    const steps = opts.steps[sp.cloud];
    const update = (id: string, patch: Partial<Row>) => setRows((r) => r && r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    setRunMode(runMode); setCreated(null);
    setDryOpen(true);
    if (from === 0) {
      setRows(steps.map((s) => ({ id: s.id, label: s.label, status: "wait" })));
    } else {
      setRows((r) => r && r.map((x, i) => (i >= from ? { id: x.id, label: x.label, status: "wait" } : x)));
    }
    cancelRef.current = false; setCancelling(false); setFailedIdx(null); setPausedAt(null);
    localStorage.removeItem(DRAFT_KEY); setDraftNote(false);
    setRunning(true); setStopped(false); setRunT({ t0: Date.now() }); setNow(Date.now());
    runRef.current = { spec: sp, mode: runMode, ctx: ctx0 };
    let ctx: Record<string, unknown> = ctx0;
    setRunCtx(ctx);
    const skipRest = (note: string) => setRows((r) => r && r.map((x) => (x.status === "wait" ? { ...x, status: "skipped", res: { status: "skipped", summary: note, details: [], ctx } } : x)));
    try {
      for (let i = from; i < steps.length; i++) {
        const s = steps[i];
        if (cancelRef.current) { skipRest("Not run: you stopped the run."); toast.message("Run stopped. Finished steps are kept."); break; }
        const t0 = Date.now();
        update(s.id, { status: "run", t0, attempts: 1 });
        window.dispatchEvent(new Event("rca-activity"));
        if (s.id === "report" || s.id === "remediation") {
          if (s.id === "report") {
            const rep = await api.projectReport(sp, ctx);
            setReport(rep);
            setSurfaces(apply({}, [...rep.report, ...rep.remediation]).surfaces);
            update("report", { status: "done", t1: Date.now(), res: { status: "done", summary: `${rep.passes} pass, ${rep.warns} to fix${rep.by === "claude" ? " · summarized by the Advanced AI" : ""}.`, details: [], ctx } });
          } else {
            update("remediation", { status: "done", t1: Date.now(), res: { status: "done", summary: "Plan written. Nothing applied.", details: [], ctx } });
          }
        } else {
          let res: StepResult | null = null;
          for (let attempt = 1; attempt <= 40; attempt++) {
            res = await api.projectStep(sp, s.id, ctx, runMode, runMode === "live" ? token : undefined);
            ctx = res.ctx; runRef.current.ctx = ctx; setRunCtx(ctx);
            if (res.status !== "pending" || cancelRef.current) break;
            update(s.id, { status: "pending", res, attempts: attempt + 1 });
            window.dispatchEvent(new Event("rca-activity"));
            await new Promise((r) => setTimeout(r, 2500));
          }
          if (!res) break;
          update(s.id, { status: res.status, res, t1: Date.now() });
          if (res.terraform) setTf(res.terraform);
          if (res.cost) setCost(res.cost);
          if (res.status === "failed" || res.status === "pending") {
            setFailedIdx(i);
            skipRest("Not run: an earlier step didn't finish.");
            toast.error(res.status === "pending" ? `${s.label} is still waiting. Retry from this step in a minute.` : `${s.label} failed. Fix it, then retry from this step.`);
            break;
          }
        }
        // A dry run answers almost instantly; give each step a moment on screen so the run can be followed.
        if (runMode === "dry") await new Promise((r) => setTimeout(r, Math.max(0, 550 - (Date.now() - t0))));
        // Step-by-step mode: wait for Continue or Stop before the next step.
        if (stepModeRef.current && i < steps.length - 1 && !cancelRef.current) {
          setPausedAt(s.id);
          const go = await new Promise<boolean>((r) => { pauseResolve.current = r; });
          if (!go) cancelRef.current = true;
        }
      }
      setRanSpec({ spec: sp, mode: runMode });
      setStopped(true);
      loadTree();
      // A finished live run gets its own popup with the project's name and a console link.
      if (runMode === "live" && !cancelRef.current) {
        setRows((r) => {
          if (r && r.every((x) => x.status === "done" || x.status === "warn" || x.status === "skipped") && !r.some((x) => x.res?.summary?.startsWith("Not run"))) {
            setCreated({ spec: sp, number: String(ctx.project_number ?? "") });
          }
          return r;
        });
      }
      if (runMode === "live") await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The workflow failed");
      setRows((r) => {
        if (!r) return r;
        const idx = r.findIndex((x) => x.status === "run" || x.status === "pending");
        if (idx >= 0) setFailedIdx(idx);
        return r.map((x) => (x.status === "run" || x.status === "pending" ? { ...x, status: "failed", t1: Date.now() } : x));
      });
      setRanSpec({ spec: sp, mode: runMode });
    } finally {
      setRunning(false); setCancelling(false); setPausedAt(null);
      setRunT((t) => (t ? { ...t, t1: Date.now() } : t));
    }
  }

  // Claude is optional here: the report is scripted (no cost) unless the person asks for a written summary.
  const aiOn = health?.claude ?? false;
  const [aiBusy, setAiBusy] = React.useState(false);
  async function summarizeWithClaude() {
    if (!ranSpec) return;
    setAiBusy(true);
    try {
      const rep = await api.projectReport(ranSpec.spec, runRef.current?.ctx ?? {}, true);
      setReport(rep);
      setSurfaces(apply({}, [...rep.report, ...rep.remediation]).surfaces);
      if (rep.by === "claude") toast.success("The Advanced AI wrote the summary.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The Advanced AI couldn't summarize.");
    } finally { setAiBusy(false); }
  }

  function retryFrom(i: number) {
    const r = runRef.current;
    if (!r || running) return;
    execute(r.spec, r.mode, i, r.ctx);
  }

  const container = spec.cloud === "gcp" ? "project" : "resource group";

  const go = (i: number) => { if (!running) setStep(i); };
  function next() {
    const bad = WIZ[step].keys.filter((k) => errs[k]);
    if (bad.length) {
      setTouched((t) => new Set([...t, ...bad]));
      return toast.error(`Fix ${bad.length} field${bad.length > 1 ? "s" : ""} on this step first.`);
    }
    setStep((n) => Math.min(n + 1, WIZ.length - 1));
  }
  const stepOk = (i: number) => (i < WIZ.length - 1 ? WIZ[i].keys.every((k) => !errs[k]) : Object.keys(errs).length === 0);
  const flow = [...(opts?.steps[spec.cloud] ?? [])];
  const summary: [string, React.ReactNode, number][] = [
    ["Cloud", CLOUD_LABEL[spec.cloud], 0],
    ["Destination", `${spec.org || "—"} / ${spec.env || "—"} / ${spec.app || "—"}`, 0],
    [spec.cloud === "gcp" ? "Project name" : "Resource group", spec.display_name || "—", 1],
    ...(spec.cloud === "gcp" ? [["Project ID", spec.project_id || (spec.display_name ? `${spec.display_name}-xxxx (made when you run)` : "—"), 1] as [string, string, number]] : []),
    ["Owner label", "site administrator", 1],
    [spec.cloud === "gcp" ? "Region" : "Location", spec.region || "—", 2],
    [spec.cloud === "gcp" ? "APIs" : "Providers", `${spec.apis.length} selected`, 2],
    ["Network", spec.network ? spec.cidr || "on, no range yet" : "off", 2],
  ];

  return (
    <div className="space-y-6">
      <div className="border bg-card">
        <ol className="grid grid-cols-2 border-b md:grid-cols-4" aria-label="Steps">
          {WIZ.map((w, i) => {
            const on = step === i, ok = stepOk(i);
            return (
              <li key={w.title}>
                <button type="button" onClick={() => go(i)} aria-current={on ? "step" : undefined}
                  className={cn("flex h-full w-full items-center gap-3 border-b-2 px-5 py-4 text-left transition-colors",
                    on ? "border-primary bg-primary/[0.04]" : "border-transparent hover:bg-muted/60")}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg transition-colors",
                    on ? "bg-primary text-primary-foreground" : ok ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>
                    {ok && !on ? <Check className="size-4" /> : <w.icon className="size-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">{w.hint}
                      {w.keys.length > 0 && (() => {
                        const n = w.keys.filter((k) => !errs[k]).length;
                        return <span className={cn("rounded-full px-1.5 text-[10px] font-semibold tabular-nums transition-colors", n === w.keys.length ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>{n}/{w.keys.length}</span>;
                      })()}
                    </span>
                    <span className={cn("block truncate text-sm font-semibold", !on && "text-foreground/80")}>{w.title}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="h-1 bg-muted" role="progressbar" aria-label="Fields complete" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done}>
          <div className={cn("h-full transition-[width] duration-500", done === required.length ? "bg-success" : "bg-primary")} style={{ width: `${(done / required.length) * 100}%` }} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] [&>*]:min-w-0">
          <form className="flex min-h-[460px] flex-col p-6 sm:p-8" onSubmit={(e) => { e.preventDefault(); run(); }} aria-label="Project settings" noValidate
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !running) { e.preventDefault(); if (step < WIZ.length - 1) next(); else run(); } }}>
            {draftNote && (
              <div role="status" className="rca-ts-in mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-primary/30 bg-primary/[0.05] px-3 py-2 text-sm">
                <span>Your unfinished form was restored.</span>
                <button type="button" onClick={startFresh} className="font-medium text-primary underline-offset-2 hover:underline">Start fresh</button>
                <button type="button" onClick={() => setDraftNote(false)} className="ml-auto text-xs text-muted-foreground hover:text-foreground" aria-label="Dismiss">Dismiss</button>
              </div>
            )}
            <div key={step} className="rca-fade-up flex-1 space-y-5">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">{WIZ[step].heading}</h2>
                <p className="text-sm text-muted-foreground">{WIZ[step].sub(spec.cloud)}</p>
              </div>

              {step === 0 && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Cloud">
                    {(["gcp", "azure"] as Cloud[]).map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={spec.cloud === c} onClick={() => switchCloud(c)} disabled={running}
                        className={cn("flex items-center gap-3 rounded-xl border p-4 text-left transition-colors hover:border-primary",
                          spec.cloud === c && "border-primary bg-primary/[0.04] ring-1 ring-primary")}>
                        <span className={cn("grid size-10 place-items-center rounded-lg text-sm font-bold", c === "gcp" ? "bg-[var(--series-1)]/15 text-[var(--series-1)]" : "bg-[var(--series-2)]/15 text-[var(--series-2)]")}>
                          {c === "gcp" ? "GCP" : "AZ"}
                        </span>
                        <span>
                          <span className="block font-semibold">{CLOUD_LABEL[c]}</span>
                          <span className="block text-xs text-muted-foreground">{c === "gcp" ? "Project inside env and app folders" : "Resource group with org, env and app tags"}</span>
                        </span>
                      </button>
                    ))}
                  </div>
            {spec.cloud === "gcp" ? (
              <Field label="Organization" htmlFor="orgpick" error={show("org")} ok={!errs.org}
                hint="From your Google Cloud console. The env and app folders are created inside it.">
                <select id="orgpick" value={orgValue} disabled={running}
                  onChange={(e) => pickOrg(e.target.value)}
                  className="h-10 w-full rounded-lg border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="" disabled>{orgChoices.length ? "Choose an organization" : gcpSignedIn ? (orgs ? "Choose an organization" : "Loading organizations…") : "Not signed in to Google yet"}</option>
                  {orgChoices.map((o) => <option key={o.id} value={o.id}>{o.name}{ent && !entitledOrg(o.id) ? " (dry run only: no entitlement)" : ""}</option>)}
                  <option value="none">No organization (keep the path as labels){ent && !ent.admin && !ent.no_org ? " (dry run only: no entitlement)" : ""}</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  {gcpSignedIn
                    ? orgErr ?? (orgs ? (orgs.length ? `${orgs.length} organization${orgs.length > 1 ? "s" : ""} in ${signin?.gcp.who}'s Google Cloud console.` : `No organizations in ${signin?.gcp.who}'s Google Cloud console.`) : "")
                    : signin?.gcp.configured
                      ? <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => chooseLive("orgs")} disabled={running || signingIn}>
                          {signingIn ? "Waiting for sign-in…" : sharedReady ? `Load organizations through the shared connection (${shared?.who})` : "Sign in to Google to load your organizations"}
                        </button>
                      : "Google sign-in isn't set up on this site."}
                </p>
              </Field>
            ) : (
              <Field label="Organization" htmlFor="org" error={show("org")} ok={!errs.org} hint="Saved as a tag on the resource group.">
                <Input id="org" placeholder="e.g. acme" value={spec.org} onChange={(e) => set("org", e.target.value.toLowerCase())} disabled={running} />
              </Field>
            )}
            <Field label="Application" htmlFor="app" error={show("app")} ok={!errs.app}>
              <Input id="app" placeholder="e.g. payments" value={spec.app} onChange={(e) => set("app", e.target.value.toLowerCase())} disabled={running} />
            </Field>
            <Field label="Environment" error={show("env")} ok={!errs.env}>
              <div className="flex gap-2">
                {["dev", "staging", "prod"].map((e) => <Chip key={e} on={spec.env === e} onClick={() => set("env", e)} disabled={running}>{e}</Chip>)}
              </div>
            </Field>
                </>
              )}

              {step === 1 && (
                <>
            {!errs.app && !errs.env ? (
              <button type="button" onClick={suggest} disabled={running}
                className="rca-fade-up flex w-full items-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-left text-sm text-primary hover:bg-primary/10">
                <Sparkles className="size-4" aria-hidden /> {spec.display_name ? "Suggest another name" : "Suggest a name"} from {spec.app} / {spec.env}
              </button>
            ) : (
              <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
                <Sparkles className="size-4" aria-hidden /> Fill in Application and Environment on Destination to get a name suggestion.
              </p>
            )}
            <Field label={spec.cloud === "gcp" ? "Project name" : "Resource group name"} htmlFor="pname" error={show("display_name")} ok={!errs.display_name}
              hint={spec.cloud === "gcp" ? "4-25 lowercase letters, digits or hyphens. The project ID is made from it when you run." : "4-60 lowercase letters, digits or hyphens."}>
              <Input id="pname" placeholder={spec.cloud === "gcp" ? "e.g. rcloud-dev-001" : "e.g. rg-rcloud-dev"} value={spec.display_name}
                onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, "-"))} disabled={running} autoComplete="off" />
              {nameInfo && nameInfo.name === spec.display_name && (
                nameInfo.checking ? <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Checking the name…</p>
                : nameInfo.taken ? (nameInfo.suggestion && (
                  <button type="button" onClick={() => setName(nameInfo.suggestion!)} disabled={running}
                    className="rca-pop inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10">
                    <Sparkles className="size-3.5" aria-hidden />Use {nameInfo.suggestion}
                  </button>))
                : <p className="flex items-center gap-1.5 text-xs text-success"><Check className="size-3.5" />{spec.display_name} is available.</p>
              )}
            </Field>
            <div className="rounded-lg border bg-muted/40 p-4 text-sm">
              <p className="font-medium">Set automatically</p>
              <ul className="mt-2 space-y-1.5 text-muted-foreground">
                {spec.cloud === "gcp" && (
                  <li><span className="text-foreground">Project ID:</span>{" "}
                    <code className="font-mono text-xs">{spec.project_id || (spec.display_name && !errs.display_name ? `${spec.display_name}-xxxx` : "your project name + 4 random characters")}</code>
                    {!spec.project_id && " (the 4 characters are chosen when you run)"}
                  </li>
                )}
                <li><span className="text-foreground">{spec.cloud === "gcp" ? "Service account" : "Managed identity"}:</span> made from the project name, with no keys and no roles.</li>
                <li><span className="text-foreground">Owner label:</span> the site administrator.</li>
              </ul>
            </div>
                </>
              )}

              {step === 2 && (
                <>
            <Field label={spec.cloud === "gcp" ? "Default region" : "Location"} error={show("region")} ok={!errs.region}>
              <div className="flex flex-wrap gap-2">
                {(opts?.regions[spec.cloud] ?? []).map((r) => <Chip key={r} on={spec.region === r} onClick={() => set("region", r)} disabled={running}>{r}</Chip>)}
              </div>
            </Field>

            <Field label={spec.cloud === "gcp" ? "APIs to enable" : "Resource providers to register"}
              hint={spec.cloud === "gcp" ? "APIs marked 'needs billing' won't switch on while no billing account is linked." : "Registering applies to the whole subscription."}>
              <div className="flex flex-wrap gap-2">
                {catalog.map((a) => (
                  <Chip key={a.id} on={spec.apis.includes(a.id) || (a.id === "compute.googleapis.com" && spec.network)} onClick={() => !a.required && toggleApi(a.id)} disabled={running || a.required}>
                    {a.label}{a.required ? " · required" : ""}{a.billing ? " · needs billing" : ""}
                  </Chip>
                ))}
              </div>
            </Field>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-sm font-semibold">Network (optional)</span>
                <Switch checked={spec.network} onCheckedChange={(v) => set("network", v)} disabled={running} />
              </label>
              {spec.network && (
                <Field label="Address range" htmlFor="cidr" error={show("cidr")} ok={!errs.cidr}
                  hint={spec.cloud === "gcp" ? "Custom-mode VPC with one subnet. Needs the Compute Engine API, which needs billing linked." : "VNet with one /24 'default' subnet."}>
                  <Input id="cidr" placeholder={spec.cloud === "gcp" ? "e.g. 10.10.0.0/20" : "e.g. 10.20.0.0/16"} value={spec.cidr} onChange={(e) => set("cidr", e.target.value)} disabled={running} />
                </Field>
              )}
            </div>
                </>
              )}

              {step === 3 && (
                <>
                  <dl className="divide-y rounded-xl border">
                    {summary.map(([k, v, at]) => (
                      <div key={k} className="flex items-center gap-4 px-4 py-2.5 text-sm">
                        <dt className="w-36 shrink-0 text-muted-foreground">{k}</dt>
                        <dd className="min-w-0 flex-1 truncate font-medium">{v}</dd>
                        <button type="button" onClick={() => go(at)} className="text-xs font-medium text-primary hover:underline">Edit</button>
                      </div>
                    ))}
                  </dl>
                  <div className="space-y-2">
                    <p className="text-sm font-semibold">What happens</p>
                    <ol className="flex flex-wrap items-center gap-1.5 text-xs">
                      {flow.map((f, i) => {
                        const Icon = STEP_ICON[f.id] ?? Check;
                        return (
                          <li key={f.id} className="flex items-center gap-1.5">
                            <span className={cn("inline-flex items-center gap-1 rounded-full border bg-card px-2 py-1", f.id === "network" && !spec.network && "opacity-50")} title={STEP_TEXT[f.id]}>
                              <Icon className="size-3.5 text-primary" />{f.label}
                            </span>
                            {i < flow.length - 1 && <ChevronRight className="size-3 text-muted-foreground" aria-hidden />}
                          </li>
                        );
                      })}
                      <li className="flex items-center gap-1.5">
                        <ChevronRight className="size-3 text-muted-foreground" aria-hidden />
                        <span className="inline-flex items-center gap-1 rounded-full border border-brick/30 bg-brick/10 px-2 py-1 font-semibold text-brick"><OctagonX className="size-3.5" />STOP</span>
                      </li>
                    </ol>
                    <p className="text-xs text-muted-foreground">Nothing is applied: no Terraform apply, no VMs, no GKE or AKS.</p>
                  </div>
                  <div className="space-y-3">
            <Field label="Mode" hint={connected ? `Live makes real API calls in ${cloudName} as ${me?.who}.` : sharedReady ? `Live uses the shared ${cloudName} connection (${shared?.who}), set up by an administrator.` : `Live opens a ${cloudName} sign-in window. The run then uses your own account.`}>
              <div className="flex flex-wrap gap-2">
                <Chip on={mode === "dry"} onClick={() => setMode("dry")} disabled={running}>Dry run</Chip>
                <Chip on={mode === "live"} onClick={() => chooseLive("live")} disabled={running}>
                  {signingIn ? "Waiting for sign-in… (click to reopen)" : connected ? "Live" : sharedReady ? `Live · shared ${account} connection` : `Live · sign in to ${spec.cloud === "gcp" ? "Google" : "Microsoft"}`}
                </Chip>
              </div>
            </Field>
            {connected && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
                <span><span className="font-medium">{me?.shared ? `Shared ${cloudName} connection` : `Signed in to ${cloudName}`}</span> as {me?.who}
                  {me?.shared && <span className="block text-xs text-muted-foreground">Projects are created by this {account} account and appear in its console. Activity records you as the person who ran it.</span>}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={signOutCloud} disabled={running}>{me?.shared ? "Stop using it" : `Sign out of ${spec.cloud === "gcp" ? "Google" : "Microsoft"}`}</Button>
              </div>
            )}
            {!connected && sharedReady && me?.configured && (
              <p className="text-xs text-muted-foreground">
                Prefer your own {account} account?{" "}
                <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => signInOwn("live")} disabled={running}>Sign in with my own {account} account</button>
              </p>
            )}
            {mode === "live" && entitled === false && (
              <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="flex-1">You don&apos;t have an entitlement to create {destLabel} yet. Dry run still works.</span>
              </p>
            )}
            {ent && !ent.admin && (mode === "live" ? entitled === false : !ent.any) && (
              ent.request ? (
                <p className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm" role="status">
                  <Check className="size-4 text-success" aria-hidden />
                  Access requested {new Date(ent.request.at).toLocaleDateString()}. An administrator will see it on the Entitlements page.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
                  <span className="flex-1 text-muted-foreground">Need to create real projects in {destLabel}?</span>
                  <Button type="button" size="sm" variant="outline" disabled={reqBusy} onClick={requestAccess}>
                    {reqBusy ? <Loader2 className="animate-spin" /> : null}Request access
                  </Button>
                </div>
              )
            )}
            {ent && !ent.admin && (
              <p className="text-xs text-muted-foreground">
                Your entitlements: {[...ent.orgs.map((o) => o.name), ...(ent.no_org ? ["No organization"] : []), ...(ent.azure ? ["Azure"] : [])].join(" · ") || "none yet (dry runs only)"}
              </p>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={stepMode} onCheckedChange={setStepMode} disabled={running} aria-label="Step by step" />
              <span>Step by step <span className="text-muted-foreground">: pause after each step so you can check it</span></span>
            </label>
            {needPasscode && (
              <Field label="Operator passcode" htmlFor="tok" hint="Live with the server's own credentials needs the passcode.">
                <Input id="tok" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} disabled={running} />
              </Field>
            )}
                  </div>
                </>
              )}
            </div>

            <div className="mt-8 flex items-center justify-between gap-3 border-t pt-5">
              <Button type="button" variant="ghost" onClick={() => setStep((n) => Math.max(0, n - 1))} disabled={step === 0 || running}>Back</Button>
              <span className="hidden text-center text-xs text-muted-foreground sm:block tabular-nums">{done} of {required.length} fields complete
                <span className="block text-[11px] opacity-80">Ctrl+Enter for {step < WIZ.length - 1 ? "next step" : "run"} · saved as you type</span>
              </span>
              {step < WIZ.length - 1 ? (
                <Button type="button" onClick={next}>Next: {WIZ[step + 1].title}<ChevronRight /></Button>
              ) : (
                <Button type="submit" size="lg" disabled={running || !opts || (mode === "live" && entitled === false)}>
                  {running && <Loader2 className="animate-spin" />}
                  {mode === "live" ? `Create ${container} (live)` : rows ? "Run dry run again" : "Run dry run"}
                </Button>
              )}
            </div>
          </form>

          <aside className="space-y-4 border-t bg-muted/30 p-5 lg:border-t-0 lg:border-l" aria-label="Preview">
            <div className="space-y-2">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Destination</p>
              <nav aria-label="Destination path" className="flex flex-wrap items-center gap-1 text-sm">
                {[["org", spec.org ? orgLabel(spec.org) : "", "organization"], ["env", spec.env, "environment"], ["app", spec.app, "application"], ["display_name", spec.project_id || spec.display_name, "project"]].map(([k, v, ph], i) => (
                  <React.Fragment key={k}>
                    {i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />}
                    <span key={v ? `${k}-on` : `${k}-off`} className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5",
                      v && !errs[k] ? "rca-pop bg-card font-medium shadow-sm ring-1 ring-border" : "border border-dashed text-muted-foreground italic")}>
                      {k === "display_name" ? <FolderPlus className="size-3.5" aria-hidden /> : <FolderTree className="size-3.5" aria-hidden />}{v || ph}
                    </span>
                  </React.Fragment>
                ))}
              </nav>
            </div>
            <ProjectTree nodes={tree} preview={{ cloud: spec.cloud, org: spec.org, env: spec.env, app: spec.app, project_id: spec.project_id || spec.display_name }} />
          </aside>
        </div>
      </div>

      {rows && !dryOpen && (
        <div className="rca-ts-in flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <span className={cn("grid size-7 place-items-center rounded-full", runOk ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>{runOk ? <Check className="size-4" /> : <ListChecks className="size-4" />}</span>
          <span className="flex-1">{runMode === "live" ? "Live run" : "Last dry run"}: <b>{spec.project_id || spec.display_name}</b>{running ? " is running" : runOk ? (runMode === "live" ? " was created" : " passed") : " didn't finish"}.</span>
          <Button size="sm" variant="outline" onClick={() => setDryOpen(true)}>{runMode === "live" ? "View live run" : "View dry run"}</Button>
        </div>
      )}
      {rows && dryOpen && (
      <RunShell modal live={runMode === "live"} title={`${runMode === "live" ? "Live run" : "Dry run"} · ${spec.project_id || spec.display_name}`} running={running} ok={runOk}
        pausedIdx={pausedAt ? rows.findIndex((r) => r.id === pausedAt) : -1} failedIdx={failedIdx} cancelling={cancelling}
        stepMode={stepMode} onStepMode={setStepMode} onResume={resume} onRetry={() => failedIdx !== null && retryFrom(failedIdx)}
        consoleUrl={spec.cloud === "gcp" ? `https://console.cloud.google.com/home/dashboard?project=${encodeURIComponent(spec.project_id)}` : "https://portal.azure.com/#browse/resourcegroups"}
        onStop={stopRun} path={`${CLOUD_LABEL[spec.cloud]} · ${orgLabel(spec.org)} / ${spec.env} / ${spec.app}`}
        rows={rows} elapsed={runT ? (runT.t1 ?? now) - runT.t0 : 0} checks={report ? { pass: report.passes, fix: report.warns } : null}
        name={spec.project_id || spec.display_name} container={container} onClose={() => setDryOpen(false)}
        onLive={() => { setDryOpen(false); setStep(WIZ.length - 1); chooseLive("live"); }}>
        <section ref={resultsRef} aria-label="Run" className="grid scroll-mt-6 gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] [&>*]:min-w-0">
          <div className="space-y-4">
            <RunDiagram spec={spec} rows={rows} ctx={runCtx} live={(runRef.current?.mode ?? mode) === "live"} />
            <ol className="divide-y border bg-card" aria-live="polite">
              {rows.map((r, i) => (
                <li key={r.id} className="p-4">
                  <div className="flex gap-3">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center" aria-hidden>{ICON[r.status]}</span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <p className={cn("font-semibold", r.status === "wait" && "text-muted-foreground")}>{i + 1}. {r.label}</p>
                        {r.t0 && (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {r.status === "pending" ? `waiting for ${spec.cloud === "gcp" ? "Google" : "Azure"} · attempt ${r.attempts ?? 1} · ` : ""}
                            {fmtDur((r.t1 ?? now) - r.t0)}
                          </span>
                        )}
                      </div>
                      {(r.status === "run" || r.status === "pending") && (
                        <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden><div className="rca-indeterminate h-full w-1/3 rounded-full bg-primary" /></div>
                      )}
                      {r.res?.summary && <p className={cn("text-sm", r.status === "failed" ? "text-brick" : "text-muted-foreground")}>{r.res.summary}</p>}
                      {!!r.res?.details?.length && (
                        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
                          {r.res.details.map(([k, v]) => (
                            <React.Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-all">{v}</dd></React.Fragment>
                          ))}
                        </dl>
                      )}
                      {failedIdx === i && !running && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brick/30 bg-brick/5 px-3 py-2">
                          <span className="text-sm">Finished steps are kept.</span>
                          <Button type="button" size="sm" onClick={() => retryFrom(i)}>Retry from this step</Button>
                        </div>
                      )}
                      {pausedAt === r.id && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2" role="status">
                          <span className="text-sm font-medium">Paused. Check the result, then continue.</span>
                          <Button type="button" size="sm" onClick={() => resume(true)}>Continue to step {i + 2}</Button>
                          <Button type="button" size="sm" variant="ghost" onClick={() => resume(false)}>Stop here</Button>
                        </div>
                      )}
                      {r.res?.commands && (
                        <details className="text-sm">
                          <summary className="cursor-pointer text-muted-foreground">Equivalent command{r.res.rest ? " and API call" : ""}</summary>
                          <CodeBlock code={r.res.commands + (r.res.rest ? `\n\n# ${r.res.rest}` : "")} className="mt-2" />
                        </details>
                      )}
                    </div>
                  </div>
                </li>
              ))}
              {stopped && (
                <li className="flex items-start gap-3 bg-ink p-4 text-slate-100">
                  <OctagonX className="mt-0.5 size-5 shrink-0 text-brick" aria-hidden />
                  <div>
                    <p className="font-bold">STOP</p>
                    <p className="text-sm opacity-85">
                      {ranSpec?.mode === "live" ? "Real calls ended here." : "Dry run: nothing was created."} Terraform was not applied. No VMs, GKE or AKS, and no billing account was linked.
                    </p>
                  </div>
                </li>
              )}
            </ol>
          </div>
          <div className="space-y-4">

          {stopped && ranSpec && (
            <Button variant="outline" render={<Link href={`/provision?mode=resource&target=${ranSpec.spec.cloud}:${encodeURIComponent(ranSpec.spec.project_id)}`} />} nativeButton={false}>
              Maintenance request for {ranSpec.spec.project_id}
            </Button>
          )}

          {stopped && ranSpec?.mode === "live" && (
            <div className="flex flex-wrap items-center gap-3">
              <DeleteRequestCard cloud={ranSpec.spec.cloud} projectId={ranSpec.spec.project_id} compact />
            </div>
          )}

          {(tf || cost || report) && (
            <Tabs defaultValue="report">
              <TabsList className="flex-wrap">
                <TabsTrigger value="report">SRE report</TabsTrigger>
                <TabsTrigger value="fix">Remediation plan</TabsTrigger>
                <TabsTrigger value="cost">Cost estimate</TabsTrigger>
                <TabsTrigger value="tf">Terraform</TabsTrigger>
              </TabsList>
              <TabsContent value="report" className="space-y-2">
                {report && ranSpec && report.by !== "claude" && aiOn && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                    <span className="text-muted-foreground">Scripted summary. Want the Advanced AI to write a fuller one?</span>
                    <Button type="button" size="sm" variant="outline" disabled={aiBusy} onClick={summarizeWithClaude}>
                      {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Summarize with Advanced AI
                    </Button>
                  </div>
                )}
                {report?.note && <p className="text-xs text-muted-foreground">{report.note}</p>}
                {surfaces.report?.root ? <A2SurfaceView surface={surfaces.report} onAction={() => {}} onChange={(sid, p, v) => setSurfaces((s) => ({ ...s, [sid]: { ...s[sid], data: setPath(s[sid].data, p, v) } }))} /> : <p className="text-sm text-muted-foreground">Not generated.</p>}
              </TabsContent>
              <TabsContent value="fix">
                {surfaces.remediation?.root ? <A2SurfaceView surface={surfaces.remediation} onAction={() => {}} onChange={() => {}} /> : <p className="text-sm text-muted-foreground">Not generated.</p>}
              </TabsContent>
              <TabsContent value="cost">
                {cost ? (
                  <div className="space-y-4 border bg-card p-4">
                    <p className="text-3xl font-bold">${cost.total.toFixed(2)} <span className="text-base font-medium text-muted-foreground">a month</span></p>
                    <ul className="divide-y text-sm">
                      {cost.items.map((c) => (
                        <li key={c.item} className="flex justify-between gap-4 py-2">
                          <span><b>{c.item}</b><span className="block text-muted-foreground">{c.note}</span></span>
                          <span className="font-semibold">${c.monthly.toFixed(2)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="text-sm">
                      <p className="font-semibold">What would start charges</p>
                      <ul className="list-disc pl-5 text-muted-foreground">{cost.later.map((l) => <li key={l}>{l}</li>)}</ul>
                    </div>
                    <p className="text-xs text-muted-foreground">{cost.basis}</p>
                  </div>
                ) : <p className="text-sm text-muted-foreground">Not generated.</p>}
              </TabsContent>
              <TabsContent value="tf">{tf ? <CodeBlock code={tf} /> : <p className="text-sm text-muted-foreground">Not generated.</p>}</TabsContent>
            </Tabs>
          )}
          </div>
        </section>
      </RunShell>
      )}
      {created && <CreatedDialog spec={created.spec} number={created.number} onClose={() => setCreated(null)} />}
    </div>
  );
}

/* Progress bar, clock, current step and the run controls shown above the step list. */
/* org → env → app → project, lighting up as the run finds or creates each level. */
function RunDiagram({ spec, rows, ctx, live }: { spec: ProjectSpec; rows: Row[]; ctx: Record<string, unknown>; live: boolean }) {
  const st = (id: string) => rows.find((r) => r.id === id)?.status ?? "wait";
  const fs = st("folders"), cs = st("create");
  const gcp = spec.cloud === "gcp";
  const realFolders = gcp && !!spec.org_id;
  const folders = (ctx.folders ?? {}) as { env?: string; app?: string };
  const C = "https://console.cloud.google.com";
  type N = { key: string; kind: string; name: string; state: "wait" | "active" | "done" | "label" | "failed"; href?: string; note?: string };
  const lvl = (s: StepStatus): N["state"] => s === "done" || s === "warn" ? "done" : s === "run" || s === "pending" ? "active" : s === "failed" ? "failed" : "wait";
  const folderState = (): N["state"] => realFolders ? lvl(fs) : fs === "wait" || fs === "run" || fs === "pending" ? lvl(fs) : fs === "failed" ? "failed" : "label";
  const nodes: N[] = [
    { key: "org", kind: gcp ? "Organization" : "Organization tag", name: spec.org_id ? spec.org || spec.org_id : gcp ? "No organization" : spec.org || "organization",
      state: spec.org_id || !gcp ? folderState() : fs === "wait" ? "wait" : "done",
      href: live && spec.org_id ? `${C}/cloud-resource-manager?organizationId=${spec.org_id}` : undefined,
      note: gcp && !spec.org_id ? "top level" : undefined },
    { key: "env", kind: realFolders ? "Env folder" : gcp ? "Env label" : "Env tag", name: spec.env || "env", state: folderState(),
      href: live && realFolders && folders.env ? `${C}/cloud-resource-manager?folder=${folders.env}` : undefined },
    { key: "app", kind: realFolders ? "App folder" : gcp ? "App label" : "App tag", name: spec.app || "app", state: folderState(),
      href: live && realFolders && folders.app ? `${C}/cloud-resource-manager?folder=${folders.app}` : undefined },
    { key: "project", kind: gcp ? "Project" : "Resource group", name: spec.project_id || spec.display_name, state: lvl(cs),
      href: live && cs === "done" ? (gcp ? `${C}/home/dashboard?project=${encodeURIComponent(spec.project_id)}` : "https://portal.azure.com/#browse/resourceGroups") : undefined },
  ];
  const style: Record<N["state"], string> = {
    wait: "border-dashed text-muted-foreground",
    active: "border-primary ring-4 ring-primary/15 animate-pulse",
    done: "border-emerald-500/50 bg-emerald-500/5",
    label: "border-dashed border-slate-400/60 bg-muted/40",
    failed: "border-brick/50 bg-brick/5",
  };
  const icon = (n: N) => n.state === "done" ? <Check className="size-3.5 text-success" aria-label="ready" />
    : n.state === "active" ? <Loader2 className="size-3.5 animate-spin text-primary" aria-label="working" />
    : n.state === "failed" ? <CircleX className="size-3.5 text-brick" aria-label="failed" />
    : null;
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm" aria-label="Where the project goes">
      <p className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">Structure</p>
      <ol className="space-y-1.5">
        {nodes.map((n, i) => (
          <li key={n.key} className="relative flex items-center" style={{ paddingLeft: i * 20 }}>
            {i > 0 && <span className="absolute top-0 h-1/2 w-3 rounded-bl border-b border-l border-muted-foreground/40" style={{ left: i * 20 - 13 }} aria-hidden />}
            <div className={cn("flex w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2 transition-colors duration-500", style[n.state])}>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[11px] text-muted-foreground">{n.kind}{n.note ? ` · ${n.note}` : ""}</span>
                <p className="truncate text-sm font-medium" title={n.name}>{n.name}</p>
              </div>
              {n.href && <a href={n.href} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">Open in {gcp ? "console" : "portal"} ↗</a>}
              <span className="grid size-4 shrink-0 place-items-center">{icon(n)}</span>
            </div>
          </li>
        ))}
      </ol>
      {gcp && !spec.org_id && (
        <p className="mt-3 text-xs text-muted-foreground">
          Google Cloud only allows folders inside an organization, so under &ldquo;No organization&rdquo; the env and app levels are saved as labels on the project and shown in the Project folders tree.
        </p>
      )}
    </div>
  );
}

/* A dry run plays in a popup over the whole window (rendered on document.body, so page animations
   can't trap it inside the content area). Header, a live progress panel with every step named,
   the details in a scrolling body, and the actions in a footer that stays put.
   A live run stays on the page (it can pause, stop and retry), so the shell is just a wrapper then. */
function RunShell({ modal, live = false, title, running, ok, name, container, onClose, onLive, onStop, children, rows, elapsed, checks, path,
  pausedIdx = -1, failedIdx = null, cancelling = false, stepMode = false, onStepMode, onResume, onRetry, consoleUrl }: {
  modal: boolean; live?: boolean; title: string; running: boolean; ok: boolean; name: string; container: string; onClose: () => void; onLive: () => void; onStop: () => void; children: React.ReactNode;
  rows: Row[]; elapsed: number; checks: { pass: number; fix: number } | null; path: string;
  pausedIdx?: number; failedIdx?: number | null; cancelling?: boolean; stepMode?: boolean; onStepMode?: (v: boolean) => void;
  onResume?: (go: boolean) => void; onRetry?: () => void; consoleUrl?: string;
}) {
  const cloudName = container === "project" ? "Google Cloud" : "Azure";
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  React.useEffect(() => {
    if (!modal) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [modal, onClose]);
  if (!modal) return <>{children}</>;
  if (!mounted) return null;
  const finished = !running;
  return createPortal(
    <div className="rca-modal-bg fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-md sm:p-6"
      onMouseDown={(e) => { if (e.target === e.currentTarget && finished) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="dry-h"
        className="rca-modal-in relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl sm:max-h-[calc(100dvh-3rem)]">
        {/* Header */}
        <header className="flex shrink-0 items-center gap-3 border-b bg-card px-5 py-3.5">
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", finished ? (ok ? "bg-success/15 text-success" : "bg-amber-500/15 text-amber-600") : "bg-primary/10 text-primary")}>
            {finished ? (ok ? <Check className="size-5" /> : <TriangleAlert className="size-5" />) : <Loader2 className="size-5 animate-spin" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="dry-h" className="truncate font-semibold">{title}</h2>
            <p className="truncate text-xs text-muted-foreground">{path}</p>
          </div>
          {live ? (
            <span className="hidden items-center gap-2 rounded-full border border-brick/30 bg-brick/10 px-2.5 py-1 text-xs font-semibold text-brick sm:inline-flex">
              <span className="relative flex size-2" aria-hidden>
                {running && <span className="absolute inline-flex size-full animate-ping rounded-full bg-brick opacity-60" />}
                <span className="relative inline-flex size-2 rounded-full bg-brick" />
              </span>
              LIVE · real changes in {cloudName}
            </span>
          ) : (
            <span className="hidden items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground sm:inline-flex">
              <Eye className="size-3.5" aria-hidden />Rehearsal · nothing is created
            </span>
          )}
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close and go back to the form"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none">
            <X className="size-4" />
          </button>
        </header>

        {/* Body: progress panel, then the details */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DryHero rows={rows} running={running} ok={ok} name={name} container={container} elapsed={elapsed} checks={checks} live={live} paused={pausedIdx >= 0} cancelling={cancelling} />
          {(finished || live) && (
            <div className="rca-ts-in border-t px-4 py-5 sm:px-6">
              <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{live && !finished ? `What ${cloudName} has answered so far` : "Step results, structure and reports"}</p>
              {children}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t bg-card px-5 py-3">
          {live ? (
            <>
              <p className="min-w-0 flex-1 text-sm text-muted-foreground" aria-live="polite">
                {cancelling ? <>Stopping after this step…</>
                  : pausedIdx >= 0 ? <><b className="text-foreground">Paused after step {pausedIdx + 1}.</b> Check the result, then continue.</>
                  : !finished ? <>Making real calls to {cloudName}. You can close this window; the run keeps going.</>
                  : ok ? <><b className="text-foreground">{name}</b> is created and stopped for review.</>
                  : failedIdx !== null ? <>Finished steps are kept. Fix the cause, then retry.</>
                  : <>The run stopped. Nothing after the last finished step was changed.</>}
              </p>
              {running && pausedIdx < 0 && onStepMode && (
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input type="checkbox" className="size-4 accent-primary" checked={stepMode} onChange={(e) => onStepMode(e.target.checked)} />
                  Pause after each step
                </label>
              )}
              {pausedIdx >= 0 ? (
                <>
                  <Button variant="outline" onClick={() => onResume?.(false)}>Stop here</Button>
                  <Button onClick={() => onResume?.(true)}>Continue to step {pausedIdx + 2}<ChevronRight className="size-4" /></Button>
                </>
              ) : running ? (
                <Button variant="outline" onClick={onStop} disabled={cancelling} className="border-brick/40 text-brick hover:bg-brick/10">
                  {cancelling ? <Loader2 className="size-4 animate-spin" /> : <OctagonX className="size-4" />}{cancelling ? "Stopping…" : "Stop"}
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={onClose}>Close</Button>
                  {ok && consoleUrl && <a href={consoleUrl} target="_blank" rel="noreferrer" className={buttonVariants()}>Open in {container === "project" ? "Google Cloud console" : "Azure portal"} ↗</a>}
                  {!ok && failedIdx !== null && onRetry && <Button onClick={onRetry}>Retry from step {failedIdx + 1}</Button>}
                </>
              )}
            </>
          ) : (
            <>
              <p className="min-w-0 flex-1 text-sm text-muted-foreground" aria-live="polite">
                {!finished ? <>Checking every step. Nothing is created in {cloudName}.</>
                  : ok ? <>Ready. <b className="text-foreground">Create it live</b> runs the same steps for real.</>
                  : <>Fix the step that stopped, then run the dry run again.</>}
              </p>
              {!finished ? (
                <Button variant="outline" onClick={onStop}><OctagonX className="size-4" />Stop</Button>
              ) : (
                <>
                  <Button variant="outline" onClick={onClose}>Back to form</Button>
                  {ok && <Button onClick={onLive}>Create it live<ChevronRight className="size-4" /></Button>}
                </>
              )}
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/* Shown when a live run finishes: the new project's name, ID and where it is, with a console link. */
function CreatedDialog({ spec, number, onClose }: { spec: ProjectSpec; number: string; onClose: () => void }) {
  const okRef = React.useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  React.useEffect(() => {
    okRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [onClose, mounted]);
  if (!mounted) return null;
  const gcp = spec.cloud === "gcp";
  const url = gcp ? `https://console.cloud.google.com/home/dashboard?project=${encodeURIComponent(spec.project_id)}` : "https://portal.azure.com/#browse/resourcegroups";
  const dots = ["#2563eb", "#06b6d4", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#2563eb", "#10b981", "#06b6d4", "#f59e0b"];
  const rows: [string, React.ReactNode][] = [
    ...(gcp ? [["Project ID", <span key="id" className="font-mono text-xs">{spec.project_id}</span>] as [string, React.ReactNode]] : []),
    ...(gcp && number ? [["Project number", <span key="no" className="font-mono text-xs">{number}</span>] as [string, React.ReactNode]] : []),
    ["Location", `${orgLabel(spec.org)} / ${spec.env} / ${spec.app}`],
    ["Region", spec.region],
    ["Cloud", gcp ? "Google Cloud" : "Microsoft Azure"],
  ];
  return createPortal(
    <div className="rca-modal-bg fixed inset-0 z-[60] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-md" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="created-h" className="rca-modal-in relative w-full max-w-lg overflow-hidden rounded-2xl border bg-background shadow-2xl">
        <div className="relative bg-gradient-to-br from-[#0b1530] via-[#10224a] to-[#0b3a4a] px-6 pt-8 pb-6 text-center text-white">
          <div className="pointer-events-none absolute inset-x-0 top-14 flex justify-center" aria-hidden>
            {dots.map((c, i) => <span key={i} className="rca-tour-burst absolute size-2 rounded-full" style={{ background: c, animationDelay: `${(i % 3) * 60}ms`, ["--dx" as string]: `${Math.cos((i / dots.length) * 6.28) * 110}px`, ["--dy" as string]: `${Math.sin((i / dots.length) * 6.28) * 70}px` }} />)}
          </div>
          <span className="rca-pop mx-auto grid size-16 place-items-center rounded-full bg-success text-white shadow-lg shadow-success/30"><Check className="size-9" /></span>
          <p className="mt-4 text-xs font-semibold tracking-[0.18em] text-cyan-300 uppercase">Live run complete</p>
          <h2 id="created-h" className="mt-1 text-2xl font-semibold">{gcp ? "Project created" : "Resource group created"}</h2>
          <p className="mt-1 truncate text-lg font-medium text-cyan-200">{spec.display_name}</p>
        </div>
        <div className="space-y-4 p-6">
          <dl className="divide-y rounded-xl border text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 truncate text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            The run stopped for review: no billing account linked and no Terraform applied. It&apos;s recorded on the Activity page.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>Open in {gcp ? "Google Cloud console" : "Azure portal"} ↗</a>
            <Button ref={okRef} onClick={onClose}>Done</Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* The live part of the dry-run popup: a progress ring with the step being checked, and every step
   listed by name with its state. At the end: the result, time and SRE checks. Real step results
   only; the pacing just keeps each step on screen long enough to see. */
function DryHero({ rows, running, ok, name, container, elapsed, checks, live = false, paused = false, cancelling = false }: {
  rows: Row[]; running: boolean; ok: boolean; name: string; container: string; elapsed: number;
  checks: { pass: number; fix: number } | null; live?: boolean; paused?: boolean; cancelling?: boolean;
}) {
  const cloudName = container === "project" ? "Google" : "Azure";
  const total = rows.length;
  const notRun = (r: Row) => r.status === "skipped" && !!r.res?.summary?.startsWith("Not run");
  const done = rows.filter((r) => r.status === "done" || r.status === "warn" || (r.status === "skipped" && !notRun(r))).length;
  const cur = rows.find((r) => r.status === "run" || r.status === "pending");
  const failed = rows.find((r) => r.status === "failed");
  const pct = total ? done / total : 0;
  const finished = !running;
  const R = 34, C = 2 * Math.PI * R;
  const tone = finished ? (ok ? "#10b981" : "#f59e0b") : "#2563eb";
  const dots = ["#2563eb", "#06b6d4", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#2563eb", "#10b981", "#06b6d4", "#f59e0b"];
  const stats: [string, React.ReactNode][] = [
    ["Steps", <><b>{done}</b><span className="text-muted-foreground"> / {total}</span></>],
    ["Time", fmtDur(elapsed)],
    ["SRE checks", checks ? <><b className="text-success">{checks.pass} pass</b><span className="text-muted-foreground"> · </span><b className="text-amber-600 dark:text-amber-400">{checks.fix} to fix</b></> : "—"],
    ["Created", live
      ? (finished && ok ? <b key="c" className="text-success">{name}</b> : <span key="c" className="text-muted-foreground">{finished ? "Not finished" : "In progress…"}</span>)
      : <b key="c" className="text-foreground">Nothing</b>],
  ];
  return (
    <div className={cn("relative overflow-hidden px-5 py-6 transition-colors duration-500 sm:px-6", finished ? (ok ? "bg-success/[0.06]" : "bg-amber-500/[0.06]") : "bg-primary/[0.035]")}>
      {finished && ok && (
        <div className="pointer-events-none absolute top-[4.25rem] left-[4.25rem]" aria-hidden>
          {dots.map((c, i) => <span key={i} className="rca-tour-burst absolute size-2 rounded-full" style={{ background: c, animationDelay: `${(i % 3) * 60}ms`, ["--dx" as string]: `${Math.cos((i / dots.length) * 6.28) * 70}px`, ["--dy" as string]: `${Math.sin((i / dots.length) * 6.28) * 55}px` }} />)}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Left: ring + what's happening */}
        <div className="flex flex-col justify-center gap-5">
          <div className="flex items-center gap-5">
            <div className="relative grid size-[96px] shrink-0 place-items-center" role="progressbar" aria-label={live ? "Live run progress" : "Dry run progress"} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
              <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden>
                <circle cx="40" cy="40" r={R} fill="none" stroke="currentColor" strokeWidth="6" className="text-muted" />
                <circle cx="40" cy="40" r={R} fill="none" stroke={tone} strokeWidth="6" strokeLinecap="round"
                  strokeDasharray={C} strokeDashoffset={C * (1 - pct)} style={{ transition: "stroke-dashoffset .5s ease-out, stroke .4s" }} />
              </svg>
              {finished && ok ? <span className="rca-pop grid size-12 place-items-center rounded-full bg-success text-white"><Check className="size-7" /></span>
                : <span className="text-xl font-bold tabular-nums">{Math.round(pct * 100)}%</span>}
            </div>
            <div className="min-w-0 flex-1" aria-live="polite">
              {!finished ? (
                <>
                  <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                    {cancelling ? "Stopping…" : paused ? `Paused after step ${done}` : `${live ? "Live · " : ""}Step ${Math.min(done + 1, total)} of ${total}`}
                  </p>
                  <p key={cur?.id ?? rows[done]?.id} className="rca-ts-in mt-0.5 text-xl font-semibold">{paused ? `Next: ${rows[done]?.label ?? "finish"}` : cur?.label ?? rows[done]?.label ?? "Finishing…"}</p>
                  <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                    {cur?.status === "pending" ? `Waiting for ${cloudName} · attempt ${cur.attempts ?? 1} · ` : `${name} · `}{fmtDur(elapsed)}
                  </p>
                </>
              ) : ok ? (
                <>
                  <p className="text-xs font-semibold tracking-wide text-success uppercase">{live ? "Live run complete" : "Dry run passed"}</p>
                  <p className="rca-ts-in mt-0.5 text-xl font-semibold">{live ? `${name} is created` : `${name} is ready`}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{live ? `Created in ${container === "project" ? "Google Cloud" : "Azure"} and stopped for review. Recorded on the Activity page.` : `Every step checked out. Create the ${container} for real with Live.`}</p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold tracking-wide text-amber-600 uppercase">{live ? "Live run stopped" : "Dry run stopped"}</p>
                  <p className="rca-ts-in mt-0.5 text-xl font-semibold">{failed ? failed.label : live ? "Stopped before the end" : "Not finished"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{live ? (failed ? "Steps that finished are kept. Retry picks up from here." : "Nothing after the last finished step was changed.") : "Fix it in the form, then run the dry run again."}</p>
                </>
              )}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {stats.map(([k, v]) => (
              <div key={k} className="rounded-xl border bg-card px-3 py-2">
                <dt className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{k}</dt>
                <dd className="mt-0.5 text-sm tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Right: every step, named */}
        <ol className="grid content-start gap-1 rounded-xl border bg-card p-2 sm:grid-cols-2 lg:grid-cols-1" aria-label="Steps">
          {rows.map((r, i) => {
            const st = notRun(r) ? "wait" : r.status === "done" || r.status === "skipped" ? "ok" : r.status === "warn" ? "warn" : r.status === "failed" ? "bad" : r.status === "run" || r.status === "pending" ? "now" : "wait";
            return (
              <li key={r.id} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors duration-300",
                st === "now" && "bg-primary/10 font-medium text-foreground", st === "wait" && "text-muted-foreground")}>
                <span className={cn("relative grid size-5 shrink-0 place-items-center rounded-full border-2 text-[10px] font-bold transition-all duration-300",
                  st === "ok" && "rca-pop border-success bg-success text-white",
                  st === "warn" && "rca-pop border-amber-500 bg-amber-500 text-white",
                  st === "bad" && "border-brick bg-brick text-white",
                  st === "now" && "border-primary bg-primary/10 text-primary",
                  st === "wait" && "border-border bg-background")}>
                  {st === "ok" || st === "warn" ? <Check className="size-3" /> : st === "bad" ? <X className="size-3" /> : i + 1}
                  {st === "now" && <span className="rca-tour-halo absolute inset-0 rounded-full" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.t0 && r.t1 && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{fmtDur(r.t1 - r.t0)}</span>}
                {st === "now" && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden />}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
