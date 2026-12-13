"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BadgeCheck, BookOpen, ChevronsUpDown, CircleHelp, CloudCog, Compass, History, KeyRound, LayoutDashboard, LogOut, Rocket, ShieldCheck, Stethoscope, UserRound, Users } from "lucide-react";
import { useApp } from "./app-provider";
import { Logo, LogoMark } from "./logo";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";

const NAV = [
  { href: "/welcome", label: "Introduction", icon: BookOpen, hint: "What it does and how" },
  { href: "/", label: "Cloud Pulse", icon: LayoutDashboard, hint: "Estate health, cost and SLOs" },
  { href: "/provision", label: "Provision", icon: Rocket, hint: "New project or maintenance request" },
  { href: "/troubleshoot", label: "Troubleshoot", icon: Stethoscope, hint: "Scripted runbooks for incidents" },
  { href: "/activity", label: "Activity", icon: Activity, hint: "Audit log of every change" },
];

function useActive() {
  const path = usePathname();
  return (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
}

const DOT = { ok: "bg-emerald-400", warn: "bg-amber-400", bad: "bg-red-400", neutral: "bg-slate-400" } as const;
type Tone = keyof typeof DOT;

function useCloudMode() {
  const [live, setLive] = React.useState<{ gcp: boolean; azure: boolean } | null>(null);
  React.useEffect(() => { api.projectOptions().then((o) => setLive(o.live)).catch(() => setLive(null)); }, []);
  if (!live) return { value: "Sandbox", tone: "neutral" as Tone };
  const on = [live.gcp && "Google Cloud", live.azure && "Azure"].filter(Boolean);
  return on.length ? { value: `Live: ${on.join(", ")}`, tone: "ok" as Tone } : { value: "Dry run", tone: "warn" as Tone };
}

function StatusList({ compact = false, mode }: { compact?: boolean; mode: { value: string; tone: Tone } }) {
  const { health, error } = useApp();
  const items: { label: string; value: string; tone: Tone }[] = [
    {
      label: "AI agent",
      value: error ? "API offline" : health ? (health.claude ? "Advanced ready" : "Local planner") : "Connecting",
      tone: error ? "bad" : health?.claude ? "ok" : "warn",
    },
    { label: "Cloud mode", ...mode },
    { label: "Data store", value: error ? "Unavailable" : !health ? "Connecting" : health.persistent_store ? "Redis (persistent)" : "In memory", tone: "neutral" },
  ];
  if (compact)
    return (
      <span className="flex items-center gap-1.5 rounded-full border border-white/15 px-2.5 py-1 text-xs text-slate-200">
        <span className={cn("size-2 rounded-full", DOT[items[0].tone])} aria-hidden />
        {items[0].value}
      </span>
    );
  return (
    <dl className="space-y-2.5 rounded-lg border border-white/10 bg-white/[0.04] p-3 text-[13px]">
      {items.map((i) => (
        <div key={i.label} className="flex items-center justify-between gap-2">
          <dt className="text-slate-400">{i.label}</dt>
          <dd className="flex items-center gap-1.5 text-right whitespace-nowrap text-slate-100">
            <span className={cn("size-2 rounded-full", DOT[i.tone])} aria-hidden />
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Desktop sidebar (lg and up) and a compact top bar with tabs on smaller screens. */
type Who = { name: string; initials: string } | null;

/** Round avatar with the person's initials, e.g. "RR" for Ramya R. */
function Avatar({ who, size = "md" }: { who: Who; size?: "sm" | "md" }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-400 font-semibold tracking-wide text-white ring-2 ring-white/20",
      size === "sm" ? "size-9 text-[12px]" : "size-10 text-[13px]")}>
      {who?.initials ?? "?"}
    </span>
  );
}

/** The account menu: opens from the round avatar, in the sidebar (upwards) and on phones (downwards). */
function SignOut({ user, who, admin = false, compact = false }: { user: string | null; who: Who; admin?: boolean; compact?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const path = usePathname();
  React.useEffect(() => setOpen(false), [path]);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";
  const menu = (
    <div role="menu" aria-label="Account" className={cn("absolute z-50 w-64 rounded-xl border bg-card p-1.5 text-foreground shadow-2xl",
      compact ? "top-full right-0 mt-2" : "bottom-full left-0 mb-2")}>
      <div className="flex items-center gap-3 px-2.5 pt-2 pb-3">
        <Avatar who={who} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{who?.name ?? "Signed in"}</p>
          <p className="truncate text-xs text-muted-foreground">{user}</p>
          <span className={cn("mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", admin ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
            {admin && <ShieldCheck className="size-3" aria-hidden />}{admin ? "Administrator" : "Member"}
          </span>
        </div>
      </div>
      <div className="border-t pt-1.5">
        <Link role="menuitem" href="/profile" className={item} onClick={() => setOpen(false)}><UserRound className="size-4 text-muted-foreground" />My profile</Link>
        <Link role="menuitem" href="/profile?tab=password" className={item} onClick={() => setOpen(false)}><KeyRound className="size-4 text-muted-foreground" />Change password</Link>
        <Link role="menuitem" href="/profile?tab=clouds" className={item} onClick={() => setOpen(false)}><CloudCog className="size-4 text-muted-foreground" />Cloud connections</Link>
        <Link role="menuitem" href="/profile?tab=activity" className={item} onClick={() => setOpen(false)}><History className="size-4 text-muted-foreground" />My activity</Link>
        <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); window.dispatchEvent(new Event("rca-start-tour")); }}>
          <Compass className="size-4 text-muted-foreground" />Take the tour
        </button>
        <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); window.dispatchEvent(new Event("rca-open-help")); }}>
          <CircleHelp className="size-4 text-muted-foreground" />Help
        </button>
      </div>
      <form action="/auth/logout" method="post" className="mt-1.5 border-t pt-1.5">
        <button role="menuitem" type="submit" className={cn(item, "text-brick")}><LogOut className="size-4" />Sign out</button>
      </form>
    </div>
  );
  if (compact)
    return (
      <div ref={box} className="relative">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={`Account menu for ${who?.name ?? user ?? "you"}`}
          className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400">
          <Avatar who={who} size="sm" />
        </button>
        {open && menu}
      </div>
    );
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={`Account menu for ${who?.name ?? user ?? "you"}`}
        className={cn("flex w-full items-center gap-2.5 rounded-lg border border-white/10 px-3 py-2 text-left hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-sky-400", open && "bg-white/[0.06]")}>
        <Avatar who={who} />
        <span className="min-w-0 flex-1" title={user ?? undefined}>
          <span className="block truncate text-[13px] font-semibold text-white">{who?.name ?? "Signed in"}</span>
          <span className="block truncate text-[12px] text-slate-400">{user}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-slate-400" aria-hidden />
      </button>
      {open && menu}
    </div>
  );
}

