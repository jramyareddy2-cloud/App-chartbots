import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { STATE_COOKIE, b64url, configured, isCloud, pkce, provider, seal } from "@/lib/cloud-auth";
import { callbackPage, origin } from "../shared";
import { isAdmin } from "@/lib/users";
import { SHARED_LABEL, sharedScope } from "@/lib/shared-cloud";

/* Opens in the sign-in popup: sends the person to Google or Microsoft to sign in. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ cloud: string }> }) {
  const { cloud } = await ctx.params;
  if (!isCloud(cloud)) return new NextResponse("Unknown cloud", { status: 404 });
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return callbackPage(cloud, false, "Sign in to R-Cloud-AI first.");
  // ?shared=1: an administrator connects the shared account for this cloud; it needs offline access (a refresh token).
  const shared = req.nextUrl.searchParams.get("shared") === "1";
  if (shared && !isAdmin(me.email)) return callbackPage(cloud, false, `Only an administrator can connect the shared ${SHARED_LABEL[cloud].cloud} account.`, 403);
  if (!configured(cloud)) {
    const what = cloud === "gcp" ? "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET" : "AZURE_OAUTH_CLIENT_ID and AZURE_OAUTH_CLIENT_SECRET";
    return callbackPage(cloud, false, `${provider(cloud).label} sign-in isn't set up on this site yet (${what} are missing).`);
  }
  const p = provider(cloud);
  const state = b64url(crypto.getRandomValues(new Uint8Array(18)));
  const { verifier, challenge } = await pkce();
  const url = new URL(p.authorize);
  url.search = new URLSearchParams({
    client_id: p.clientId!,
    redirect_uri: `${origin(req)}/auth/cloud/${cloud}/callback`,
    response_type: "code",
    scope: shared ? sharedScope(cloud) : p.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...p.extra,
    ...(shared && cloud === "gcp" ? { access_type: "offline", prompt: "select_account consent" } : {}),
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, await seal({ cloud, state, verifier, shared, exp: Date.now() + 10 * 60_000 }), {
    httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/auth/cloud", maxAge: 600,
  });
  return res;
}
