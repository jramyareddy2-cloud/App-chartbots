"use client";

import * as React from "react";
import Link from "next/link";
import { Bot, MessageCircleQuestion, Send, X } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { money } from "@/lib/estate";
import { cn } from "@/lib/utils";

/* A help bot that runs entirely in the browser: no AI model and no API calls. It matches what people type
   against a built-in set of answers about using R-Cloud-AI, and reads a few live figures from the estate. */

type Live = { resources: number; incidents: number; runRate: string };
type Entry = { id: string; q: string; keys: string[]; a: (l: Live) => string; link?: [string, string] };

const KB: Entry[] = [
  { id: "about", q: "What is R-Cloud-AI?", keys: ["what is", "about", "r-cloud-ai", "this app", "this site", "overview", "purpose"],
    a: () => "R-Cloud-AI is a cloud operations console for Google Cloud and Azure. It creates projects with scripted, reviewable steps, plans changes with an AI agent that answers in A2UI, and fixes incidents with scripted runbooks.",
    link: ["/welcome", "Read the introduction"] },
  { id: "new-project", q: "How do I create a new project?", keys: ["create project", "new project", "make project", "create a project", "provision project", "landing zone", "resource group"],
    a: () => "Go to Provision → New project. Pick Google Cloud or Azure, choose the organization, application and environment, type a project name, pick a region and the APIs, then run. Dry run shows every step without creating anything; Live creates it for real after you sign in to the cloud.",
    link: ["/provision?mode=project", "Open New project"] },
  { id: "project-id", q: "How is the project ID made?", keys: ["project id", "id generated", "random", "suffix", "unique id", "project name"],
    a: () => "You only type the project name, for example rcloud-dev-001. When you run, the server adds a dash and 4 random characters to make the Google Cloud project ID, such as rcloud-dev-001-q92s. Running again with the same name keeps the same ID." },
  { id: "org", q: "Why can't I see my organization?", keys: ["organization", "org", "organisation", "org id", "dropdown", "drop down", "drop-down"],
    a: () => "The Organization list comes from your Google Cloud console, so sign in to Google first: use the link under the Organization field. Only organizations your Google account belongs to appear. Personal Gmail accounts usually have none; then choose \"No organization\" and the folder path is kept as labels." },
  { id: "folders", q: "How are folders organised?", keys: ["folder", "folders", "structure", "hierarchy", "env", "environment", "app folder", "path"],
    a: () => "Projects go into organization → environment → application folders, for example jramyareddy2-org / dev / rcloud / rcloud-dev-001-q92s. Folders only exist inside a Google Cloud organization; without one, and on Azure, the same path is saved as labels or tags." },
  { id: "live", q: "What is the difference between Dry run and Live?", keys: ["dry run", "live", "difference", "simulate", "real cloud", "mode"],
    a: () => "Dry run walks through every step and shows the exact gcloud or az command, but creates nothing. Live makes the real calls with your own Google or Microsoft sign-in, which opens in a pop-up when you choose Live." },
  { id: "signin-cloud", q: "How do I sign in to Google Cloud or Azure?", keys: ["sign in google", "google sign", "microsoft", "azure sign", "popup", "pop-up", "oauth", "login google", "connect"],
    a: () => "Choose Live on the Review step of New project, or use \"Sign in to Google\" under the Organization field. A Google or Microsoft window opens; pick your account and allow access. Your browser must allow pop-ups for this site." },
  { id: "terms", q: "Enable APIs failed with a terms of service error", keys: ["terms", "terms of service", "tos", "enable apis failed", "accept terms"],
    a: () => "That Google account hasn't accepted the Google Cloud Terms of Service yet. Open console.cloud.google.com while signed in as the same account you used for Live, accept the terms, then run again with the same project name." },
  { id: "permission", q: "Create folders failed with permission denied", keys: ["permission", "denied", "403", "folders list", "folder admin", "project creator", "iam"],
    a: () => "Your Google account needs the Folder Admin and Project Creator roles on the organization. In the Google Cloud console open IAM & Admin → IAM with the organization selected, grant both roles to your account, wait a minute and run again." },
  { id: "service-account", q: "What service account is created?", keys: ["service account", "identity", "managed identity", "sa"],
    a: () => "Each project gets one service account named after the project, such as rcloud-dev-001-sa, with no keys and no roles. On Azure it is a managed identity called id-<name>. You don't type either." },
  { id: "owner", q: "What is the owner label?", keys: ["owner", "label", "labels", "tags", "owner label"],
    a: () => "Every project is labelled with the site administrator as owner, whoever runs it, plus org, env, app and managed-by labels. The person who ran it is recorded on the Activity page." },
  { id: "maintenance", q: "How do I change an existing project?", keys: ["maintenance", "change", "existing project", "add resource", "vm", "database", "cluster", "modify", "terraform"],
    a: () => "Use Provision → Maintenance request. Pick the target project from the drop-down, describe the change in plain English, and the AI agent drafts an editable plan. For a real project it writes the Terraform and readiness checks, then stops: nothing is applied.",
    link: ["/provision?mode=resource", "Open Maintenance request"] },
  { id: "delete", q: "How do I delete a project?", keys: ["delete", "remove", "deletion", "destroy", "tear down", "cleanup", "clean up"],
    a: () => "Open Provision → Maintenance request, pick the project, and click \"Request deletion\". An administrator then approves it on the Approvals page, and the deletion runs with their own cloud sign-in. Google keeps a deleted project restorable for 30 days.",
    link: ["/provision?mode=resource", "Open Maintenance request"] },
  { id: "approvals", q: "Who approves deletions?", keys: ["approve", "approval", "approvals", "admin", "administrator", "pending"],
    a: () => "Administrators see Approvals in the menu, with a badge counting waiting requests. They can approve and delete, or reject. New accounts are approved the same way on the Users page." },
  { id: "account", q: "How do new people get access?", keys: ["account", "sign up", "signup", "register", "create account", "new user", "access", "invite"],
    a: () => "On the login page, choose \"Create an account\". The account waits until an administrator approves it on the Users page; after that the person can sign in." },
  { id: "password", q: "I forgot my password", keys: ["password", "forgot", "reset", "locked", "can't sign in", "cannot login"],
    a: () => "To change your password, click your round initials at the bottom of the menu and choose Change password. If you've forgotten it, ask an administrator: they can set a new one for you on the Users page.",
    link: ["/profile?tab=password", "Change password"] },
  { id: "entitlements", q: "Why can't I create a Live project?", keys: ["entitlement", "entitlements", "permission", "not allowed", "can't create", "cannot create", "no access", "dry run only", "organization access", "my org"],
    a: () => "Live runs need an entitlement for where the project goes: an organization, No organization, or Azure. An administrator sets these on the Entitlements page. Until then you can still use Dry run, which creates nothing. Your current entitlements are shown on the last step of New project.",
    link: ["/provision?mode=project", "Open New project"] },
  { id: "profile", q: "Where is my profile?", keys: ["profile", "my account", "my details", "change name", "initials", "avatar", "rename"],
    a: () => "Click your round initials at the bottom of the menu (top right on phones). The menu has My profile, Change password, Cloud connections, My activity, Help and Sign out. On My profile you can also change your name.",
    link: ["/profile", "Open My profile"] },
  { id: "troubleshoot", q: "How do I fix an incident?", keys: ["incident", "fix", "troubleshoot", "runbook", "outage", "error", "alert", "broken", "down"],
    a: (l) => `Open Troubleshoot and pick an incident. Step through the runbook's checks, choose a fix and apply it; the incident closes and a postmortem is drafted. There ${l.incidents === 1 ? "is 1 open incident" : `are ${l.incidents} open incidents`} right now.`,
    link: ["/troubleshoot", "Open Troubleshoot"] },
  { id: "pulse", q: "How healthy is the estate?", keys: ["health", "healthy", "status", "pulse", "cloud pulse", "estate", "how many", "resources", "dashboard"],
    a: (l) => `The sample estate has ${l.resources} resources and ${l.incidents} open incident${l.incidents === 1 ? "" : "s"}, with a monthly run-rate of ${l.runRate}. Cloud Pulse shows health, cost and SLOs by cloud.`,
    link: ["/", "Open Cloud Pulse"] },
  { id: "cost", q: "What does it cost?", keys: ["cost", "price", "billing", "bill", "spend", "money", "budget", "charges"],
    a: (l) => `New project doesn't link a billing account, and its Cost estimate step shows the figure before anything runs. The sample estate's monthly run-rate is ${l.runRate}. Maintenance plans show a cost and quota check before you approve them.` },
  { id: "activity", q: "Where can I see who did what?", keys: ["activity", "history", "audit", "log", "who created", "who did"],
    a: () => "The Activity page lists every change, failure and fix, and a Project creation block shows each project with who created it, its ID and where it went.",
    link: ["/activity", "Open Activity"] },
  { id: "ai", q: "What does the AI agent do?", keys: ["ai", "claude", "agent", "a2ui", "plan", "llm", "model"],
    a: () => "The Advanced planner (Claude, through Google ADK) turns a plain-English request into an editable A2UI plan: cloud, type, size, region and cost, with its reasoning. It is used in Maintenance requests and for second opinions in Troubleshoot. This help bot is not AI; it answers from a fixed set of topics." },
  { id: "azure", q: "Does it work with Azure?", keys: ["azure", "subscription", "microsoft cloud"],
    a: () => "Yes. On Azure, New project creates a resource group with org, env and app tags, registers resource providers and creates a managed identity. Live uses your Microsoft sign-in." },
  { id: "signout", q: "How do I sign out?", keys: ["sign out", "log out", "logout", "signout"],
    a: () => "Use the sign-out button at the bottom of the menu, next to your email (top right on phones). To leave only a cloud sign-in, use \"Sign out of Google\" on the Review step of New project." },
];

