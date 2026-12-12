import { NextResponse, type NextRequest } from "next/server";
import { accountsReady, getAccount, saveAccount } from "@/lib/accounts";

export const runtime = "nodejs";

/* "Forgot password?" without an email service: the request is flagged on the account, and an
   administrator sets a new password on the Users page. The answer is the same whether or not
   the email has an account, so the form can't be used to find accounts. 5 requests per address per hour. */
const tries = new Map<string, { n: number; until: number }>();
const EMAIL = /^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]{2,}$/;

export async function POST(req: NextRequest) {
  if (!accountsReady()) {
    return NextResponse.json({ error: "Password resets aren't set up on this site yet. Contact the site owner." }, { status: 503 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const t = tries.get(ip);
  if (t && t.until > Date.now() && t.n >= 5) return NextResponse.json({ error: "Too many requests from this network. Try again later." }, { status: 429 });
  tries.set(ip, t && t.until > Date.now() ? { n: t.n + 1, until: t.until } : { n: 1, until: Date.now() + 3600_000 });

  const b = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase().slice(0, 200) : "";
  if (!EMAIL.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 422 });

  const a = await getAccount(email);
  if (a && !a.builtin && a.status !== "disabled") await saveAccount({ ...a, reset_requested_at: Date.now() });
  return NextResponse.json({ ok: true, message: "If that email has an account, an administrator has been asked to reset its password. They'll send you a new one." });
}