const USERS_NAV = { href: "/users", label: "Users", icon: Users, hint: "Approve new accounts" };
const APPROVALS_NAV = { href: "/approvals", label: "Approvals", icon: ShieldCheck, hint: "Project deletion requests" };
const ENTITLEMENTS_NAV = { href: "/entitlements", label: "Entitlements", icon: BadgeCheck, hint: "Who can create projects where" };

function usePendingDeletes(admin: boolean) {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!admin) return;
    const load = () => fetch("/api/projects/delete-requests", { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
      .then((d: { requests?: { status: string }[] } | null) => setN(d?.requests?.filter((x) => x.status === "pending" || x.status === "failed").length ?? 0)).catch(() => {});
    load();
    const t = window.setInterval(load, 30_000);
    window.addEventListener("rca-approvals-changed", load);
    return () => { window.clearInterval(t); window.removeEventListener("rca-approvals-changed", load); };
  }, [admin]);
  return n;
}

function usePendingAccess(admin: boolean) {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!admin) return;
    const load = () => fetch("/api/entitlements/requests", { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
      .then((d: { requests?: unknown[] } | null) => setN(d?.requests?.length ?? 0)).catch(() => {});
    load();
    const t = window.setInterval(load, 30_000);
    window.addEventListener("rca-entitlements-changed", load);
    return () => { window.clearInterval(t); window.removeEventListener("rca-entitlements-changed", load); };
  }, [admin]);
  return n;
}

