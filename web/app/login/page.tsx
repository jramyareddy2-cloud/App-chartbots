import type { Metadata } from "next";
import { Cloud, KeyRound, Lock, ScrollText, ShieldCheck, Sparkles, UserCheck, Wrench } from "lucide-react";
import { CloudArt } from "@/components/cloud-art";
import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { SignupForm } from "@/components/signup-form";
import { ForgotForm } from "@/components/forgot-form";
import { accountsReady } from "@/lib/accounts";
import { RotatingHeadline } from "@/components/login-showcase";
import { Logo, LogoMark } from "@/components/logo";
import { authConfigured, safeNext } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in · R-Cloud-AI" };

const TRUST = [
  { icon: UserCheck, text: "Approval-based access" },
  { icon: KeyRound, text: "Encrypted sessions" },
  { icon: ScrollText, text: "Every change logged" },
];

function Footer({ className }: { className?: string }) {
  return (
    <p className={className}>
      © 2026 R-Cloud-AI · <Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link>
    </p>
  );
}

const POINTS = [
  { icon: Cloud, text: "Google Cloud and Azure from one console" },
  { icon: Sparkles, text: "Advanced AI plans provisioning and second-opinions incidents" },
  { icon: Wrench, text: "Scripted runbooks fix issues the same way every time" },
  { icon: ShieldCheck, text: "Safe by default: every plan stops for your review" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string; reason?: string }> }) {
  // After sign-in you land on the introduction, unless you were sent here from another page.
  const sp = await searchParams;
  const asked = sp.next;
  const signup = sp.mode === "signup";
  const forgot = !signup && sp.mode === "forgot";
  const next = asked ? safeNext(asked) : "/welcome";
  const ready = authConfigured();
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-ink px-12 py-10 text-slate-200 lg:flex lg:flex-col">
        <div className="rca-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="rca-drift pointer-events-none absolute -top-40 -right-40 size-[520px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.4),transparent_65%)]" aria-hidden />
        <div className="rca-drift-late pointer-events-none absolute -bottom-48 -left-32 size-[480px] rounded-full bg-[radial-gradient(circle,rgba(6,182,212,0.25),transparent_65%)]" aria-hidden />
        <div className="relative rca-fade-up"><Logo /></div>
        <div className="relative my-auto flex flex-col items-center space-y-7 py-8 text-center">
          <RotatingHeadline className="rca-fade-up mx-auto max-w-lg text-[40px] leading-[1.08] font-semibold tracking-tight text-balance text-white" />
          <div className="rca-fade-up flex w-full justify-center" style={{ animationDelay: "120ms" }}>
            <CloudArt animated className="h-auto w-full max-w-[400px]" />
          </div>
          <ul className="grid w-full max-w-lg gap-3 text-left sm:grid-cols-2">
            {POINTS.map((p, i) => (
              <li key={p.text} className="rca-fade-up flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-slate-300 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] backdrop-blur-sm transition-colors hover:border-sky-400/30 hover:bg-white/[0.07]" style={{ animationDelay: `${360 + i * 80}ms` }}>
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-sky-400/10"><p.icon className="size-4 text-sky-400" aria-hidden /></span>
                {p.text}
              </li>
            ))}
          </ul>
        </div>
        <Footer className="relative text-[13px] text-slate-500 [&_a]:text-slate-400" />
      </aside>

      <main className="rca-auth relative flex flex-col justify-center overflow-hidden bg-background px-5 py-10 sm:px-10">
        <div className="rca-dots pointer-events-none absolute inset-0" aria-hidden />
        <div className="pointer-events-none absolute top-1/2 left-1/2 size-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.10),transparent_62%)]" aria-hidden />
        <div className="rca-drift pointer-events-none absolute -top-32 -right-32 size-[360px] rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.10),transparent_65%)]" aria-hidden />
        <div className="relative mx-auto w-full max-w-[400px] space-y-8">
          <div className="space-y-5 lg:hidden">
            <div className="flex items-center gap-3">
              <LogoMark className="size-10" />
              <div className="leading-tight">
                <div className="text-lg font-semibold">R-Cloud-AI</div>
                <div className="text-[13px] text-muted-foreground">Intelligence meets infrastructure</div>
              </div>
            </div>
            <div className="rounded-2xl bg-ink px-5 py-4">
              <CloudArt animated id="la-phone" className="mx-auto h-auto w-full max-w-[260px]" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-balance">One AI. Multiple clouds. Smarter operations.</p>
          </div>

          <div className="rca-fade-up space-y-1.5" style={{ animationDelay: "150ms" }}>
            <span className="mb-2 inline-flex items-center gap-2 rounded-full border bg-card/80 px-3 py-1 text-xs font-medium text-foreground/80 shadow-sm backdrop-blur">
              <span className="relative flex size-2" aria-hidden>
                <span className="rca-ping absolute inline-flex size-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              Google Cloud · Azure · Advanced AI
            </span>
            <h2 className="text-[28px] font-semibold tracking-tight">{signup ? "Create an account" : forgot ? "Reset your password" : "Welcome"}</h2>
            <p className="text-muted-foreground">{signup ? "Request access to the cloud operations console." : forgot ? "We'll ask an administrator to set a new one for you." : "Sign in to your cloud operations console."}</p>
          </div>

          <div className="rca-fade-up rounded-2xl border bg-card p-6 shadow-[0_10px_40px_-12px_rgb(37_99_235/0.25)]" style={{ animationDelay: "250ms" }}>
            {signup ? <SignupForm ready={accountsReady()} /> : forgot ? <ForgotForm ready={accountsReady()} /> : <LoginForm next={next} ready={ready} />}
          </div>
          <p className="rca-fade-up text-center text-sm text-muted-foreground" style={{ animationDelay: "300ms" }}>
            {signup || forgot
              ? <>{forgot ? "Remembered it?" : "Already have an account?"} <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></>
              : <>New here? <Link href="/login?mode=signup" className="font-medium text-primary hover:underline">Create an account</Link></>}
          </p>

          <div className="rca-fade-up space-y-4 border-t pt-6" style={{ animationDelay: "350ms" }}>
            <ul className="grid grid-cols-3 gap-2">
              {TRUST.map((t) => (
                <li key={t.text} className="flex flex-col items-center gap-1.5 rounded-xl border bg-card/80 px-2 py-2.5 text-center text-xs leading-tight font-medium text-foreground/80 shadow-sm backdrop-blur">
                  <span className="grid size-7 place-items-center rounded-full bg-emerald-500/10"><t.icon className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden /></span>
                  {t.text}
                </li>
              ))}
            </ul>
            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0" aria-hidden />Secure sign-in · Your cloud accounts connect separately
            </p>
            <Footer className="text-center text-xs text-muted-foreground lg:hidden" />
          </div>
        </div>
      </main>
    </div>
  );
}
