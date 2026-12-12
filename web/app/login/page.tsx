import type { Metadata } from "next";
import { Cloud, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { CloudArt } from "@/components/cloud-art";
import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { SignupForm } from "@/components/signup-form";
import { accountsReady } from "@/lib/accounts";
import { RotatingHeadline } from "@/components/login-showcase";
import { Logo, LogoMark } from "@/components/logo";
import { authConfigured, safeNext } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in · R-Cloud-AI" };

const POINTS = [
  { icon: Cloud, text: "Google Cloud and Azure from one console" },
  { icon: Sparkles, text: "Claude plans provisioning and second-opinions incidents" },
  { icon: Wrench, text: "Scripted runbooks fix issues the same way every time" },
  { icon: ShieldCheck, text: "Safe by default: every plan stops for your review" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  // After sign-in you land on the introduction, unless you were sent here from another page.
  const sp = await searchParams;
  const asked = sp.next;
  const signup = sp.mode === "signup";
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
              <li key={p.text} className="rca-fade-up flex items-start gap-2.5 text-sm text-slate-300" style={{ animationDelay: `${360 + i * 80}ms` }}>
                <p.icon className="mt-0.5 size-4 shrink-0 text-sky-400" aria-hidden />
                {p.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-[13px] text-slate-500">R-Cloud-AI · A vision by Ramya</p>
      </aside>

      <main className="relative flex flex-col justify-center overflow-hidden bg-background px-5 py-10 sm:px-10">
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
            <h2 className="text-[28px] font-semibold tracking-tight">{signup ? "Create an account" : "Welcome"}</h2>
            <p className="text-muted-foreground">{signup ? "Request access to the cloud operations console." : "Sign in to your cloud operations console."}</p>
          </div>

          <div className="rca-fade-up rounded-2xl border bg-card p-6 shadow-[0_10px_40px_-12px_rgb(37_99_235/0.25)]" style={{ animationDelay: "250ms" }}>
            {signup ? <SignupForm ready={accountsReady()} /> : <LoginForm next={next} ready={ready} />}
          </div>
          <p className="rca-fade-up text-center text-sm text-muted-foreground" style={{ animationDelay: "300ms" }}>
            {signup
              ? <>Already have an account? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></>
              : <>New here? <Link href="/login?mode=signup" className="font-medium text-primary hover:underline">Create an account</Link></>}
          </p>

          <p className="rca-fade-up rounded-lg border bg-card p-3.5 text-[13px] text-muted-foreground" style={{ animationDelay: "350ms" }}>
            This signs you in to R-Cloud-AI only. Your Google Cloud and Azure accounts are connected later, when you create a project in Live mode.
          </p>
        </div>
      </main>
    </div>
  );
}
