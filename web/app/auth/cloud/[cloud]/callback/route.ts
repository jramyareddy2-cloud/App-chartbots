import { type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, STATE_COOKIE, configured, idTokenName, isCloud, provider, seal, unseal } from "@/lib/cloud-auth";
import { callbackPage, origin } from "../shared";
import { isAdmin } from "@/lib/users";
import { SHARED_LABEL, saveShared, sharedScope } from "@/lib/shared-cloud";

interface State { cloud: string; state: string; verifier: string; exp: number; shared?: boolean; }

/* Google or Microsoft sends the person back here with a one-time code; swap it for an access token. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ cloud: string }> }) {
  const { cloud } = await ctx.params;
  if (!isCloud(cloud)) return callbackPage("gcp", false, "Unknown cloud.", 404);
  const label = provider(cloud).label;
  const me = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return callbackPage(cloud, false, "Sign in to R-Cloud-AI first.", 401);
  if (!configured(cloud)) return callbackPage(cloud, false, `${label} sign-in isn't set up on this site.`);

  const q = req.nextUrl.searchParams;
  if (q.get("error")) {
    const why = q.get("error") === "access_denied" ? "You cancelled the sign-in." : `${label} said: ${q.get("error_description") || q.get("error")}`;
    return clear(callbackPage(cloud, false, why));
  }
  const st = await unseal<State>(req.cookies.get(STATE_COOKIE)?.value);
  if (!st || st.cloud !== cloud || st.exp < Date.now() || st.state !== q.get("state") || !q.get("code")) {
    return clear(callbackPage(cloud, false, "The sign-in expired or didn't match. Close this window and choose Live again.", 400));
  }

  const p = provider(cloud);
  const r = await fetch(p.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: q.get("code")!,
      redirect_uri: `${origin(req)}/auth/cloud/${cloud}/callback`,
      client_id: p.clientId!,
      client_secret: p.clientSecret!,
      code_verifier: st.verifier,
      ...(cloud === "azure" ? { scope: st.shared ? sharedScope(cloud) : p.scope } : {}),
    }),
    cache: "no-store",
  });
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error_description?: string; error?: string };
  if (!r.ok || !d.access_token) {
    return clear(callbackPage(cloud, false, `${label} refused the sign-in: ${d.error_description || d.error || `HTTP ${r.status}`}`, 502));
  }
  const who = idTokenName(d.id_token) || "your account";
  const exp = Date.now() + Math.max(300, Math.min(Number(d.expires_in) || 3600, 3600)) * 1000;
  if (st.shared) {
    if (!isAdmin(me.email)) return clear(callbackPage(cloud, false, `Only an administrator can connect the shared ${SHARED_LABEL[cloud].cloud} account.`, 403));
    if (!d.refresh_token) {
      return clear(callbackPage(cloud, false, cloud === "gcp"
        ? "Google didn't grant long-lived access. Remove R-Cloud-AI under your Google Account → Security → Third-party connections, then connect again."
        : "Microsoft didn't grant long-lived access. Check that the app registration allows offline_access, then connect again.", 400));
    }
    await saveShared(cloud, { rt: d.refresh_token, who, by: me.email, at: Date.now() });
  }
  const res = clear(callbackPage(cloud, true, st.shared
    ? `Shared ${SHARED_LABEL[cloud].cloud} connection saved: ${who}. Entitled people can now run Live as this account. You can close this window.`
    : `Connected to ${label} as ${who}. You can close this window.`));
  res.cookies.set(CLOUD_COOKIE[cloud], await seal({ t: d.access_token, exp, who, ...(st.shared ? { shared: true } : {}) }), {
    httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: Math.floor((exp - Date.now()) / 1000),
  });
  return res;
}

function clear<T extends { cookies: { set: (n: string, v: string, o: object) => unknown } }>(res: T) {
  res.cookies.set(STATE_COOKIE, "", { path: "/auth/cloud", maxAge: 0 });
  return res;
}
