"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/* A short first-visit tour: one card at a time, with a thin ring around the part of the page it
   describes. Shown once per person on this browser; "Take the tour" in the account menu replays it. */

type Step = { target?: string; title: string; text: string };

const STEPS: Step[] = [
  { title: "Welcome to R-Cloud-AI", text: "A quick look at where things are. It takes under a minute, and you can skip it at any time." },
  { target: 'nav[aria-label="Main"] a[href="/"]', title: "Cloud Pulse", text: "The whole estate on one screen: health, monthly cost, open incidents and service levels for Google Cloud and Azure." },
  { target: 'nav[aria-label="Main"] a[href="/provision"]', title: "Provision", text: "Create a new Google Cloud project or Azure resource group, or ask Claude for a change to an existing one. Every plan stops for your review." },
  { target: 'nav[aria-label="Main"] a[href="/troubleshoot"]', title: "Troubleshoot", text: "Pick an incident and run its runbook: the same checks every time, then you choose the fix." },
  { target: 'nav[aria-label="Main"] a[href="/activity"]', title: "Activity", text: "Every plan, change, fix and project, with who did it and when." },
  { target: 'button[aria-label^="Account menu"]', title: "Your account", text: "Your profile, password, cloud connections and sign-out. You can replay this tour from here too." },
  { target: 'button[aria-label="Open help"]', title: "Need help?", text: "Ask the help assistant anything about using R-Cloud-AI." },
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

  // First visit: start on the introduction page, once per person on this browser.
  React.useEffect(() => {
    if (pathname !== "/welcome") return;
    try { if (localStorage.getItem(KEY(who))) return; } catch { return; }
    const t = setTimeout(() => setStep(0), 700);
    return () => clearTimeout(t);
  }, [pathname, who]);

  React.useEffect(() => {
    const start = () => setStep(0);
    window.addEventListener("rca-start-tour", start);
    return () => window.removeEventListener("rca-start-tour", start);
  }, []);

  const finish = React.useCallback(() => {
    try { localStorage.setItem(KEY(who), String(Date.now())); } catch {}
    setStep(null); setBox(null); setPos(null);
  }, [who]);

  // Steps whose target isn't on screen (e.g. the sidebar on a phone) show as a centred card.
  const measure = React.useCallback(() => {
    if (step === null) return;
    const el = visible(STEPS[step].target);
    const r = el?.getBoundingClientRect() ?? null;
    setBox(r);
    const c = card.current?.getBoundingClientRect();
    const w = c?.width ?? 320, h = c?.height ?? 180, vw = window.innerWidth, vh = window.innerHeight;
    if (!r) { setPos({ top: Math.max(16, (vh - h) / 2), left: Math.max(16, (vw - w) / 2) }); return; }
    let top: number, left: number;
    if (r.right + 16 + w < vw && r.left < vw / 2) { left = r.right + 16; top = r.top + r.height / 2 - h / 2; }     // right of it
    else if (r.top - 16 - h > 0) { top = r.top - 16 - h; left = r.right - w; }                                    // above it
    else { top = r.bottom + 16; left = r.left; }                                                                // below it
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

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Soft dimming, with a cut-out and a thin ring around the highlighted item. */}
      {box ? (
        <div className="pointer-events-none fixed rounded-xl ring-2 ring-sky-400 transition-all duration-300"
          style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2, boxShadow: "0 0 0 9999px rgb(15 23 42 / 0.45)" }} />
      ) : (
        <div className="pointer-events-none fixed inset-0 bg-slate-900/45" />
      )}
      <div ref={card} className="fixed w-[min(320px,calc(100vw-32px))] rounded-xl border bg-card p-4 shadow-xl transition-[top,left] duration-300"
        style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium text-primary tabular-nums">{step + 1} of {STEPS.length}</p>
          <button type="button" onClick={finish} aria-label="Close the tour" className="-mt-1 -mr-1 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>
        </div>
        <h2 id="tour-title" className="mt-1 font-semibold">{s.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={finish} className="text-sm text-muted-foreground hover:text-foreground hover:underline">Skip tour</button>
          <div className="flex gap-2">
            {step > 0 && <Button size="sm" variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
            <Button size="sm" onClick={() => (last ? finish() : setStep(step + 1))} autoFocus>
              {last ? "Done" : step === 0 ? "Show me" : "Next"}{!last && <ArrowRight className="size-4" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
