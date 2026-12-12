"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

// TODO: test the full 3-minute idle sign-out in a browser (warning at 2:30, signed out at 3:00, other tabs stay in sync).
const IDLE_MS = 3 * 60_000;      // signed out after 3 minutes without activity
const WARN_MS = 30_000;          // warning shown for the last 30 seconds
const KEY = "rca-last-active";   // shared across tabs, so activity in one tab keeps the others signed in

/** Signs the person out after 3 minutes with no mouse, keyboard, touch or scroll activity, with a 30-second warning.
    Long-running work (a project run) counts as activity through the "rca-activity" event. */
export function IdleLogout() {
  const [left, setLeft] = React.useState<number | null>(null);
  const last = React.useRef(Date.now());
  const leaving = React.useRef(false);

  const touch = React.useCallback(() => {
    const now = Date.now();
    if (now - last.current < 1000) return;
    last.current = now;
    try { localStorage.setItem(KEY, String(now)); } catch {}
  }, []);

  React.useEffect(() => {
    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel", "rca-activity"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    try { localStorage.setItem(KEY, String(Date.now())); } catch {}
    const tick = window.setInterval(async () => {
      let seen = last.current;
      try { seen = Math.max(seen, Number(localStorage.getItem(KEY)) || 0); } catch {}
      last.current = seen;
      const remaining = IDLE_MS - (Date.now() - seen);
      if (remaining <= 0 && !leaving.current) {
        leaving.current = true;
        await fetch("/auth/logout", { method: "POST", redirect: "manual" }).catch(() => null);
        window.location.href = "/login?reason=idle";
        return;
      }
      setLeft(remaining <= WARN_MS ? Math.ceil(remaining / 1000) : null);
    }, 1000);
    return () => { events.forEach((e) => window.removeEventListener(e, touch)); window.clearInterval(tick); };
  }, [touch]);

  if (left === null) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="idle-h" aria-describedby="idle-d" className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-2xl">
        <h2 id="idle-h" className="text-lg font-semibold">Still there?</h2>
        <p id="idle-d" className="text-sm text-muted-foreground">
          You&apos;ve been inactive for a while. For security you&apos;ll be signed out in <b className="text-foreground tabular-nums">{left}</b> second{left === 1 ? "" : "s"}.
        </p>
        <div className="flex gap-2">
          <Button autoFocus onClick={() => { last.current = 0; touch(); setLeft(null); }}>Stay signed in</Button>
          <form action="/auth/logout" method="post"><Button type="submit" variant="outline">Sign out now</Button></form>
        </div>
      </div>
    </div>
  );
}
