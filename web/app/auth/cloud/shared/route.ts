import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, configured, seal } from "@/lib/cloud-auth";
import { isAdmin } from "@/lib/users";
import { SharedError, dropShared, getShared, mayUseShared, sharedAccessToken } from "@/lib/shared-cloud";

/* GET: is a shared Google Cloud connection set up, and may this person use it.
   POST {action: "use"}: run Live as the shared Google account (sets this person's Google cookie).
   POST {action: "disconnect"}: administrators only; removes the shared connection. */
export async function GET(req: NextRequest) {
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const s = await getShared();
  return NextResponse.json({
    configured: configured("gcp"), connected: !!s, who: s?.who ?? null, by: s?.by ?? null, at: s?.at ?? null,
    admin: isAdmin(me.email), can_use: !!s && (await mayUseShared(me.email)),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };

  if (action === "disconnect") {
    if (!isAdmin(me.email)) return NextResponse.json({ detail: "Administrators only." }, { status: 403 });
    await dropShared();
    return NextResponse.json({ ok: true });
  }
  if (action !== "use") return NextResponse.json({ detail: "Unknown action." }, { status: 400 });

  const s = await getShared();
  if (!s) return NextResponse.json({ detail: "No shared Google Cloud connection is set up. Ask an administrator to connect one on the Entitlements page." }, { status: 404 });
  if (!(await mayUseShared(me.email))) {
    return NextResponse.json({ detail: "You don't have a Google Cloud entitlement yet. Ask an administrator to add one on the Entitlements page." }, { status: 403 });
  }
  try {
    const { t, exp } = await sharedAccessToken(s);
    const res = NextResponse.json({ ok: true, who: s.who });
    res.cookies.set(CLOUD_COOKIE.gcp, await seal({ t, exp, who: s.who, shared: true }), {
      httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: Math.floor((exp - Date.now()) / 1000),
    });
    return res;
  } catch (e) {
    return NextResponse.json({ detail: e instanceof SharedError ? e.message : "Could not use the shared connection." }, { status: 409 });
  }
}
