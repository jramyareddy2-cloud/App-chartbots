"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, MessageCircleQuestion, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useApp } from "@/components/app-provider";
import { money } from "@/lib/estate";
import { cn } from "@/lib/utils";
import { KB, byId, type Ctx, type Entry } from "@/lib/help-kb";

/* A help bot that answers in the browser first: no AI and no API calls for small talk
   ("hi", "thanks", "who are you"), matches questions against a built-in set of answers about using R-Cloud-AI,
   tolerates small typos, and reads a few live figures from the estate. Only questions it can't match go to the
   help AI (/auth/help, Gemini); if that is unavailable for any reason, the built-in reply is shown instead. */

/* ---------- small talk ---------- */

const rnd = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const partOfDay = () => { const h = new Date().getHours(); return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening"; };
type Talk = { id: string; re: RegExp; say: (c: Ctx) => string; chips?: string[]; standalone?: boolean };

const TALK: Talk[] = [
  { id: "greet", re: /^(hi+|hello+|hey+|hiya|howdy|yo|hola|namaste|greetings|good (morning|afternoon|evening|day))\b/,
    say: (c) => rnd([`Hi ${c.first}! 👋 How can I help today?`, `Hello ${c.first}! Good ${partOfDay()}. What would you like to do?`, `Hey ${c.first}! I'm here to help with R-Cloud-AI.`]) },
  { id: "howareyou", re: /\b(how (are|r) (you|u)|how's it going|how are things|what'?s up|wassup|sup)\b/,
    say: (c) => rnd([`I'm doing great, thanks for asking, ${c.first}! Both clouds are on my watch. How about you?`, "All good here, and ready to help! What are you working on?"]) },
  { id: "fine", re: /^(i'?m )?(good|fine|not bad|doing (well|good|great)|well)( thanks?| thank you)?[.!]*$/,
    say: () => "Glad to hear it! What can I help you with?", standalone: true },
  { id: "thanks", re: /\b(thanks?|thank (you|u)|thx|ty|cheers|appreciate)\b/,
    say: (c) => rnd([`You're welcome, ${c.first}! 😊`, "Happy to help!", "Any time! Anything else?"]), chips: [] },
  { id: "bye", re: /\b(bye|goodbye|see (you|ya)|cya|good ?night|talk later|that'?s all)\b/,
    say: (c) => rnd([`Bye ${c.first}! Have a great ${partOfDay()}. 👋`, "See you soon! I'm always here in the corner."]), chips: [] },
  { id: "who", re: /\b(who (are|r) (you|u)|your name|what are you|are you (a )?(bot|robot|human|real|ai))\b/,
    say: () => "I'm the R-Cloud-AI helper. I answer common questions instantly from a built-in list, and use AI for anything else. AI answers are labelled." },
  { id: "can", re: /^(help|help me|what can you do|what do you do|what do you know|options|menu|topics|\?)[?!.]*$|what can you (do|help)/,
    say: () => "I can explain how to create projects, run a dry run or a live run, turn on APIs, request access, delete a project, fix incidents, and find things in the console. Pick one below or just ask.",
    chips: ["new-project", "apis", "entitlements", "troubleshoot", "tour"], standalone: true },
  { id: "yes", re: /^(yes|yeah|yep|sure|ok(ay)?|cool|nice|great|awesome|perfect|got it|alright|k)[.!]*$/,
    say: () => rnd(["👍 Anything else I can help with?", "Great! What would you like to do next?"]), standalone: true },
  { id: "no", re: /^(no|nope|nah|not now|no thanks?)[.!]*$/,
    say: () => "No problem. I'm here whenever you need me.", chips: [], standalone: true },
  { id: "love", re: /\b(you'?re (great|awesome|amazing|the best|helpful|smart)|good (bot|job)|well done|love (it|you|this))\b/,
    say: () => rnd(["Aw, thank you! 😊", "That made my day! Thanks."]), chips: [] },
  { id: "upset", re: /\b(not working|doesn'?t work|useless|stupid|annoying|frustrat|broken bot|hate|confus|stuck|wrong answer)\b/,
    say: (c) => `Sorry about that, ${c.first}. Let's sort it out. Tell me which page you're on and what you tried, or pick one of these:`,
    chips: ["live-controls", "permission", "network", "signin-cloud"] },
  { id: "joke", re: /\b(joke|funny|make me laugh)\b/,
    say: () => rnd(["Why did the cloud engineer break up with the server? There was no connection. ☁️", "I tried to tell a UDP joke, but I'm not sure you got it.", "There are 10 kinds of people: those who understand binary and those who don't."]) },
  { id: "time", re: /\b(what time|what'?s the time|today'?s date|what day|what date)\b/,
    say: () => `It's ${new Date().toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}.` },
  { id: "me", re: /\b(who am i|my name|am i (an )?admin)\b/,
    say: (c) => `You're signed in as ${c.first}${c.admin ? ", and you're an administrator" : ""}.` },
];

/* ---------- matching ---------- */

const STOP = new Set(["a", "an", "the", "i", "me", "my", "do", "does", "how", "can", "to", "is", "are", "of", "in", "on", "for", "it", "and", "or", "what", "why", "with", "where", "when", "this", "that", "be", "you", "your", "we", "our", "please", "get", "there", "hi", "hello", "hey"]);
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9'\s-]/g, " ").replace(/\s+/g, " ").trim();
const stem = (w: string) => (w.length > 3 ? w.replace(/s$/, "") : w);
const words = (s: string) => norm(s).split(" ").filter((w) => w && !STOP.has(w)).map(stem);

// Allow one typo in longer words, so "projet" or "incidnet" still match.
function near(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; continue; }
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function score(text: string) {
  const t = " " + norm(text) + " ";
  const ws = words(text);
  const has = (k: string) => ws.some((w) => near(w, k));
  return KB.map((e) => {
    let s = 0;
    for (const k of e.keys) {
      if (k.includes(" ") || k.includes("-")) { if (t.includes(" " + k + " ") || t.includes(k)) s += 3; }
      else if (has(stem(k))) s += 2;
    }
    for (const w of words(e.q)) if (has(w)) s += 1;
    return { e, s };
  }).sort((a, b) => b.s - a.s);
}

/* ---------- component ---------- */

type Msg = { from: "you" | "bot"; text: string; link?: [string, string]; chips?: string[]; ai?: boolean };
const STORE = "rca-help-chat";
const PAGE_STARTERS: [string, string[]][] = [
  ["/provision", ["new-project", "live", "apis", "delete"]],
  ["/troubleshoot", ["troubleshoot", "live-controls", "activity"]],
  ["/entitlements", ["entitlements", "signin-cloud", "approvals"]],
  ["/approvals", ["approvals", "delete", "activity"]],
  ["/activity", ["activity", "owner", "delete"]],
  ["/welcome", ["tour", "about", "new-project"]],
  ["/", ["pulse", "troubleshoot", "new-project"]],
];
const startersFor = (path: string) => (PAGE_STARTERS.find(([p]) => (p === "/" ? path === "/" : path.startsWith(p)))?.[1] ?? ["new-project", "apis", "troubleshoot", "tour"]);

export function HelpBot({ firstName, admin = false }: { firstName?: string; admin?: boolean }) {
  const { resources } = useApp();
  const pathname = usePathname() || "/";
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [typing, setTyping] = React.useState(false);
  const [nudge, setNudge] = React.useState(false);
  const [msgs, setMsgs] = React.useState<Msg[]>([]);
  const end = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chat = React.useRef(0);
  const first = firstName?.trim() || "there";
  const ctx: Ctx = {
    resources: resources.length,
    incidents: resources.filter((r) => r.incident).length,
    runRate: money(resources.reduce((a, r) => a + (r.cost || 0), 0)),
    first, admin,
  };

  const hello = React.useCallback((): Msg => ({
    from: "bot",
    text: `Hi ${first}! 👋 I'm the R-Cloud-AI helper. Ask me anything about the console, or just say hello.`,
    chips: startersFor(pathname),
  }), [first, pathname]);

  // Keep the conversation for this browser tab, so it survives moving between pages.
  React.useEffect(() => {
    try { const saved = JSON.parse(sessionStorage.getItem(STORE) || "null"); if (Array.isArray(saved) && saved.length) { setMsgs(saved); return; } } catch {}
    setMsgs([hello()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => { if (msgs.length) try { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-40))); } catch {} }, [msgs]);

  // A small one-time greeting bubble next to the button.
  React.useEffect(() => {
    try { if (sessionStorage.getItem("rca-help-nudged")) return; } catch { return; }
    // Marked as seen only once it has actually appeared, so a quick page change doesn't skip it.
    const show = setTimeout(() => { setNudge(true); try { sessionStorage.setItem("rca-help-nudged", "1"); } catch {} }, 2500);
    const hide = setTimeout(() => setNudge(false), 11000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, []);

  React.useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, open, typing]);
  React.useEffect(() => { if (open) { setNudge(false); input.current?.focus(); } }, [open]);
  React.useEffect(() => () => clearTimeout(timer.current), []);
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

  function reply(text: string, entry?: Entry): { msg: Msg; action?: Entry["action"]; unknown?: boolean } {
    if (entry) return { msg: { from: "bot", text: entry.a(ctx), link: entry.link, chips: [] }, action: entry.action };
    const t = norm(text);
    const talk = TALK.find((x) => x.re.test(t));
    const ranked = score(text);
    const best = ranked[0].s >= 2 ? ranked[0].e : null;
    const related = ranked.filter((x) => x.s > 0 && x.e !== best).slice(0, 2).map((x) => x.e.id);
    // "Hi, how do I delete a project?" → greet briefly, then answer the question.
    if (talk && best && !talk.standalone && ["greet", "thanks", "howareyou"].includes(talk.id))
      return { msg: { from: "bot", text: `${talk.say(ctx).split(/(?<=[!.?])\s/)[0]} ${best.a(ctx)}`, link: best.link, chips: related }, action: best.action };
    if (talk && (!best || talk.standalone || ranked[0].s < 3))
      return { msg: { from: "bot", text: talk.say(ctx), chips: talk.chips ?? startersFor(pathname) } };
    if (best) return { msg: { from: "bot", text: best.a(ctx), link: best.link, chips: related }, action: best.action };
    return { msg: { from: "bot", text: `Hmm, I'm not sure about that one, ${first}. I know about using R-Cloud-AI: projects, live runs, APIs, access, deletions and incidents. Try one of these, or rephrase?`, chips: related.length ? related : startersFor(pathname) }, unknown: true };
  }

  function ask(text: string, entry?: Entry) {
    const t = text.trim();
    if (!t || typing) return;
    const { msg, action, unknown } = reply(t, entry);
    const history = msgs.slice(-6).map((m) => ({ from: m.from, text: m.text }));
    const gen = ++chat.current;
    setMsgs((m) => [...m, { from: "you", text: t }]);
    setQ("");
    setTyping(true);
    clearTimeout(timer.current);
    const show = (m: Msg) => {
      if (gen !== chat.current) return; // a new chat was started meanwhile
      setTyping(false);
      setMsgs((all) => [...all, m]);
      if (action === "tour") setTimeout(() => { setOpen(false); window.dispatchEvent(new Event("rca-start-tour")); }, 900);
    };
    if (unknown) {
      // Not in the built-in answers: ask the help AI. On any problem, quietly show the built-in reply.
      const started = Date.now();
      fetch("/auth/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: t, history }), signal: AbortSignal.timeout(14000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { ok?: boolean; text?: string } | null) => (d?.ok && d.text ? { from: "bot" as const, text: d.text, ai: true, chips: startersFor(pathname).slice(0, 2) } : msg))
        .catch(() => msg)
        .then((m) => { timer.current = setTimeout(() => show(m), Math.max(0, 500 - (Date.now() - started))); });
      return;
    }
    timer.current = setTimeout(() => show(msg), Math.min(1200, 380 + msg.text.length * 4));
  }

  function clear() {
    chat.current++;
    clearTimeout(timer.current); setTyping(false);
    setMsgs([hello()]);
  }

  // Suggestions while typing.
  const sugg = q.trim().length >= 3 && !TALK.some((x) => x.re.test(norm(q)))
    ? score(q).filter((x) => x.s >= 2).slice(0, 3).map((x) => x.e) : [];

  return (
    <>
      {open && (
        <section role="dialog" aria-label="Help" className="rca-help-in fixed right-4 bottom-20 z-40 flex max-h-[min(580px,calc(100vh-7rem))] w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
          <header className="flex items-center gap-3 bg-ink px-4 py-3 text-white">
            <span className="relative grid size-9 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-cyan-400" aria-hidden>
              <Bot className="size-4" />
              <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-ink bg-emerald-400" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">R-Cloud-AI help</p>
              <p className="text-xs text-slate-300">{typing ? "Typing…" : "Online · instant answers"}</p>
            </div>
            <button type="button" onClick={clear} aria-label="Start a new chat" title="New chat" className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"><RotateCcw className="size-4" /></button>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close help" className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white"><X className="size-4" /></button>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={cn("rca-help-msg flex items-end gap-2", m.from === "you" ? "justify-end" : "justify-start")}>
                {m.from === "bot" && <span className="mb-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-cyan-400 text-white" aria-hidden><Bot className="size-3" /></span>}
                <div className={cn("max-w-[85%] space-y-2 rounded-2xl px-3 py-2 text-sm", m.from === "you" ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>
                  <p className="whitespace-pre-line">{m.text}</p>
                  {m.ai && <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Sparkles className="size-3" aria-hidden /> AI answer · may not be perfect</p>}
                  {m.link && <Link href={m.link[0]} onClick={() => setOpen(false)} className="inline-block font-medium text-primary underline-offset-2 hover:underline">{m.link[1]} →</Link>}
                  {i === msgs.length - 1 && !typing && !!m.chips?.length && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {m.chips.map((id) => { const c = byId(id); return (
                        <button key={id} type="button" onClick={() => ask(c.q, c)}
                          className="rounded-full border bg-card px-2.5 py-1 text-left text-xs transition-colors hover:border-primary hover:text-primary">{c.q}</button>
                      ); })}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {typing && (
              <div className="flex items-end gap-2" aria-label="Help is typing">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 to-cyan-400 text-white" aria-hidden><Bot className="size-3" /></span>
                <div className="flex gap-1 rounded-2xl rounded-bl-sm bg-muted px-3 py-3">
                  {[0, 1, 2].map((d) => <span key={d} className="rca-help-dot size-1.5 rounded-full bg-muted-foreground/70" style={{ animationDelay: `${d * 160}ms` }} />)}
                </div>
              </div>
            )}
            <div ref={end} />
          </div>
          {sugg.length > 0 && (
            <div className="space-y-1 border-t bg-muted/40 px-3 py-2">
              <p className="text-[11px] font-medium text-muted-foreground">Did you mean</p>
              {sugg.map((c) => (
                <button key={c.id} type="button" onClick={() => ask(c.q, c)} className="block w-full truncate rounded-md px-2 py-1 text-left text-xs hover:bg-card hover:text-primary">{c.q}</button>
              ))}
            </div>
          )}
          <form className="flex items-center gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
            <label htmlFor="help-q" className="sr-only">Ask a question</label>
            <input ref={input} id="help-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Say hi, or ask a question…" autoComplete="off" maxLength={300}
              className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <button type="submit" disabled={!q.trim() || typing} aria-label="Send"
              className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-4" /></button>
          </form>
        </section>
      )}
      {nudge && !open && (
        <button type="button" onClick={() => setOpen(true)}
          className="rca-help-in fixed right-20 bottom-6 z-40 max-w-[220px] rounded-2xl rounded-br-sm border bg-card px-3 py-2 text-left text-sm shadow-lg hover:border-primary">
          Hi {first}! 👋 Need a hand? Ask me anything.
        </button>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Close help" : "Open help"}
        className="fixed right-4 bottom-4 z-40 grid size-14 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-600/30 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400">
        {!open && nudge && <span className="absolute inset-0 animate-ping rounded-full bg-sky-400/40" aria-hidden />}
        {open ? <X className="size-6" /> : <MessageCircleQuestion className="size-6" />}
      </button>
    </>
  );
}