const STOP = new Set(["a", "an", "the", "i", "me", "my", "do", "does", "how", "can", "to", "is", "are", "of", "in", "on", "for", "it", "and", "or", "what", "why", "with", "where", "when", "this", "that", "be", "you", "your", "we", "our", "please", "get", "there"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

function answer(text: string): { best: Entry | null; related: Entry[] } {
  const t = " " + text.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ") + " ";
  const ws = new Set(words(text));
  const scored = KB.map((e) => {
    let s = 0;
    for (const k of e.keys) {
      if (k.includes(" ") || k.includes("-")) { if (t.includes(" " + k + " ") || t.includes(k)) s += 3; }
      else if (ws.has(k.length > 3 ? k.replace(/s$/, "") : k)) s += 2;
    }
    for (const w of words(e.q)) if (ws.has(w)) s += 1;
    return { e, s };
  }).sort((a, b) => b.s - a.s);
  const best = scored[0].s >= 2 ? scored[0].e : null;
  return { best, related: scored.filter((x) => x.s > 0 && x.e !== best).slice(0, 2).map((x) => x.e) };
}

type Msg = { from: "you" | "bot"; text: string; link?: [string, string]; chips?: Entry[] };
const STARTERS = ["new-project", "delete", "org", "troubleshoot"].map((id) => KB.find((e) => e.id === id)!);

export function HelpBot() {
  const { resources } = useApp();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [msgs, setMsgs] = React.useState<Msg[]>([
    { from: "bot", text: "Hi! I can help you use R-Cloud-AI: creating projects, maintenance, approvals, sign-in and incidents. What would you like to know?", chips: STARTERS },
  ]);
  const end = React.useRef<HTMLDivElement>(null);
  const live: Live = {
    resources: resources.length,
    incidents: resources.filter((r) => r.incident).length,
    runRate: money(resources.reduce((a, r) => a + (r.cost || 0), 0)),
  };

  React.useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, open]);
  React.useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("rca-open-help", show);
    return () => window.removeEventListener("rca-open-help", show);
  }, []);
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function ask(text: string, entry?: Entry) {
    const t = text.trim();
    if (!t) return;
    const { best, related } = entry ? { best: entry, related: [] as Entry[] } : answer(t);
    const reply: Msg = best
      ? { from: "bot", text: best.a(live), link: best.link, chips: related }
      : { from: "bot", text: "I only know about using R-Cloud-AI, and I couldn't match that. Try one of these, or ask about projects, maintenance, deletions, sign-in, accounts or incidents.", chips: related.length ? related : STARTERS };
    setMsgs((m) => [...m, { from: "you", text: t }, reply]);
    setQ("");
  }

  return (
    <>
      {open && (
        <section role="dialog" aria-label="Help" className="fixed right-4 bottom-20 z-40 flex max-h-[min(560px,calc(100vh-7rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
          <header className="flex items-center gap-3 bg-ink px-4 py-3 text-white">
            <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-cyan-400" aria-hidden><Bot className="size-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">R-Cloud-AI help</p>
              <p className="text-xs text-slate-300">Answers about using this console</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close help" className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"><X className="size-4" /></button>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={cn("flex", m.from === "you" ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[88%] space-y-2 rounded-2xl px-3 py-2 text-sm", m.from === "you" ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>
                  <p className="whitespace-pre-line">{m.text}</p>
                  {m.link && <Link href={m.link[0]} onClick={() => setOpen(false)} className="inline-block font-medium text-primary underline-offset-2 hover:underline">{m.link[1]} →</Link>}
                  {!!m.chips?.length && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {m.chips.map((c) => (
                        <button key={c.id} type="button" onClick={() => ask(c.q, c)}
                          className="rounded-full border bg-card px-2.5 py-1 text-left text-xs hover:border-primary hover:text-primary">{c.q}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={end} />
          </div>
          <form className="flex items-center gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
            <label htmlFor="help-q" className="sr-only">Ask a question</label>
            <input id="help-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question…" autoComplete="off" autoFocus maxLength={300}
              className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <button type="submit" disabled={!q.trim()} aria-label="Send"
              className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-4" /></button>
          </form>
        </section>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Close help" : "Open help"}
        className="fixed right-4 bottom-4 z-40 grid size-14 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-600/30 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400">
        {open ? <X className="size-6" /> : <MessageCircleQuestion className="size-6" />}
      </button>
    </>
  );
}
