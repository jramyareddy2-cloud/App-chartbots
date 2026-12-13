"use client";

import * as React from "react";
import Link from "next/link";
import { BadgeCheck, Building2, Check, ChevronDown, Cloud as CloudIcon, Copy, FolderOpen, Hand, Loader2, LogIn, Plus, Search, Users, X } from "lucide-react";
import { toast } from "sonner";
import { PageBanner } from "@/components/page-banner";
import { SharedConnection } from "@/components/shared-connection";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { AccessRequest, Entitlement } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Account { email: string; name: string; status: "pending" | "approved" | "disabled"; cloud_email?: string }
type Org = { id: string; name: string };

const blank = (email: string): Entitlement => ({ email, orgs: [], no_org: false, azure: false });
const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";

function Toggle({ on, disabled, onClick, icon: Icon, children }: { on: boolean; disabled?: boolean; onClick: () => void; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={onClick}
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50",
        on ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:border-foreground/30 hover:text-foreground")}>
      {on ? <Check className="size-3.5" aria-hidden /> : <Icon className="size-3.5" aria-hidden />}{children}
    </button>
  );
}

export function EntitlementsAdmin() {
  const [accounts, setAccounts] = React.useState<Account[] | null>(null);
  const [ents, setEnts] = React.useState<Record<string, Entitlement>>({});
  const [googleOrgs, setGoogleOrgs] = React.useState<Org[]>([]);
  const [signedIn, setSignedIn] = React.useState<boolean | null>(null);
  const [extra, setExtra] = React.useState<Org[]>([]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const [addOrg, setAddOrg] = React.useState({ id: "", name: "" });
  const [ceEdit, setCeEdit] = React.useState<string | null>(null);
  const [ceVal, setCeVal] = React.useState("");
  const [ceBusy, setCeBusy] = React.useState(false);
  const [requests, setRequests] = React.useState<AccessRequest[]>([]);

  async function saveCloudEmail(a: Account) {
    const v = ceVal.trim().toLowerCase();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { toast.error("Enter a valid email, or leave it empty to clear it."); return; }
    setCeBusy(true);
    try {
      const r = await fetch("/auth/admin/accounts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cloud_email", email: a.email, cloud_email: v }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.detail ?? "Couldn't save the entitlement email."); return; }
      setAccounts((xs) => xs?.map((x) => (x.email === a.email ? { ...x, cloud_email: v || undefined } : x)) ?? xs);
      setCeEdit(null);
      toast.success(v ? `Entitlement email for ${a.name} set to ${v}` : `Entitlement email for ${a.name} cleared`);
    } finally { setCeBusy(false); }
  }

  const loadOrgs = React.useCallback(() => api.gcpOrgs().then((r) => { setSignedIn(r.signed_in); setGoogleOrgs(r.orgs); }).catch(() => setSignedIn(false)), []);
  const load = React.useCallback(async () => {
    const [a, e, r] = await Promise.all([
      fetch("/auth/admin/accounts", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { accounts: [] })),
      api.entitlements().catch(() => ({ entitlements: {} })),
      api.accessRequests().catch(() => ({ requests: [] as AccessRequest[] })),
    ]);
    setRequests(r.requests);
    setAccounts((a.accounts as Account[]).filter((x) => x.status !== "disabled"));
    setEnts(e.entitlements);
  }, []);
  React.useEffect(() => {
    load(); loadOrgs();
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("rca-cloud-signin") : null;
    if (bc) bc.onmessage = () => loadOrgs();
    return () => bc?.close();
  }, [load, loadOrgs]);

  // Every organization we know about: the admin's Google sign-in, ones already granted, and ones added by ID.
  const orgs = React.useMemo(() => {
    const m = new Map<string, Org>();
    for (const o of [...googleOrgs, ...Object.values(ents).flatMap((e) => e.orgs), ...extra]) if (!m.has(o.id)) m.set(o.id, o);
    return [...m.values()];
  }, [googleOrgs, ents, extra]);

  async function save(email: string, next: Entitlement) {
    setBusy(email);
    try {
      const row = await api.setEntitlement({ email, orgs: next.orgs, no_org: next.no_org, azure: next.azure });
      setEnts((e) => ({ ...e, [email]: row }));
      toast.success(`Entitlements updated for ${email}.`);
      if (row.orgs.length || row.no_org || row.azure) setRequests((rs) => rs.filter((x) => x.email !== email));
      window.dispatchEvent(new Event("rca-entitlements-changed"));
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  const toggleOrg = (email: string, o: Org) => {
    const cur = ents[email] ?? blank(email);
    const has = cur.orgs.some((x) => x.id === o.id);
    save(email, { ...cur, orgs: has ? cur.orgs.filter((x) => x.id !== o.id) : [...cur.orgs, o] });
  };
  const flip = (email: string, k: "no_org" | "azure") => { const cur = ents[email] ?? blank(email); save(email, { ...cur, [k]: !cur[k] }); };

  function signIn() {
    const w = window.open("/auth/cloud/gcp/start", "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
  }

  const list = (accounts ?? []).filter((a) => !q || `${a.name} ${a.email}`.toLowerCase().includes(q.toLowerCase()));
  const all = accounts ?? [];
  const e = (a: Account) => ents[a.email] ?? blank(a.email);
  const count = {
    org: all.filter((a) => e(a).orgs.length).length,
    noOrg: all.filter((a) => e(a).no_org).length,
    none: all.filter((a) => !e(a).orgs.length && !e(a).no_org && !e(a).azure).length,
  };

  return (
    <div className="space-y-6">
      <PageBanner eyebrow="Entitlements" title="Who can create projects where" icon={BadgeCheck}
        text="Give each person access to create real projects in your organization, without an organization, or on Azure. Without an entitlement, people can still try New project in Dry run, which creates nothing."
        stats={[
          { label: "People", value: all.length },
          { label: "Organization access", value: count.org, tone: count.org ? "ok" : undefined },
          { label: "No organization", value: count.noOrg },
          { label: "Dry runs only", value: count.none, tone: count.none ? "warn" : undefined },
        ]} />

      {requests.length > 0 && (
        <section className="rca-ts-in rounded-2xl border border-amber-400/50 bg-amber-50/60 dark:bg-amber-500/10" aria-labelledby="req-h">
          <div className="flex items-center gap-3 px-5 pt-4 pb-2">
            <span className="grid size-9 place-items-center rounded-lg bg-amber-400/20 text-amber-700 dark:text-amber-300" aria-hidden><Hand className="size-4" /></span>
            <div>
              <h2 id="req-h" className="font-semibold">Waiting for access <span className="ml-1 rounded-full bg-amber-400 px-2 text-xs font-semibold text-ink">{requests.length}</span></h2>
              <p className="text-sm text-muted-foreground">These people asked to create real projects. Turn on what they need under People; the request closes by itself.</p>
            </div>
          </div>
          <ul className="divide-y divide-amber-400/30 px-5">
            {requests.map((r) => {
              const acc = all.find((a) => a.email === r.email);
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{acc?.name ? `${acc.name} · ` : ""}<span className="text-muted-foreground">{r.email}</span></p>
                    <p className="text-xs text-muted-foreground">
                      Asked for {r.wants.length ? r.wants.map(wantLabel).join(", ") : "access"} · {new Date(r.at).toLocaleString()}
                      {r.note && <> · &ldquo;{r.note}&rdquo;</>}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => { setQ(r.email); setOpen(r.email); document.getElementById("people-h")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Set access</Button>
                  <Button size="sm" variant="ghost" onClick={async () => {
                    try { await api.dismissAccessRequest(r.id); setRequests((rs) => rs.filter((x) => x.id !== r.id)); window.dispatchEvent(new Event("rca-entitlements-changed")); toast("Request dismissed."); }
                    catch (err) { toast.error((err as Error).message); }
                  }}><X className="size-4" />Dismiss</Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <SharedConnection />

      <section className="rounded-2xl border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
          <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Building2 className="size-4" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Organizations you can grant</h2>
            <p className="text-sm text-muted-foreground">
              {signedIn ? "From your Google Cloud sign-in, plus any you added by ID." : "Sign in to Google to load your organizations, or add one by its ID."}
            </p>
          </div>
          {signedIn === false && <Button size="sm" variant="outline" onClick={signIn}><LogIn className="size-4" />Sign in to Google</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 p-5">
          {orgs.map((o) => (
            <span key={o.id} className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-3 py-1 text-sm">
              <Building2 className="size-3.5 text-muted-foreground" aria-hidden />{o.name}<span className="font-mono text-xs text-muted-foreground">{o.id}</span>
            </span>
          ))}
          {!orgs.length && <span className="text-sm text-muted-foreground">No organizations yet.</span>}
          <form className="ml-auto flex flex-wrap items-center gap-2" onSubmit={(ev) => {
            ev.preventDefault();
            if (!/^\d{6,20}$/.test(addOrg.id.trim())) return toast.error("An organization ID is a number, for example 746910107155.");
            setExtra((x) => [...x, { id: addOrg.id.trim(), name: addOrg.name.trim() || addOrg.id.trim() }]); setAddOrg({ id: "", name: "" });
          }}>
            <label htmlFor="org-id" className="sr-only">Organization ID</label>
            <Input id="org-id" placeholder="Organization ID" inputMode="numeric" className="h-8 w-40" value={addOrg.id} onChange={(ev) => setAddOrg({ ...addOrg, id: ev.target.value })} />
            <label htmlFor="org-name" className="sr-only">Name</label>
            <Input id="org-name" placeholder="Name (optional)" className="h-8 w-40" value={addOrg.name} onChange={(ev) => setAddOrg({ ...addOrg, name: ev.target.value })} />
            <Button type="submit" size="sm" variant="outline"><Plus className="size-4" />Add</Button>
          </form>
        </div>
      </section>

      <section className="rounded-2xl border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
          <h2 id="people-h" className="flex-1 scroll-mt-6 font-semibold">People</h2>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="ent-q" className="sr-only">Search people</label>
            <Input id="ent-q" placeholder="Search people" className="h-8 w-56 pl-8" value={q} onChange={(ev) => setQ(ev.target.value)} />
          </div>
        </div>
        {!accounts ? (
          <p className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading…</p>
        ) : !all.length ? (
          <EmptyState icon={Users} title="No accounts yet" hint={<>People appear here after they use Create an account. Approve them on the <Link href="/users" className="text-primary hover:underline">Users</Link> page.</>} />
        ) : (
          <ul className="divide-y">
            {list.map((a) => {
              const x = e(a);
              const none = !x.orgs.length && !x.no_org && !x.azure;
              return (
                <li key={a.email} className={cn("space-y-3 px-5 py-4", requests.some((r) => r.email === a.email) && "bg-amber-50/60 dark:bg-amber-500/10")}>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-400 text-xs font-semibold text-white" aria-hidden>{initials(a.name)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{a.name}</p>
                      <p className="truncate text-sm text-muted-foreground">{a.email}</p>
                      {ceEdit === a.email ? (
                        <form className="mt-1.5 flex max-w-md flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); saveCloudEmail(a); }}>
                          <label htmlFor={`ce-${a.email}`} className="sr-only">Entitlement email for {a.name}</label>
                          <Input id={`ce-${a.email}`} type="email" autoFocus value={ceVal} onChange={(ev) => setCeVal(ev.target.value)}
                            placeholder="their Google or Microsoft account" className="h-8 min-w-0 flex-1 text-sm" />
                          <Button type="submit" size="sm" className="h-8" disabled={ceBusy}>{ceBusy ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}</Button>
                          <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setCeEdit(null)}>Cancel</Button>
                        </form>
                      ) : (
                        <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                          <BadgeCheck className="size-3.5 shrink-0" aria-hidden />Entitlement email:{" "}
                          {a.cloud_email ? <span className="font-medium text-foreground">{a.cloud_email}</span> : <span className="text-amber-700 dark:text-amber-300">not given yet</span>}
                          <button type="button" data-ce-edit={a.email} className="ml-1 font-medium text-primary underline-offset-2 hover:underline"
                            onClick={() => { setCeEdit(a.email); setCeVal(a.cloud_email ?? ""); }}>
                            {a.cloud_email ? "Change" : "Add"}
                          </button>
                        </p>
                      )}
                    </div>
                    {a.status === "pending" && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">Waiting for approval</span>}
                    <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium",
                      none ? "text-muted-foreground" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300")}>
                      {none ? "Dry runs only" : "Can create projects"}
                    </span>
                    {busy === a.email && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Saving" />}
                  </div>
                  <div className="flex flex-wrap gap-2 pl-12" role="group" aria-label={`Entitlements for ${a.email}`}>
                    {orgs.map((o) => (
                      <Toggle key={o.id} icon={Building2} on={x.orgs.some((y) => y.id === o.id)} disabled={busy === a.email} onClick={() => toggleOrg(a.email, o)}>{o.name}</Toggle>
                    ))}
                    <Toggle icon={FolderOpen} on={x.no_org} disabled={busy === a.email} onClick={() => flip(a.email, "no_org")}>No organization</Toggle>
                    <Toggle icon={CloudIcon} on={x.azure} disabled={busy === a.email} onClick={() => flip(a.email, "azure")}>Azure resource groups</Toggle>
                  </div>
                  {x.orgs.length > 0 && (
                    <div className="pl-12">
                      <button type="button" onClick={() => setOpen(open === a.email ? null : a.email)} aria-expanded={open === a.email}
                        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                        <ChevronDown className={cn("size-4 transition-transform", open === a.email && "rotate-180")} aria-hidden />Google Cloud roles they also need
                      </button>
                      {open === a.email && <GoogleRoles email={a.cloud_email ?? a.email} given={!!a.cloud_email} orgs={x.orgs} />}
                    </div>
                  )}
                  {x.updated_by && <p className="pl-12 text-xs text-muted-foreground">Last changed by {x.updated_by}{x.updated_at ? ` on ${new Date(x.updated_at).toLocaleDateString()}` : ""}</p>}
                </li>
              );
            })}
            {!list.length && <li className="p-5 text-sm text-muted-foreground">Nobody matches “{q}”.</li>}
          </ul>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        Administrators can create projects anywhere. Entitlements apply to Live runs; Dry runs are open to everyone because they create nothing.
      </p>
    </div>
  );
}

function GoogleRoles({ email, given, orgs }: { email: string; given: boolean; orgs: Org[] }) {
  const cmd = orgs.map((o) => [
    `gcloud organizations add-iam-policy-binding ${o.id} --member="user:${email}" --role="roles/resourcemanager.projectCreator"`,
    `gcloud organizations add-iam-policy-binding ${o.id} --member="user:${email}" --role="roles/resourcemanager.folderAdmin"`,
  ].join("\n")).join("\n");
  return (
    <div className="mt-2 space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <p className="text-muted-foreground">
        R-Cloud-AI lets them start the run; Google Cloud must also let their Google account create projects and folders in your organization.
        Run this once in Cloud Shell. {given
          ? <>It uses their entitlement email, <b className="text-foreground">{email}</b>.</>
          : <>They haven&apos;t given an entitlement email, so this uses their sign-in email; change it if they use a different Google account.</>}
      </p>
      <div className="relative">
        <pre className="overflow-x-auto rounded-md bg-ink p-3 pr-12 font-mono text-xs text-slate-200">{cmd}</pre>
        <button type="button" onClick={() => navigator.clipboard.writeText(cmd).then(() => toast.success("Copied."))} aria-label="Copy commands"
          className="absolute top-2 right-2 rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"><Copy className="size-4" /></button>
      </div>
    </div>
  );
}

/** "org:<id>|<name>" → the name; "no_org" / "azure" → readable words. */
function wantLabel(w: string) {
  if (w === "no_org") return "No organization";
  if (w === "azure") return "Azure";
  if (w.startsWith("org:")) return w.slice(4).split("|")[1] || w.slice(4).split("|")[0];
  return w;
}
