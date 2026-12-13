import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, configured, isCloud, seal, type Cloud } from "@/lib/cloud-auth";
import { isAdmin } from "@/lib/users";
import { SHARED_LABEL, SharedError, dropShared, getShared, mayUseShared, sharedAccessToken } from "@/lib/shared-cloud";

/* GET ?cloud=gcp|azure (default gcp): is a shared connection set up for that cloud, and may this person use it.
   POST {cloud, action: "use"}: run Live as the shared account (sets this person's cloud cookie).
   POST {cloud, action: "disconnect"}: administrators only; removes that cloud's shared connection. */
function pick(v: string | null | undefined): Cloud { return v && isCloud(v) ? v : "gcp"; }

export async function GET(req: NextRequest) {
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const cloud = pick(req.nextUrl.searchParams.get("cloud"));
  const s = await getShared(cloud);
  return NextResponse.json({
    cloud, configured: configured(cloud), connected: !!s, who: s?.who ?? null, by: s?.by ?? null, at: s?.at ?? null,
    admin: isAdmin(me.email), can_use: !!s && (await mayUseShared(me.email, cloud)),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; cloud?: string };
  const cloud = pick(b.cloud);
  const L = SHARED_LABEL[cloud];

  if (b.action === "disconnect") {
    if (!isAdmin(me.email)) return NextResponse.json({ detail: "Administrators only." }, { status: 403 });
    await dropShared(cloud);
    return NextResponse.json({ ok: true });
  }
  if (b.action !== "use") return NextResponse.json({ detail: "Unknown action." }, { status: 400 });

  const s = await getShared(cloud);
  if (!s) return NextResponse.json({ detail: `No shared ${L.cloud} connection is set up. Ask an administrator to connect one on the Entitlements page.` }, { status: 404 });
  if (!(await mayUseShared(me.email, cloud))) {
    return NextResponse.json({ detail: `You don't have ${cloud === "azure" ? "an Azure" : "a Google Cloud"} entitlement yet. Ask an administrator to add one on the Entitlements page.` }, { status: 403 });
  }
  try {
    const { t, exp } = await sharedAccessToken(cloud, s);
    const res = NextResponse.json({ ok: true, who: s.who });
    res.cookies.set(CLOUD_COOKIE[cloud], await seal({ t, exp, who: s.who, shared: true }), {
      httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: Math.floor((exp - Date.now()) / 1000),
    });
    return res;
  } catch (e) {
    return NextResponse.json({ detail: e instanceof SharedError ? e.message : "Could not use the shared connection." }, { status: 409 });
  }
}