function usePending(admin: boolean) {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!admin) return;
    const load = () => fetch("/auth/admin/accounts", { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
      .then((d: { accounts?: { status: string; reset_requested_at?: number }[] } | null) => setN(d?.accounts?.filter((a) => a.status === "pending" || a.reset_requested_at).length ?? 0)).catch(() => {});
    load();
    const t = window.setInterval(load, 30_000);
    window.addEventListener("rca-accounts-changed", load);
    return () => { window.clearInterval(t); window.removeEventListener("rca-accounts-changed", load); };
  }, [admin]);
  return n;
}

export function SiteHeader({ user, admin = false, profile = null }: { user: string | null; admin?: boolean; profile?: Who }) {
  const active = useActive();
  const mode = useCloudMode();
  const pendingUsers = usePending(admin);
  const pendingDeletes = usePendingDeletes(admin);
  const pendingAccess = usePendingAccess(admin);
  const badge = (href: string) => (href === "/users" ? pendingUsers : href === "/approvals" ? pendingDeletes : href === "/entitlements" ? pendingAccess : 0);
  const NAV_ITEMS = admin ? [...NAV, USERS_NAV, ENTITLEMENTS_NAV, APPROVALS_NAV] : NAV;
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-ink text-slate-200 lg:flex">
        <Link href="/welcome" aria-label="R-Cloud-AI introduction" className="px-5 pt-6 pb-7 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-sky-400">
          <Logo />
        </Link>
        <nav aria-label="Main" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
          {NAV_ITEMS.map((n) => {
            const on = active(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
                className={cn("group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-sky-400",
                  on && "bg-white/[0.09] text-white")}>
                <n.icon className={cn("mt-0.5 size-[18px] shrink-0 text-slate-400 group-hover:text-slate-200", on && "text-sky-400 group-hover:text-sky-400")} aria-hidden />
                <span className="flex flex-1 flex-col">
                  <span className="flex items-center justify-between text-[15px] font-medium">
                    {n.label}
                    {badge(n.href) > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-semibold text-ink" aria-label={`${badge(n.href)} waiting for approval`}>{badge(n.href)}</span>
                    )}
                  </span>
                  <span className="text-[12px] text-slate-400">{n.hint}</span>
                </span>
              </Link>
            );
          })}
        </nav>
        <div className="space-y-3 p-4">
          <StatusList mode={mode} />
          <SignOut user={user} who={profile} admin={admin} />
        </div>
      </aside>

      <header className="sticky top-0 z-30 bg-ink text-slate-200 lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
          <Link href="/welcome" className="flex items-center gap-2.5" aria-label="R-Cloud-AI introduction">
            <LogoMark className="size-8" />
            <span className="flex flex-col leading-tight">
              <span className="text-[15px] font-semibold text-white">R-Cloud-AI</span>
              <span className="text-[11px] text-slate-400">Intelligence meets infrastructure</span>
            </span>
          </Link>
          <span className="flex items-center gap-2">
            <StatusList compact mode={mode} />
            <SignOut user={user} who={profile} admin={admin} compact />
          </span>
        </div>
        <nav aria-label="Main" className="flex overflow-x-auto px-2">
          {NAV_ITEMS.map((n) => {
            const on = active(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
                className={cn("flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 pt-2 pb-2.5 text-sm font-medium text-slate-300", on && "border-sky-400 text-white")}>
                <n.icon className="size-4" aria-hidden />
                {n.label}
              </Link>
            );
          })}
        </nav>
      </header>
    </>
  );
}
