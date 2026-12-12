import { NextResponse, type NextRequest } from "next/server";
import { checkLogin } from "@/lib/users";
import { SESSION_COOKIE, SESSION_HOURS, authConfigured, safeNext, signSession } from "@/lib/session";

export const runtime = "nodejs";

/* Best-effort throttle: 5 failed tries per address per 10 minutes. In-memory, so on
   serverless hosting it resets per instance; it slows guessing rather than stopping it. */
const fails = new Map<string, { n: number; until: number }>();
const WINDOW = 10 * 60_000, LIMIT = 5;

export async function POST(req: NextRequest) {
  if (!authConfigured())
    return NextResponse.json({ error: "Sign-in is not set up on this server yet." }, { status: 503 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const f = fails.get(ip);
  if (f && f.until > Date.now() && f.n >= LIMIT)
    return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });

  let body: { email?: unknown; password?: unknown; next?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.slice(0, 200) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  const r = email && password ? await checkLogin(email, password) : null;

  if (r && r.status !== "ok") {
    // Right password, but the account can't sign in yet. Only shown to someone who knows the password.
    fails.delete(ip);
    const msg = r.status === "pending"
      ? "Your account is waiting for approval. You'll be able to sign in once an administrator approves it."
      : "This account has been disabled. Contact the site administrator.";
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  const who = r?.email ?? null;
  if (!who) {
    const cur = f && f.until > Date.now() ? f : { n: 0, until: Date.now() + WINDOW };
    fails.set(ip, { n: cur.n + 1, until: cur.until });
    return NextResponse.json({ error: "That email and password don't match." }, { status: 401 });
  }
  fails.delete(ip);
  const res = NextResponse.json({ ok: true, next: safeNext(typeof body.next === "string" ? body.next : "/welcome") });
  res.cookies.set(SESSION_COOKIE, await signSession(who), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600,
    secure: process.env.NODE_ENV === "production" && !req.nextUrl.hostname.match(/^(localhost|127\.0\.0\.1)$/),
  });
  // Start the inactivity clock fresh, so an old timestamp can't sign the new session straight out.
  res.cookies.set("rca_seen", String(Date.now()), { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600 });
  return res;
}
