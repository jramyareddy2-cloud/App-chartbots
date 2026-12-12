"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { BadgeCheck, CloudCog, FolderPlus, History, KeyRound, Loader2, LogIn, LogOut, Pencil, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { CapsLockHint, StrengthMeter, useCapsLock } from "@/components/password-extras";
import { toast } from "sonner";
import { PageBanner } from "@/components/page-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { ago } from "@/lib/estate";
import type { Cloud, CloudSignIn, DeleteRequest, ProjectLogEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Me {
  email: string; name: string; first: string; initials: string; admin: boolean; builtin: boolean;
  created: number | null; approved_by: string | null; approved_at: number | null; pw_changed_at: number | null; can_save: boolean; cloud_email: string | null;
}
const CLOUD: Record<Cloud, string> = { gcp: "Google Cloud", azure: "Azure" };
type Tab = "profile" | "password" | "clouds" | "activity";
const TABS: { id: Tab; label: string; icon: LucideIcon; eyebrow: string; text: string }[] = [
  { id: "profile", label: "My profile", icon: UserRound, eyebrow: "My profile", text: "How you appear in R-Cloud-AI, and your access." },
  { id: "password", label: "Change password", icon: KeyRound, eyebrow: "Security", text: "Choose a new password for signing in to R-Cloud-AI." },
  { id: "clouds", label: "Cloud connections", icon: CloudCog, eyebrow: "Cloud connections", text: "Your own Google and Microsoft sign-ins, used when you run New project in Live mode." },
  { id: "activity", label: "My activity", icon: History, eyebrow: "My activity", text: "Projects you created and deletions you asked for." },
];
const isTab = (t: string | null): t is Tab => TABS.some((x) => x.id === t);
const day = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

function Card({ id, icon: Icon, title, sub, children }: { id: string; icon: React.ComponentType<{ className?: string }>; title: string; sub: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 rounded-2xl border bg-card">
      <div className="flex items-center gap-3 border-b px-5 py-4">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><Icon className="size-4" /></span>
        <div><h2 id={`${id}-h`} className="font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{sub}</p></div>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function ProfilePage() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("tab");
  const tab: Tab = isTab(q) ? q : "profile";
  const go = (t: Tab) => router.replace(t === "profile" ? "/profile" : `/profile?tab=${t}`, { scroll: false });
  const caps = useCapsLock();
  const [me, setMe] = React.useState<Me | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [name, setName] = React.useState("");
  const [ceEdit, setCeEdit] = React.useState(false);
  const [ce, setCe] = React.useState("");
  const [pw, setPw] = React.useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = React.useState<string | null>(null);
  const [signin, setSignin] = React.useState<Record<Cloud, CloudSignIn> | null>(null);
  const [mine, setMine] = React.useState<ProjectLogEntry[] | null>(null);
  const [reqs, setReqs] = React.useState<DeleteRequest[] | null>(null);

  const load = React.useCallback(async () => {
    const r = await fetch("/auth/me", { cache: "no-store" });
    const d = r.ok ? ((await r.json()) as Me) : null;
    if (d) { setMe(d); setName(d.name); setCe(d.cloud_email ?? ""); }
    const [s, log, dr] = await Promise.all([api.cloudStatus().catch(() => null), api.projectLog().catch(() => null), api.deleteRequests().catch(() => null)]);
    setSignin(s);
    const email = d?.email ?? "";
    setMine((log?.log ?? []).filter((p) => p.user === email));
    setReqs((dr?.requests ?? []).filter((x) => x.requested_by === email));
  }, []);
  React.useEffect(() => {
    load();
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("rca-cloud-signin") : null;
    if (bc) bc.onmessage = () => api.cloudStatus().then(setSignin).catch(() => {});
    return () => bc?.close();
  }, [load]);

  async function post(body: object) {
    const r = await fetch("/auth/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => ({}))) as { detail?: string };
    if (!r.ok) throw new Error(d.detail ?? "That didn't work.");
    return d;
  }
  async function saveName() {
    setBusy("name");
    try { await post({ action: "name", name }); toast.success("Name updated."); setEditing(false); await load(); window.location.reload(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  async function saveCloudEmail() {
    setBusy("ce");
    try { await post({ action: "cloud_email", cloud_email: ce }); toast.success(ce.trim() ? "Entitlement email saved." : "Entitlement email removed."); setCeEdit(false); await load(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  async function savePw() {
    if (pw.next !== pw.confirm) return toast.error("The new passwords don't match.");
    setBusy("pw");
    try { await post({ action: "password", current: pw.current, next: pw.next }); toast.success("Password changed. Use it next time you sign in."); setPw({ current: "", next: "", confirm: "" }); await load(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  function signIn(c: Cloud) {
    const w = window.open(`/auth/cloud/${c}/start`, "rca-cloud-signin", "popup,width=520,height=700");
    if (!w) toast.error("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
  }
  async function signOutCloud(c: Cloud) { await api.cloudSignOut(c).catch(() => null); setSignin(await api.cloudStatus().catch(() => null)); toast(`Signed out of ${CLOUD[c]}.`); }

  if (!me) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading your profile…</p>;
  const pwOk = pw.next.length >= 10 && pw.next === pw.confirm && pw.current.length > 0;

  const cur = TABS.find((t) => t.id === tab)!;
  const title = tab === "profile" ? me.name : cur.label;

  const profile = (
    <Card id="profile" icon={UserRound} title="Profile" sub="How you appear in R-Cloud-AI">
      <div className="flex items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-400 text-xl font-semibold text-white" aria-hidden>{me.initials}</span>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
              <label htmlFor="pf-name" className="sr-only">Full name</label>
              <Input id="pf-name" className="min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
              <Button type="submit" size="sm" disabled={busy === "name" || name.trim().length < 2}>{busy === "name" && <Loader2 className="animate-spin" />}Save</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setEditing(false); setName(me.name); }}>Cancel</Button>
            </form>
          ) : (
            <p className="flex items-center gap-2 text-lg font-semibold">{me.name}
              {me.can_save && <button type="button" onClick={() => setEditing(true)} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Edit your name"><Pencil className="size-3.5" /></button>}
            </p>
          )}
          <p className="truncate text-sm text-muted-foreground">{me.email}</p>
        </div>
      </div>
      <div className={cn("mt-5 rounded-xl border px-4 py-3", me.cloud_email ? "bg-muted/30" : "border-amber-500/30 bg-amber-500/10")}>
        <div className="flex flex-wrap items-center gap-2">
          <BadgeCheck className={cn("size-4", me.cloud_email ? "text-primary" : "text-amber-600")} aria-hidden />
          <span className="text-sm font-medium">Entitlement email</span>
          {!ceEdit && <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{me.cloud_email ?? "Not set"}</span>}
          {!ceEdit && me.can_save && (
            <Button size="sm" variant="outline" onClick={() => setCeEdit(true)}>{me.cloud_email ? <><Pencil className="size-3.5" />Change</> : "Add"}</Button>
          )}
        </div>
        {ceEdit ? (
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); saveCloudEmail(); }}>
            <label htmlFor="pf-ce" className="sr-only">Entitlement email</label>
            <Input id="pf-ce" type="email" inputMode="email" placeholder="you@gmail.com" className="min-w-0 flex-1" value={ce} onChange={(e) => setCe(e.target.value)} autoFocus />
            <Button type="submit" size="sm" disabled={busy === "ce"}>{busy === "ce" && <Loader2 className="animate-spin" />}Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setCeEdit(false); setCe(me.cloud_email ?? ""); }}>Cancel</Button>
          </form>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            {me.cloud_email
              ? "The Google or Microsoft account you use for Live runs. Administrators grant your entitlements to it."
              : "Add the Google or Microsoft account you'll use for Live runs, so an administrator can grant your entitlements to it."}
          </p>
        )}
      </div>
      <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
        {[
          { k: "Role", v: <span className="flex items-center gap-1.5">{me.admin && <ShieldCheck className="size-4 text-primary" aria-hidden />}{me.admin ? "Administrator" : "Member"}</span> },
          { k: "Initials", v: me.initials },
          { k: "Member since", v: me.builtin ? "Site owner" : day(me.created) },
          { k: me.builtin ? "Access" : "Approved by", v: me.builtin ? "Built-in login" : me.approved_by ?? "—" },
          { k: "Password last changed", v: me.pw_changed_at ? day(me.pw_changed_at) : "Not changed yet" },
          { k: "Sign-out after inactivity", v: "3 minutes" },
        ].map((x) => (
          <div key={x.k} className="rounded-lg border bg-muted/30 px-3.5 py-2.5"><dt className="text-xs text-muted-foreground">{x.k}</dt><dd className="mt-0.5 truncate font-medium">{x.v}</dd></div>
        ))}
      </dl>
    </Card>
  );

  const password = (
    <Card id="password" icon={KeyRound} title="Change password" sub={me.pw_changed_at ? `Last changed ${day(me.pw_changed_at)}` : "At least 10 characters"}>
      <form className="max-w-md space-y-4" onSubmit={(e) => { e.preventDefault(); savePw(); }}>
        <input type="text" name="username" autoComplete="username" value={me.email} readOnly hidden />
        <div className="space-y-1"><label htmlFor="pw-cur" className="text-sm font-medium">Current password</label>
          <Input id="pw-cur" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} {...caps.handlers} /></div>
        <div className="space-y-1.5"><label htmlFor="pw-new" className="text-sm font-medium">New password</label>
          <Input id="pw-new" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} {...caps.handlers} />
          <StrengthMeter password={pw.next} /></div>
        <div className="space-y-1"><label htmlFor="pw-confirm" className="text-sm font-medium">Confirm new password</label>
          <Input id="pw-confirm" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} {...caps.handlers} />
          {pw.confirm && pw.confirm !== pw.next && <p className="text-xs text-brick">Doesn&apos;t match the new password.</p>}</div>
        <CapsLockHint on={caps.on} />
        <Button type="submit" disabled={!pwOk || busy === "pw" || !me.can_save}>{busy === "pw" && <Loader2 className="animate-spin" />}Change password</Button>
        {!me.can_save && <p className="text-xs text-muted-foreground">Password changes aren&apos;t available on this site yet.</p>}
      </form>
    </Card>
  );

  const clouds = (
    <Card id="clouds" icon={CloudCog} title="Cloud connections" sub="Used only when you run New project in Live mode">
      <ul className="grid gap-3 sm:grid-cols-2">
        {(["gcp", "azure"] as Cloud[]).map((c) => {
          const s = signin?.[c];
          return (
            <li key={c} className="flex flex-col gap-3 rounded-xl border p-4">
              <div className="flex items-center gap-3">
                <span className={cn("grid size-10 place-items-center rounded-lg text-sm font-bold", c === "gcp" ? "bg-blue-500/10 text-blue-600" : "bg-sky-500/10 text-sky-600")} aria-hidden>{c === "gcp" ? "GCP" : "AZ"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{CLOUD[c]}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className={cn("size-2 rounded-full", s?.connected ? "bg-success" : "bg-muted-foreground/40")} aria-hidden />
                    <span className="truncate">{s?.connected ? `Signed in as ${s.who}` : s?.configured ? "Not signed in" : "Sign-in isn't set up on this site"}</span>
                  </span>
                </span>
              </div>
              {s?.connected
                ? <Button size="sm" variant="outline" className="self-start" onClick={() => signOutCloud(c)}><LogOut className="size-4" />Sign out</Button>
                : s?.configured && <Button size="sm" variant="outline" className="self-start" onClick={() => signIn(c)}><LogIn className="size-4" />Sign in</Button>}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-muted-foreground">A cloud sign-in lasts about an hour and is only kept in this browser. R-Cloud-AI never sees your cloud password.</p>
    </Card>
  );

  const activity = (
    <Card id="activity" icon={History} title="My activity" sub="Projects you created and deletions you asked for">
      {!mine?.length && !reqs?.length ? (
        <EmptyState icon={FolderPlus} title="Nothing yet" hint={<>Projects you create on <Link href="/provision?mode=project" className="text-primary hover:underline">Provision → New project</Link> show up here.</>} />
      ) : (
        <ul className="divide-y text-sm">
          {(mine ?? []).slice(0, 20).map((p) => (
            <li key={`${p.ts}-${p.project_id}`} className="flex items-center gap-3 py-2.5">
              <FolderPlus className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate">Created <code className="font-mono text-xs">{p.project_id}</code> <span className="text-muted-foreground">· {p.mode === "live" ? "Live" : "Dry run"}{p.deleted_at ? " · deleted" : ""}</span></span>
              <span className="text-xs text-muted-foreground">{ago(p.ts)}</span>
            </li>
          ))}
          {(reqs ?? []).slice(0, 20).map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <Trash2 className="size-4 shrink-0 text-brick" aria-hidden />
              <span className="min-w-0 flex-1 truncate">Delete <code className="font-mono text-xs">{r.project_id}</code> <span className="text-muted-foreground">· {r.status}</span></span>
              <span className="text-xs text-muted-foreground">{ago(r.requested_at)}</span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/activity" className="mt-3 inline-block text-sm font-medium text-primary underline-offset-2 hover:underline">See all activity →</Link>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageBanner eyebrow={cur.eyebrow} icon={cur.icon} title={title} text={tab === "profile" ? `${me.email} · ${me.admin ? "Administrator" : "Member"}` : cur.text}
        stats={[{ label: "Projects created", value: mine?.length ?? 0 }, { label: "Deletion requests", value: reqs?.length ?? 0 }]} />

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Account sections" className="flex gap-1 overflow-x-auto lg:flex-col">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => go(t.id)} aria-current={tab === t.id ? "page" : undefined}
              className={cn("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                tab === t.id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              <t.icon className="size-4" aria-hidden />{t.label}
            </button>
          ))}
        </nav>
        <div key={tab} className="rca-page-in min-w-0">
          {tab === "profile" ? profile : tab === "password" ? password : tab === "clouds" ? clouds : activity}
        </div>
      </div>
    </div>
  );
}
