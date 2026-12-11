"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "./app-provider";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Estate" },
  { href: "/provision", label: "Provision" },
  { href: "/troubleshoot", label: "Troubleshoot" },
  { href: "/activity", label: "Activity" },
];

export function SiteHeader() {
  const path = usePathname();
  const { health, error } = useApp();
  return (
    <header className="sticky top-0 z-20 bg-ink text-[#efebe4]">
      <div className="mx-auto flex min-h-15 max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-1 px-4 sm:px-[4vw]">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight">
          <svg viewBox="0 0 26 26" className="size-6" aria-hidden>
            <rect x="1" y="1" width="11" height="11" fill="#efebe4" />
            <rect x="14" y="1" width="11" height="11" fill="#c8371e" />
            <rect x="1" y="14" width="11" height="11" fill="none" stroke="#efebe4" strokeWidth="2" />
            <rect x="14" y="14" width="11" height="11" fill="#efebe4" />
          </svg>
          Meridian
        </Link>
        <nav aria-label="Sections" className="-mx-2 flex overflow-x-auto sm:mx-0">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                className={cn("border-b-[3px] border-transparent px-2 pt-4 pb-3.5 sm:px-3 font-medium hover:bg-white/10", active && "border-[#c8371e]")}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden flex-wrap gap-2 py-2 text-[13px] sm:flex">
          <span className={cn("rounded-full border border-white/25 px-2.5 py-0.5", health?.claude && "bg-[#efebe4] text-ink")}>
            {error ? "API offline" : health ? (health.claude ? `Claude live · ${health.model}` : "Local planner") : "Connecting"}
          </span>
          <span className="rounded-full border border-white/25 px-2.5 py-0.5">
            {health ? (health.persistent_store ? "Saved in Redis" : "In-memory store") : "Store"}
          </span>
        </div>
      </div>
    </header>
  );
}
