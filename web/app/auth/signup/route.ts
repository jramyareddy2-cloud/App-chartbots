import { NextResponse, type NextRequest } from "next/server";
import { accountsReady, createAccount } from "@/lib/accounts";
import { hashPassword, isEnvUser } from "@/lib/users";

export const runtime = "nodejs";

/* Create an account. The account starts as "pending" and can't sign in until an administrator
   approves it on the Users page. Best-effort throttle: 5 sign-ups per address per hour. */
const tries = new Map<string, { n: number; until: number }>();
const EMAIL = /^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]{2,}$/;

export async function POST(req: NextRequest) {
  if (!accountsReady()) {
    return NextResponse.json({ error: "Creating accounts isn't set up on this site yet. Ask the site owner to connect its account store." }, { status: 503 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const t = tries.get(ip);
  if (t && t.until > Date.now() && t.n >= 5) return NextResponse.json({ error: "Too many sign-ups from this network. Try again later." }, { status: 429 });
  tries.set(ip, t && t.until > Date.now() ? { n: t.n + 1, until: t.until } : { n: 1, until: Date.now() + 3600_000 });

  const b = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; password?: unknown; cloud_email?: unknown };
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase().slice(0, 200) : "";
  const password = typeof b.password === "string" ? b.password : "";
  if (name.length < 2) return NextResponse.json({ error: "Enter your name." }, { status: 422 });
  if (!EMAIL.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 422 });
  if (password.length < 10 || password.length > 200) return NextResponse.json({ error: "Use a password of at least 10 characters." }, { status: 422 });
  const cloudEmail = typeof b.cloud_email === "string" ? b.cloud_email.trim().toLowerCase().slice(0, 200) : "";
  if (cloudEmail && !EMAIL.test(cloudEmail)) return NextResponse.json({ error: "Enter a valid entitlement email, or leave it empty." }, { status: 422 });

  // Same answer whether or not the email is already registered, so the form can't be used to find accounts.
  const done = NextResponse.json({ ok: true, message: "Request received. You'll be able to sign in once an administrator approves your account." });
  if (isEnvUser(email)) return done;
  await createAccount({ email, name, pw: await hashPassword(password), status: "pending", created: Date.now(), ...(cloudEmail ? { cloud_email: cloudEmail } : {}) });
  return done;
}
