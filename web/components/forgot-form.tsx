"use client";

import * as React from "react";
import { Loader2, MailCheck, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ForgotForm({ ready }: { ready: boolean }) {
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(ready ? null : "Password resets aren't set up on this site yet. Contact the site owner.");
  const [done, setDone] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError("Enter the email you signed up with.");
    setBusy(true); setError(null);
    try {
      const r = await fetch("/auth/forgot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!r.ok || !d.ok) setError(d.error ?? "Something went wrong. Try again.");
      else setDone(d.message ?? "Request sent.");
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div role="status" className="space-y-3 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-600"><MailCheck className="size-6" /></span>
        <p className="font-medium">Request sent</p>
        <p className="text-sm text-muted-foreground">{done}</p>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <p className="text-sm text-muted-foreground">
        Enter the email you signed up with. An administrator will set a new password and send it to you.
      </p>
      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <Input id="email" type="email" autoComplete="username" inputMode="email" placeholder="you@company.com" className="h-11 text-base"
          value={email} onChange={(e) => setEmail(e.target.value)} disabled={!ready || busy} />
      </div>
      {error && <p role="alert" className="rounded-md border border-brick/30 bg-brick/10 px-3 py-2 text-sm text-brick">{error}</p>}
      <Button type="submit" className="h-11 w-full text-base" disabled={!ready || busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        {busy ? "Sending…" : "Request a password reset"}
      </Button>
    </form>
  );
}
