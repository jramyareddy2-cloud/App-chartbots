import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { accountsBackend, accountsReady, deleteAccount, getAccount, listAccounts, saveAccount } from "@/lib/accounts";
import { hashPassword, isAdmin } from "@/lib/users";

export const runtime = "nodejs";

async function admin(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  return s && isAdmin(s.email) ? s.email : null;
}

/* GET: every self-service account (never the password hashes). Administrators only. */
export async function GET(req: NextRequest) {
  if (!(await admin(req))) return NextResponse.json({ detail: "Administrators only." }, { status: 403 });
  const list = (accountsReady() ? await listAccounts() : []).filter((a) => !a.builtin);
  return NextResponse.json({
    ready: accountsReady(), backend: accountsBackend(),
    accounts: list.map((a) => ({ email: a.email, name: a.name, status: a.status, created: a.created, approved_by: a.approved_by, approved_at: a.approved_at, reset_requested_at: a.reset_requested_at, cloud_email: a.cloud_email })),
  }, { headers: { "cache-control": "no-store" } });
}

/* POST {email, action: approve | disable | delete | reset | cloud_email, password?, cloud_email?}. Administrators only. */
export async function POST(req: NextRequest) {
  const me = await admin(req);
  if (!me) return NextResponse.json({ detail: "Administrators only." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { email?: string; action?: string; password?: string; cloud_email?: string };
  const a = b.email ? await getAccount(b.email) : null;
  if (!a) return NextResponse.json({ detail: "No such account." }, { status: 404 });
  switch (b.action) {
    case "approve":
      await saveAccount({ ...a, status: "approved", approved_by: me, approved_at: Date.now() });
      break;
    case "disable":
      await saveAccount({ ...a, status: "disabled" });
      break;
    case "delete":
      await deleteAccount(a.email);
      break;
    case "reset":
      if (typeof b.password !== "string" || b.password.length < 10) return NextResponse.json({ detail: "Use a password of at least 10 characters." }, { status: 422 });
      await saveAccount({ ...a, pw: await hashPassword(b.password), reset_requested_at: undefined, pw_changed_at: Date.now() });
      break;
    case "cloud_email": {
      const ce = (b.cloud_email ?? "").trim().toLowerCase();
      if (ce && (ce.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ce))) return NextResponse.json({ detail: "Enter a valid entitlement email, or leave it empty." }, { status: 422 });
      await saveAccount({ ...a, cloud_email: ce || undefined });
      break;
    }
    default:
      return NextResponse.json({ detail: "Unknown action." }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
