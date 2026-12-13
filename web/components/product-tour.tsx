"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Activity, ArrowRight, CircleHelp, LayoutDashboard, PartyPopper, Rocket, Sparkles, Stethoscope, UserRound, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* The first-visit tour: one card at a time, a glowing spotlight that glides to each part of the page,
   and a short finish. Shown once per account (saved on the account, with this browser as a fallback);
   "Take the tour" in the account menu replays it. */

type Step = { target?: string; title: string; text: string; icon: LucideIcon };

const STEPS: Step[] = [
  { icon: Sparkles, title: "Welcome to R-Cloud-AI", text: "A quick look at where things are. It takes under a minute, and you can skip it at any time." },
  { icon: LayoutDashboard, target: 'nav[aria-label="Main"] a[href="/"]', title: "Cloud Pulse", text: "The whole estate on one screen: health, monthly cost, open incidents and service levels for Google Cloud and Azure." },
  { icon: Rocket, target: 'nav[aria-label="Main"] a[href="/provision"]', title: "Provision", text: "Create a project in org → env → app folders, or ask the Advanced planner for a change to an existing one. Watch every step run live." },
  { icon: Stethoscope, target: 'nav[aria-label="Main"] a[href="/troubleshoot"]', title: "Troubleshoot", text: "Pick an incident and run its runbook: the same checks every time, then you choose the fix." },
  { icon: Activity, target: 'nav[aria-label="Main"] a[href="/activity"]', title: "Activity", text: "Every plan, change, fix and project, with who did it and when." },
  { icon: UserRound, target: 'button[aria-label^="Account menu"]', title: "Your account", text: "Your profile, password, cloud connections and sign-out. You can replay this tour from here too." },
  { icon: CircleHelp, target: 'button[aria-label="Open help"]', title: "Need help?", text: "Ask the help assistant anything about using R-Cloud-AI." },
  { icon: PartyPopper, title: "You're all set!", text: "Start with Cloud Pulse for the big picture, or create your first project in Provision." },
];

const KEY = (who: string) => `rca-tour-done:${who}`;
const PAD = 6;

function visible(sel?: string): HTMLElement | null {
  if (!sel) return null;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null) return el;
  }
  return null;
}

