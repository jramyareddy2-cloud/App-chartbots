"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BookOpen, LayoutDashboard, LogOut, Rocket, Stethoscope, Users } from "lucide-react";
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
      value: error ? "API offline" : health ? (health.claude ? "Claude live" : "Local planner") : "Connecting",
      tone: error ? "bad" : health?.claude ? "ok" : "warn",
    },
    { label: "Cloud mode", ...mode },
    { label: "Data store", value: health?.persistent_store ? "Redis (persistent)" : "In memory", tone: "neutral" },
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
function SignOut({ user, compact = false }: { user: string | null; compact?: boolean }) {
  if (compact)
    return (
      <form action="/auth/logout" method="post">
        <button type="submit" aria-label={user ? `Sign out ${user}` : "Sign out"} title="Sign out"
          className="grid size-9 place-items-center rounded-full border border-white/15 text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-sky-400">
          <LogOut className="size-4" />
        </button>
      </form>
    );
  return (
    <form action="/auth/logout" method="post" className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sky-500/20 text-[12px] font-semibold text-sky-300 uppercase" aria-hidden>
        {(user ?? "?").slice(0, 1)}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] text-slate-200" title={user ?? undefined}>{user ?? "Signed in"}</span>
      <button type="submit" title="Sign out" aria-label="Sign out"
        className="grid size-8 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400">
        <LogOut className="size-4" />
      </button>
    </form>
  );
}

const USERS_NAV = { href: "/users", label: "Users", icon: Users, hint: "Approve new accounts" };

function usePending(admin: boolean) {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!admin) return;
    const load = () => fetch("/auth/admin/accounts", { cache: "no-store" }).then((r) => r.ok ? r.json() : null)
      .then((d: { accounts?: { status: string }[] } | null) => setN(d?.accounts?.filter((a) => a.status === "pending").length ?? 0)).catch(() => {});
    load();
    window.addEventListener("rca-accounts-changed", load);
    return () => window.removeEventListener("rca-accounts-changed", load);
  }, [admin]);
  return n;
}

export function SiteHeader({ user, admin = false }: { user: string | null; admin?: boolean }) {
  const active = useActive();
  const mode = useCloudMode();
  const pending = usePending(admin);
  const NAV_ITEMS = admin ? [...NAV, USERS_NAV] : NAV;
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-ink text-slate-200 lg:flex">
        <Link href="/welcome" aria-label="R-Cloud-AI introduction" className="px-5 pt-6 pb-7 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-sky-400">
          <Logo />
        </Link>
        <nav aria-label="Main" className="flex-1 space-y-1 px-3">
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
                    {n.href === "/users" && pending > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-semibold text-ink" aria-label={`${pending} waiting for approval`}>{pending}</span>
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
          <SignOut user={user} />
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
            <SignOut user={user} compact />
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
