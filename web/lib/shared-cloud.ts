import { kvDel, kvGet, kvSet } from "@/lib/accounts";
import { provider, seal, unseal, type Cloud } from "@/lib/cloud-auth";
import { isAdmin } from "@/lib/users";

/* Shared cloud connections, one per cloud. An administrator signs in once (a Google account for
   Google Cloud, a Microsoft account for Azure) and allows offline access; the long-lived permission
   (refresh token) is kept encrypted in the site's store. People entitled to that cloud can then run
   Live as that account, so their projects land in the administrator's console. The API still checks
   each person's entitlements, and Activity records both the R-Cloud-AI user and the cloud account. */

const KEY: Record<Cloud, string> = { gcp: "rca:shared:gcp", azure: "rca:shared:azure" };
export interface SharedConn { rt: string; who: string; by: string; at: number; }
/** @deprecated kept for older imports */
export type SharedGcp = SharedConn;

export const SHARED_LABEL: Record<Cloud, { cloud: string; account: string }> = {
  gcp: { cloud: "Google Cloud", account: "Google" },
  azure: { cloud: "Azure", account: "Microsoft" },
};

/** Azure only issues a refresh token when offline_access is asked for. */
export function sharedScope(cloud: Cloud) {
  const s = provider(cloud).scope;
  return cloud === "azure" ? `${s} offline_access` : s;
}

export async function getShared(cloud: Cloud = "gcp"): Promise<SharedConn | null> {
  const v = await kvGet(KEY[cloud]).catch(() => null);
  const s = await unseal<SharedConn>(v ?? undefined);
  return s && typeof s.rt === "string" ? s : null;
}
export async function saveShared(cloud: Cloud, s: SharedConn) { await kvSet(KEY[cloud], await seal(s)); }
export async function dropShared(cloud: Cloud = "gcp") {
  const s = await getShared(cloud);
  await kvDel(KEY[cloud]);
  // Best effort: also withdraw the permission at Google. Microsoft has no public revoke call for one token;
  // the administrator can remove the app under their Microsoft account's "Apps and services".
  if (s && cloud === "gcp") await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(s.rt)}`, { method: "POST" }).catch(() => null);
}

export class SharedError extends Error {}

/** A fresh one-hour access token from the stored permission. Microsoft rotates refresh tokens, so the new one is saved. */
export async function sharedAccessToken(cloud: Cloud, s: SharedConn): Promise<{ t: string; exp: number }> {
  const p = provider(cloud);
  const r = await fetch(p.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: s.rt, client_id: p.clientId!, client_secret: p.clientSecret!,
      ...(cloud === "azure" ? { scope: sharedScope(cloud) } : {}),
    }),
    cache: "no-store",
  });
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  const L = SHARED_LABEL[cloud];
  if (!r.ok || !d.access_token) {
    throw new SharedError(d.error === "invalid_grant"
      ? `The shared ${L.cloud} connection has expired or was withdrawn. Ask an administrator to reconnect it on the Entitlements page.`
      : `${L.account} refused the shared connection (${d.error || `HTTP ${r.status}`}).`);
  }
  if (d.refresh_token && d.refresh_token !== s.rt) await saveShared(cloud, { ...s, rt: d.refresh_token }).catch(() => null);
  return { t: d.access_token, exp: Date.now() + Math.max(300, Math.min(Number(d.expires_in) || 3600, 3600)) * 1000 };
}

/** Administrators, and anyone entitled to that cloud (Google Cloud: an organization or No organization; Azure: Azure). */
export async function mayUseShared(email: string, cloud: Cloud = "gcp"): Promise<boolean> {
  if (isAdmin(email)) return true;
  const base = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
  const headers: Record<string, string> = { "x-rca-user": email.toLowerCase() };
  if (process.env.API_SHARED_KEY) headers["x-rca-key"] = process.env.API_SHARED_KEY;
  const r = await fetch(`${base}/api/entitlements/me`, { headers, cache: "no-store" }).catch(() => null);
  if (!r?.ok) return false;
  const e = (await r.json().catch(() => ({}))) as { orgs?: unknown[]; no_org?: boolean; azure?: boolean };
  return cloud === "azure" ? !!e.azure : (e.orgs?.length ?? 0) > 0 || !!e.no_org;
}
