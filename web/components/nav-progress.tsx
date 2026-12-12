"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** A thin bar across the top while moving between pages: starts on an internal link click, finishes when the new page renders. */
export function NavProgress() {
  const path = usePathname();
  const params = useSearchParams();
  const [state, setState] = React.useState<"idle" | "run" | "done">("idle");

  React.useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      setState("run");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  React.useEffect(() => {
    setState((s) => (s === "run" ? "done" : s));
    const t = window.setTimeout(() => setState((s) => (s === "done" ? "idle" : s)), 350);
    return () => window.clearTimeout(t);
  }, [path, params]);

  if (state === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]">
      <div className={state === "run" ? "rca-nav-run h-full bg-gradient-to-r from-blue-600 via-sky-400 to-cyan-400" : "rca-nav-done h-full bg-gradient-to-r from-blue-600 via-sky-400 to-cyan-400"} />
    </div>
  );
}
