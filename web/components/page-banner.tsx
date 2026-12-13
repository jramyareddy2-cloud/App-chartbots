import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/count-up";

/* The dark header band at the top of each working page: what the page is for, plus a
   few live figures so the page opens with something to read. */

export type BannerStat = { label: string; value: React.ReactNode; tone?: "ok" | "warn" | "bad" };

const TONE = { ok: "text-emerald-300", warn: "text-amber-300", bad: "text-red-300" } as const;

export function PageBanner({ eyebrow, title, text, icon: Icon, stats, children }: {
  eyebrow: string; title: React.ReactNode; text?: React.ReactNode; icon: LucideIcon; stats?: BannerStat[]; children?: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-ink text-slate-300">
      <div className="rca-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden />
      <div className="pointer-events-none absolute -top-32 -right-24 size-[420px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.35),transparent_65%)]" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 left-1/3 size-[360px] rounded-full bg-[radial-gradient(circle,rgba(6,182,212,0.16),transparent_65%)]" aria-hidden />
      <div className="relative grid gap-6 p-6 sm:p-8 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
        <div className="flex gap-4">
          <span className="hidden size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-lg shadow-blue-900/40 sm:grid" aria-hidden>
            <Icon className="size-6" />
          </span>
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-medium text-sky-400">{eyebrow}</p>
            <h1 className="text-2xl font-semibold tracking-tight text-balance text-white sm:text-3xl">{title}</h1>
            {text && <p className="max-w-2xl text-[15px] text-slate-300">{text}</p>}
            {children && <div className="flex flex-wrap gap-2 pt-2">{children}</div>}
          </div>
        </div>
        {!!stats?.length && (
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2">
            {stats.map((s) => (
              <div key={s.label} className="min-w-[128px] rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 backdrop-blur">
                <dt className="text-xs text-slate-400">{s.label}</dt>
                <dd className={cn("mt-0.5 text-xl font-semibold text-white tabular-nums", s.tone && TONE[s.tone])}><CountUp value={s.value} /></dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

/* A step in a "what happens next" panel. */
export function FlowSteps({ steps, className }: { steps: { icon: React.ComponentType<{ className?: string }>; title: string; text: string; stop?: boolean }[]; className?: string }) {
  return (
    <ol className={cn("relative space-y-5", className)}>
      {steps.map((s, i) => (
        <li key={s.title} className="relative flex gap-4">
          {i < steps.length - 1 && <span className="absolute top-10 bottom-[-20px] left-[19px] w-px bg-border" aria-hidden />}
          <span className={cn("relative grid size-10 shrink-0 place-items-center rounded-full border-2 bg-card",
            s.stop ? "border-brick/40 text-brick" : "border-primary/30 text-primary")} aria-hidden>
            <s.icon className="size-[18px]" />
          </span>
          <div className="min-w-0 pt-1">
            <p className={cn("font-semibold", s.stop && "text-brick")}>
              <span className="mr-1.5 text-muted-foreground tabular-nums">{i + 1}.</span>{s.title}
            </p>
            <p className="text-sm text-muted-foreground">{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
