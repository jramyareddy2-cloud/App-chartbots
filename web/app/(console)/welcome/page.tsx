import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity, ArrowRight, Bot, CheckCircle2, ClipboardList, FileCode2, KeyRound, LayoutDashboard,
  ListChecks, LockKeyhole, MessageSquareText, OctagonX, Rocket, ShieldCheck, Sparkles, Stethoscope, Wallet,
} from "lucide-react";
import { cookies } from "next/headers";
import { CloudArt } from "@/components/cloud-art";
import { profileFor } from "@/lib/profile";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

export const metadata: Metadata = {
  title: "R-Cloud-AI · One AI. Multiple clouds. Smarter operations.",
  description: "A cloud operations console for Google Cloud and Azure: AI-planned provisioning, scripted troubleshooting, and guardrails that stop for review before anything changes.",
};

const FEATURES = [
  {
    icon: LayoutDashboard, name: "Cloud Pulse", lede: "The whole estate on one screen.",
    points: ["Health, cost and open incidents for both clouds", "Run-rate trend, health and spend charts", "Service levels and error budgets at a glance"],
  },
  {
    icon: Rocket, name: "Provision", lede: "Create safely, from a blank project to a new workload.",
    points: ["New project: a blank Google Cloud project or Azure resource group in 9 steps", "Maintenance request: describe what you need, Claude drafts the plan", "Terraform, cost estimate, SRE report, then STOP"],
  },
  {
    icon: Stethoscope, name: "Troubleshoot", lede: "Runbooks that fix issues the same way every time.",
    points: ["9 scripted runbooks: disks, pods, databases, network, deploys, quota", "You choose the fix; a verify step confirms it", "A postmortem draft, and Claude for a second opinion"],
  },
  {
    icon: Activity, name: "Activity", lede: "Every change, in order.",
    points: ["Provisions, failures, fixes and plans", "Time to resolve for every incident", "A clear audit trail for reviews"],
  },
];

const STEPS = [
  { icon: MessageSquareText, title: "Describe it", text: "Ask in plain English, for example \"a small staging Postgres for the orders service\", or pick an incident." },
  { icon: Sparkles, title: "Review the plan", text: "Claude answers with an editable screen, not a wall of text: size, region, cost and quota update as you change it." },
  { icon: ShieldCheck, title: "Run it safely", text: "Dry run by default. Real projects get Terraform to review and a STOP before anything is applied." },
];

const SAFETY = [
  { icon: Wallet, text: "New projects start empty: no VMs or Kubernetes until you decide" },
  { icon: OctagonX, text: "Every workflow ends at STOP; Terraform is written, never applied" },
  { icon: FileCode2, text: "Every step shows the exact gcloud, az or Terraform it would run" },
  { icon: LockKeyhole, text: "Signed-in access only; the API answers this website alone" },
  { icon: KeyRound, text: "Live runs use your own Google or Microsoft sign-in" },
  { icon: ListChecks, text: "Every action is logged in Activity" },
];

const STACK = ["Next.js 15", "TypeScript", "Tailwind CSS", "shadcn/ui", "Google A2UI", "Claude", "Google ADK", "LangGraph", "FastAPI", "Terraform / OpenTofu"];

function PreviewCard() {
  /* A drawn preview of Cloud Pulse, using the sample estate's real figures. */
  const kpis = [["Resources", "14"], ["Run-rate", "$1,482"], ["Incidents", "5"], ["Healthy", "64%"]];
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl shadow-black/30 backdrop-blur" aria-hidden>
      <div className="mb-3 flex items-center gap-2 text-[12px] text-slate-400">
        <span className="size-2.5 rounded-full bg-red-400/80" /><span className="size-2.5 rounded-full bg-amber-400/80" /><span className="size-2.5 rounded-full bg-emerald-400/80" />
        <span className="ml-2">Cloud Pulse · sample estate</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {kpis.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-white/[0.06] p-2.5">
            <div className="text-[11px] text-slate-400">{k}</div>
            <div className="text-lg font-semibold text-white">{v}</div>
          </div>
        ))}
      </div>
      <svg viewBox="0 0 300 90" className="mt-3 h-auto w-full">
        <defs>
          <linearGradient id="wp-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f47230" stopOpacity="0.35" /><stop offset="1" stopColor="#f47230" stopOpacity="0" /></linearGradient>
          <linearGradient id="wp-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#338ced" stopOpacity="0.35" /><stop offset="1" stopColor="#338ced" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 88 C40 88 50 86 70 60 C85 44 100 50 120 50 C150 50 160 30 180 22 C210 14 240 14 300 10 V90 H0Z" fill="url(#wp-a)" />
        <path d="M0 88 C40 88 50 86 70 60 C85 44 100 50 120 50 C150 50 160 30 180 22 C210 14 240 14 300 10" fill="none" stroke="#f47230" strokeWidth="2" />
        <path d="M0 89 C50 89 70 87 95 82 C110 79 115 40 130 36 C160 30 175 30 195 24 C230 22 260 22 300 22 V90 H0Z" fill="url(#wp-g)" />
        <path d="M0 89 C50 89 70 87 95 82 C110 79 115 40 130 36 C160 30 175 30 195 24 C230 22 260 22 300 22" fill="none" stroke="#338ced" strokeWidth="2" />
      </svg>
    </div>
  );
}

