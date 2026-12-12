import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { accountsReady, getAccount, saveAccount } from "@/lib/accounts";
import { checkLogin, hashPassword, isEnvUser } from "@/lib/users";
import { profileFor } from "@/lib/profile";

export const runtime = "nodejs";

/* The signed-in person's own profile. GET: details. POST {action: "name", name} or {action: "password", current, next}. */

const tries = new Map<string, { n: number; until: number }>();

export async function GET(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const me = await profileFor(s.email);
  const a = await getAccount(s.email).catch(() => null);
  return NextResponse.json({
    ...me, builtin: isEnvUser(s.email), created: a && !a.builtin ? a.created : null,
    approved_by: a?.approved_by ?? null, approved_at: a?.approved_at ?? null, pw_changed_at: a?.pw_changed_at ?? null,
    cloud_email: a?.cloud_email ?? null,
    tour_done: !!a?.tour_done_at,
    can_save: accountsReady(),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!s) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  if (!accountsReady()) return NextResponse.json({ detail: "Profiles can't be saved on this site yet (no account store)." }, { status: 503 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; name?: string; current?: string; next?: string; cloud_email?: string };
  const email = s.email.toLowerCase();
  const builtin = isEnvUser(email);
  const cur = await getAccount(email).catch(() => null);
  const base = cur ?? { email, name: "", pw: "", status: "approved" as const, created: Date.now(), builtin: true };

  if (b.action === "name") {
    const name = String(b.name ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 60) return NextResponse.json({ detail: "Use 2-60 characters for your name." }, { status: 422 });
    await saveAccount({ ...base, name, builtin: builtin || base.builtin });
    return NextResponse.json({ ok: true, profile: await profileFor(email) });
  }

  if (b.action === "tour_done") {
    if (!cur?.tour_done_at) await saveAccount({ ...base, tour_done_at: Date.now(), builtin: builtin || base.builtin });
    return NextResponse.json({ ok: true });
  }

  if (b.action === "cloud_email") {
    const ce = String(b.cloud_email ?? "").trim().toLowerCase().slice(0, 200);
    if (ce && !/^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]{2,}$/.test(ce)) return NextResponse.json({ detail: "Enter a valid email address, or leave it empty to remove it." }, { status: 422 });
    await saveAccount({ ...base, cloud_email: ce || undefined, builtin: builtin || base.builtin });
    return NextResponse.json({ ok: true, cloud_email: ce || null });
  }

  if (b.action === "password") {
    const t = tries.get(email);
    if (t && t.until > Date.now() && t.n >= 5) return NextResponse.json({ detail: "Too many attempts. Try again in a few minutes." }, { status: 429 });
    const next = String(b.next ?? "");
    if (next.length < 10 || next.length > 200) return NextResponse.json({ detail: "Use a new password of at least 10 characters." }, { status: 422 });
    const ok = await checkLogin(email, String(b.current ?? "").slice(0, 200));
    if (!ok || ok.status !== "ok") {
      const c = t && t.until > Date.now() ? t : { n: 0, until: Date.now() + 10 * 60_000 };
      tries.set(email, { n: c.n + 1, until: c.until });
      return NextResponse.json({ detail: "Your current password isn't right." }, { status: 403 });
    }
    if (next === String(b.current)) return NextResponse.json({ detail: "Choose a password you haven't just used." }, { status: 422 });
    tries.delete(email);
    await saveAccount({ ...base, pw: await hashPassword(next), pw_changed_at: Date.now(), builtin: builtin || base.builtin,
      name: base.name || (builtin ? "" : base.name) });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ detail: "Unknown action." }, { status: 400 });
}
