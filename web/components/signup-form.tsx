"use client";

import * as React from "react";
import Link from "next/link";
import { BadgeCheck, CheckCircle2, ChevronDown, Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CapsLockHint, StrengthMeter, useCapsLock } from "@/components/password-extras";

export function SignupForm({ ready }: { ready: boolean }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const caps = useCapsLock();
  const [again, setAgain] = React.useState("");
  const [cloudOpen, setCloudOpen] = React.useState(false);
  const [cloudEmail, setCloudEmail] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(
    ready ? null : "Creating accounts isn't set up on this site yet. Ask the site owner to connect its account store.",
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError("Enter a valid email address.");
    if (password.length < 10) return setError("Use a password of at least 10 characters.");
    if (password !== again) return setError("The two passwords don't match.");
    if (cloudEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cloudEmail.trim())) return setError("Enter a valid entitlement email, or leave it empty.");
    setBusy(true); setError(null);
    try {
      const r = await fetch("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email, password, cloud_email: cloudEmail }) });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!r.ok || !d.ok) setError(d.error ?? "Couldn't create the account. Try again.");
      else setDone(d.message ?? "Request received.");
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="space-y-4 text-center" role="status">
        <CheckCircle2 className="mx-auto size-10 text-emerald-500" />
        <div className="space-y-1">
          <p className="font-semibold">Account requested</p>
          <p className="text-sm text-muted-foreground">{done}</p>
        </div>
        <Button className="h-11 w-full" render={<Link href="/login" />} nativeButton={false}>Back to sign in</Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="name" className="text-sm font-medium">Full name</label>
        <Input id="name" autoComplete="name" className="h-11 text-base" value={name} onChange={(e) => setName(e.target.value)} disabled={!ready || busy} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@company.com" className="h-11 text-base"
          value={email} onChange={(e) => setEmail(e.target.value)} disabled={!ready || busy} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password" className="text-sm font-medium">Password</label>
        <div className="relative">
          <Input id="password" type={show ? "text" : "password"} autoComplete="new-password" className="h-11 pr-12 text-base"
            value={password} onChange={(e) => setPassword(e.target.value)} disabled={!ready || busy} aria-describedby="pw-hint" {...caps.handlers} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <CapsLockHint on={caps.on} />
        <StrengthMeter id="pw-hint" password={password} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="again" className="text-sm font-medium">Confirm password</label>
        <Input id="again" type={show ? "text" : "password"} autoComplete="new-password" className="h-11 text-base"
          value={again} onChange={(e) => setAgain(e.target.value)} disabled={!ready || busy} {...caps.handlers} />
        {again && again !== password && <p className="text-xs text-red-600 dark:text-red-400">The passwords don&rsquo;t match yet.</p>}
      </div>
      <div className="rounded-lg border border-dashed">
        <button type="button" onClick={() => setCloudOpen((o) => !o)} aria-expanded={cloudOpen} aria-controls="cloud-email-box"
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-primary">
          <BadgeCheck className="size-4" aria-hidden />
          <span className="flex-1">{cloudEmail ? `Entitlement email: ${cloudEmail}` : "Add an entitlement email (optional)"}</span>
          <ChevronDown className={`size-4 transition-transform ${cloudOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {cloudOpen && (
          <div id="cloud-email-box" className="space-y-1.5 border-t px-3 pt-3 pb-3">
            <label htmlFor="cloud-email" className="text-sm font-medium">Entitlement email</label>
            <Input id="cloud-email" type="email" inputMode="email" autoComplete="off" placeholder="you@gmail.com" className="h-11 text-base"
              value={cloudEmail} onChange={(e) => setCloudEmail(e.target.value)} disabled={!ready || busy} />
            <p className="text-xs text-muted-foreground">
              The Google or Microsoft account you&apos;ll use to create real projects. An administrator grants your entitlements to it.
              You can add or change it later on My profile.
            </p>
          </div>
        )}
      </div>
      {error && <p role="alert" className="rounded-md border border-brick/30 bg-brick/10 px-3 py-2 text-sm text-brick">{error}</p>}
      <Button type="submit" className="h-11 w-full text-base" disabled={!ready || busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
        {busy ? "Creating…" : "Create account"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">New accounts can sign in after an administrator approves them.</p>
    </form>
  );
}