export default async function WelcomePage() {
  const me = await profileFor((await verifySession((await cookies()).get(SESSION_COOKIE)?.value))?.email);
  // The first page after sign-in; it sits in the console under "Introduction".
  const cta = { href: "/", label: "Open Cloud Pulse" };

  return (
    <div className="space-y-14">
      <section className="relative overflow-hidden rounded-2xl bg-ink text-slate-200">
        <div className="pointer-events-none absolute -top-40 right-0 size-[620px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.35),transparent_65%)]" aria-hidden />
        <div className="pointer-events-none absolute -bottom-56 -left-40 size-[520px] rounded-full bg-[radial-gradient(circle,rgba(6,182,212,0.2),transparent_65%)]" aria-hidden />
        <div className="relative grid items-center gap-10 px-6 py-10 sm:px-10 sm:py-12 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:py-14">
          <div className="space-y-7">
            {me && (
              <p className="rca-fade-up text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Welcome <span className="bg-gradient-to-r from-sky-300 to-cyan-300 bg-clip-text text-transparent">{me.first}</span>!!
              </p>
            )}
            <p className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-[13px] text-sky-300">
              <Bot className="size-4" aria-hidden /> Intelligence meets infrastructure
            </p>
            <h1 className="max-w-xl text-4xl leading-[1.05] font-semibold tracking-tight text-balance text-white sm:text-5xl">
              One AI. Multiple clouds. Smarter operations.
            </h1>
            <p className="max-w-xl text-lg text-slate-300">
              R-Cloud-AI is one console for Google Cloud and Azure. Claude plans provisioning with you, scripted runbooks fix incidents the same way every time, and every workflow stops for your review before anything changes.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={cta.href} className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary/90">
                {cta.label}<ArrowRight className="size-4" aria-hidden />
              </Link>
              <a href="#features" className="inline-flex h-11 items-center rounded-md border border-white/20 px-5 text-base font-medium text-white hover:bg-white/10">
                See what it does
              </a>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[520px]">
            <CloudArt animated className="mx-auto h-auto w-full max-w-[400px]" />
            <div className="mt-4 sm:mx-6"><PreviewCard /></div>
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-sm font-medium text-primary">What it does</p>
          <h2 className="text-3xl font-semibold tracking-tight text-balance">Four places to run your cloud</h2>
          <p className="text-muted-foreground">Explore it on a sample estate of 14 resources across both clouds, with real incidents to work.</p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {FEATURES.map((f) => (
            <article key={f.name} className="border bg-card p-6">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden><f.icon className="size-5" /></span>
                <div>
                  <h3 className="text-lg font-semibold">{f.name}</h3>
                  <p className="text-sm text-muted-foreground">{f.lede}</p>
                </div>
              </div>
              <ul className="mt-5 space-y-2.5">
                {f.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5 text-[15px]">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{pt}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-primary/25 bg-primary/5 p-6">
            <div className="flex items-center gap-2 text-primary"><Sparkles className="size-5" aria-hidden /><h3 className="font-semibold">Live AI workflow for provisioning</h3></div>
            <p className="mt-3 text-[15px] text-muted-foreground">
              Claude, through Google ADK, reads the estate and answers in A2UI: an interactive plan you edit, with cost and quota checked as you go. On a real project it writes Terraform for review.
            </p>
          </div>
          <div className="rounded-xl border bg-card p-6">
            <div className="flex items-center gap-2"><ClipboardList className="size-5 text-primary" aria-hidden /><h3 className="font-semibold">Scripted workflow for troubleshooting</h3></div>
            <p className="mt-3 text-[15px] text-muted-foreground">
              LangGraph runbooks run the same checks in the same order, show the evidence, and wait for you to choose the fix. Predictable, repeatable and auditable.
            </p>
          </div>
        </div>
      </section>

      <section id="how" className="scroll-mt-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-sm font-medium text-primary">How it works</p>
          <h2 className="text-3xl font-semibold tracking-tight">From a sentence to a safe plan in three steps</h2>
        </div>
        <ol className="mt-10 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative border bg-card p-6">
              <span className="absolute top-5 right-5 text-sm font-semibold text-muted-foreground" aria-hidden>Step {i + 1}</span>
              <span className="grid size-11 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white" aria-hidden><s.icon className="size-5" /></span>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-[15px] text-muted-foreground">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="safety" className="scroll-mt-6 rounded-2xl bg-ink text-slate-200">
        <div className="px-6 py-10 sm:px-10 sm:py-12">
          <div className="max-w-2xl space-y-2">
            <p className="text-sm font-medium text-sky-400">Safety</p>
            <h2 className="text-3xl font-semibold tracking-tight text-white">Guardrails first</h2>
            <p className="text-slate-400">Built so nothing changes in your cloud without a review.</p>
          </div>
          <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {SAFETY.map((s) => (
              <li key={s.text} className="flex items-start gap-3 rounded-lg border border-white/10 bg-white/[0.04] p-4 text-[15px]">
                <s.icon className="mt-0.5 size-5 shrink-0 text-sky-400" aria-hidden />{s.text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground">Built with</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {STACK.map((t) => <li key={t} className="rounded-full border bg-card px-3 py-1.5 text-sm">{t}</li>)}
        </ul>
      </section>

      <section>
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-gradient-to-br from-[#1d4ed8] to-[#0891b2] p-8 text-white sm:flex-row sm:items-center sm:p-10">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">Ready to look around?</h2>
            <p className="text-blue-100">Open Cloud Pulse to see the estate, create a project or work an incident.</p>
          </div>
          <Link href={cta.href} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-white px-5 text-base font-medium text-[#1d4ed8] hover:bg-blue-50">
            {cta.label}<ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </section>

    </div>
  );
}
