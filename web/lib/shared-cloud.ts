import { kvDel, kvGet, kvSet } from "@/lib/accounts";
import { provider, seal, unseal } from "@/lib/cloud-auth";
import { isAdmin } from "@/lib/users";

/* The shared Google Cloud connection. An administrator signs in to Google once (for example
   jramyareddy2@gmail.com) and allows offline access; the long-lived permission (refresh token) is kept
   encrypted in the site's store. People with a Google Cloud entitlement can then run Live as that
   Google account, so their projects land in the administrator's console. The API still checks each
   person's entitlements, and Activity records both the R-Cloud-AI user and the Google account. */

const KEY = "rca:shared:gcp";
export interface SharedGcp { rt: string; who: string; by: string; at: number; }

export async function getShared(): Promise<SharedGcp | null> {
  const v = await kvGet(KEY).catch(() => null);
  const s = await unseal<SharedGcp>(v ?? undefined);
  return s && typeof s.rt === "string" ? s : null;
}
export async function saveShared(s: SharedGcp) { await kvSet(KEY, await seal(s)); }
export async function dropShared() {
  const s = await getShared();
  await kvDel(KEY);
  // Best effort: also withdraw the permission at Google.
  if (s) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(s.rt)}`, { method: "POST" }).catch(() => null);
}

export class SharedError extends Error {}

/** A fresh one-hour access token from the stored permission. */
export async function sharedAccessToken(s: SharedGcp): Promise<{ t: string; exp: number }> {
  const p = provider("gcp");
  const r = await fetch(p.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.rt, client_id: p.clientId!, client_secret: p.clientSecret! }),
    cache: "no-store",
  });
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !d.access_token) {
    throw new SharedError(d.error === "invalid_grant"
      ? "The shared Google Cloud connection has expired or was withdrawn. Ask an administrator to reconnect it on the Entitlements page."
      : `Google refused the shared connection (${d.error || `HTTP ${r.status}`}).`);
  }
  return { t: d.access_token, exp: Date.now() + Math.max(300, Math.min(Number(d.expires_in) || 3600, 3600)) * 1000 };
}

/** Administrators, and anyone with a Google Cloud entitlement (an organization or No organization). */
export async function mayUseShared(email: string): Promise<boolean> {
  if (isAdmin(email)) return true;
  const base = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
  const headers: Record<string, string> = { "x-rca-user": email.toLowerCase() };
  if (process.env.API_SHARED_KEY) headers["x-rca-key"] = process.env.API_SHARED_KEY;
  const r = await fetch(`${base}/api/entitlements/me`, { headers, cache: "no-store" }).catch(() => null);
  if (!r?.ok) return false;
  const e = (await r.json().catch(() => ({}))) as { orgs?: unknown[]; no_org?: boolean };
  return (e.orgs?.length ?? 0) > 0 || !!e.no_org;
}
