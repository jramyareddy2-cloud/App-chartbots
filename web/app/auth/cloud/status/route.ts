import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, configured, readCloud, type Cloud } from "@/lib/cloud-auth";

/* GET: which clouds the person is signed in to (email and expiry only, never the token).
   POST {cloud}: sign out of that cloud. */
export async function GET(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(SESSION_COOKIE)?.value))) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const out: Record<string, unknown> = {};
  for (const c of ["gcp", "azure"] as Cloud[]) {
    const s = await readCloud(req.cookies.get(CLOUD_COOKIE[c])?.value);
    out[c] = { configured: configured(c), connected: !!s, who: s?.who ?? null, exp: s?.exp ?? null, shared: !!s?.shared };
  }
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (!(await verifySession(req.cookies.get(SESSION_COOKIE)?.value))) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  const { cloud } = (await req.json().catch(() => ({}))) as { cloud?: string };
  const res = NextResponse.json({ ok: true });
  for (const c of ["gcp", "azure"] as Cloud[]) if (!cloud || cloud === c) res.cookies.set(CLOUD_COOKIE[c], "", { path: "/", maxAge: 0 });
  return res;
}