export function ProductTour({ who }: { who: string }) {
  const pathname = usePathname();
  const [step, setStep] = React.useState<number | null>(null);
  const [box, setBox] = React.useState<DOMRect | null>(null);
  const card = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);

  // First visit only: once per account. The account record decides; this browser's note is the fallback.
  React.useEffect(() => {
    if (pathname !== "/welcome") return;
    try { if (localStorage.getItem(KEY(who))) return; } catch { return; }
    let cancelled = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    fetch("/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { tour_done?: boolean } | null) => {
        if (cancelled) return;
        if (me?.tour_done) { try { localStorage.setItem(KEY(who), "account"); } catch {} return; }
        t = setTimeout(() => setStep(0), 700);
      })
      .catch(() => {});
    return () => { cancelled = true; if (t) clearTimeout(t); };
  }, [pathname, who]);

  React.useEffect(() => {
    const start = () => setStep(0);
    window.addEventListener("rca-start-tour", start);
    return () => window.removeEventListener("rca-start-tour", start);
  }, []);

  const finish = React.useCallback(() => {
    try { localStorage.setItem(KEY(who), String(Date.now())); } catch {}
    fetch("/auth/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "tour_done" }) }).catch(() => {});
    setStep(null); setBox(null); setPos(null);
  }, [who]);

  // Steps whose target isn't on screen (e.g. the sidebar on a phone) show as a centred card.
  const measure = React.useCallback(() => {
    if (step === null) return;
    const el = visible(STEPS[step].target);
    const r = el?.getBoundingClientRect() ?? null;
    setBox(r);
    const c = card.current?.getBoundingClientRect();
    const w = c?.width ?? 340, h = c?.height ?? 200, vw = window.innerWidth, vh = window.innerHeight;
    if (!r) { setPos({ top: Math.max(16, (vh - h) / 2), left: Math.max(16, (vw - w) / 2) }); return; }
    let top: number, left: number;
    if (r.right + 20 + w < vw && r.left < vw / 2) { left = r.right + 20; top = r.top + r.height / 2 - h / 2; }     // right of it
    else if (r.top - 20 - h > 0) { top = r.top - 20 - h; left = r.right - w; }                                    // above it
    else { top = r.bottom + 20; left = r.left; }                                                                // below it
    setPos({ top: Math.min(Math.max(16, top), vh - h - 16), left: Math.min(Math.max(16, left), vw - w - 16) });
  }, [step]);

  React.useLayoutEffect(() => { measure(); }, [measure]);
  React.useEffect(() => {
    if (step === null) return;
    const el = visible(STEPS[step].target);
    el?.scrollIntoView({ block: "nearest" });
    const on = () => measure();
    window.addEventListener("resize", on); window.addEventListener("scroll", on, true);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") setStep((s) => (s !== null && s < STEPS.length - 1 ? s + 1 : s));
      if (e.key === "ArrowLeft") setStep((s) => (s ? s - 1 : s));
    };
    window.addEventListener("keydown", key);
    const t = setTimeout(measure, 50);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("scroll", on, true); window.removeEventListener("keydown", key); clearTimeout(t); };
  }, [step, measure, finish]);

  if (step === null) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  const Icon = s.icon;
  const hero = !s.target;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Dimmed page with a spotlight that glides between items, plus a soft pulsing halo. */}
      {box ? (
        <>
          <div className="pointer-events-none fixed rounded-xl ring-2 ring-sky-400 transition-all duration-500 ease-out"
            style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2, boxShadow: "0 0 0 9999px rgb(15 23 42 / 0.5), 0 0 24px 4px rgb(56 189 248 / 0.45)" }} />
          <div key={`halo-${step}`} className="rca-tour-halo pointer-events-none fixed rounded-xl border-2 border-sky-400/70"
            style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }} />
        </>
      ) : (
        <div className="rca-tour-fade pointer-events-none fixed inset-0 bg-slate-900/55 backdrop-blur-[2px]" />
      )}

      <div ref={card} className="fixed w-[min(340px,calc(100vw-32px))] transition-[top,left] duration-500 ease-out"
        style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
        <div key={step} className="rca-tour-in relative overflow-hidden rounded-2xl border bg-card shadow-2xl">
          {/* Thin progress bar across the top of the card. */}
          <div className="h-1 bg-muted">
            <div className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-500" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
          {last && <Burst />}
          <div className={cn("p-5", hero && "text-center")}>
            <div className={cn("flex items-start justify-between gap-3", hero && "justify-center")}>
              <span className={cn("rca-tour-pop grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-400 text-white shadow-lg shadow-sky-500/30",
                hero ? "size-14" : "size-10")}>
                <Icon className={hero ? "size-7" : "size-5"} aria-hidden />
              </span>
              <button type="button" onClick={finish} aria-label="Close the tour"
                className={cn("-mt-1 -mr-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground", hero && "absolute top-3 right-3")}>
                <X className="size-4" />
              </button>
            </div>
            <h2 id="tour-title" className={cn("mt-3 font-semibold", hero ? "text-xl" : "text-base")}>{s.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>

            {/* Clickable step dots. */}
            <div className={cn("mt-4 flex items-center gap-1.5", hero && "justify-center")} aria-label={`Step ${step + 1} of ${STEPS.length}`}>
              {STEPS.map((x, i) => (
                <button key={x.title} type="button" onClick={() => setStep(i)} aria-label={`Go to step ${i + 1}: ${x.title}`}
                  className={cn("h-1.5 rounded-full transition-all duration-300", i === step ? "w-6 bg-primary" : i < step ? "w-1.5 bg-primary/50" : "w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/60")} />
              ))}
            </div>

            <div className={cn("mt-4 flex items-center justify-between gap-2", hero && last && "justify-center")}>
              {!last && <button type="button" onClick={finish} className="text-sm text-muted-foreground hover:text-foreground hover:underline">Skip tour</button>}
              <div className="flex gap-2">
                {step > 0 && !last && <Button size="sm" variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
                <Button size="sm" onClick={() => (last ? finish() : setStep(step + 1))} autoFocus
                  className="bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-md shadow-sky-500/30 hover:opacity-95">
                  {last ? "Start exploring" : step === 0 ? "Show me around" : "Next"}{!last && <ArrowRight className="size-4" />}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* A small burst of coloured dots behind the finishing card. */
function Burst() {
  const dots = Array.from({ length: 14 }, (_, i) => i);
  const colors = ["#2563eb", "#06b6d4", "#22c55e", "#f59e0b", "#a855f7"];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-10 flex justify-center" aria-hidden>
      {dots.map((i) => {
        const a = (i / dots.length) * Math.PI * 2;
        return (
          <span key={i} className="rca-tour-burst absolute size-2 rounded-full"
            style={{ background: colors[i % colors.length], ["--dx" as string]: `${Math.cos(a) * 90}px`, ["--dy" as string]: `${Math.sin(a) * 60}px`, animationDelay: `${(i % 3) * 40}ms` }} />
        );
      })}
    </div>
  );
}
