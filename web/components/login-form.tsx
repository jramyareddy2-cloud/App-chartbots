"use client";

import * as React from "react";
import { Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { CapsLockHint, useCapsLock } from "@/components/password-extras";

export function LoginForm({ next, ready }: { next: string; ready: boolean }) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const caps = useCapsLock();
  const [error, setError] = React.useState<string | null>(
    ready ? null : "Sign-in is not set up on this server yet. An administrator needs to run npm run create-user in the web folder.",
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, next }),
      });
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; next?: string; error?: string };
      if (!r.ok || !data.ok) {
        setError(data.error ?? "Sign-in failed. Try again.");
        setBusy(false);
        return;
      }
      window.location.assign(data.next ?? "/");
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <Input id="email" type="email" autoComplete="username" inputMode="email" placeholder="you@company.com" className="h-11 text-base"
          value={email} onChange={(e) => setEmail(e.target.value)} disabled={!ready || busy} />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between">
          <label htmlFor="password" className="text-sm font-medium">Password</label>
          <Link href="/login?mode=forgot" className="text-sm font-medium text-primary hover:underline">Forgot password?</Link>
        </div>
        <div className="relative">
          <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" className="h-11 pr-12 text-base"
            value={password} onChange={(e) => setPassword(e.target.value)} disabled={!ready || busy} {...caps.handlers} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <CapsLockHint on={caps.on} />
      </div>
      {error && <p role="alert" className="rounded-md border border-brick/30 bg-brick/10 px-3 py-2 text-sm text-brick">{error}</p>}
      <Button type="submit" className="h-11 w-full text-base" disabled={!ready || busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
        {busy ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
