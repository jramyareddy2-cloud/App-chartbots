/* Live-mode cloud sign-in. A person signs in to Google Cloud or Microsoft Azure in a popup; the access
   token is kept in an encrypted, httpOnly cookie (AES-GCM, key derived from AUTH_SECRET) and the
   middleware forwards it to the API as a header. Nothing is stored on the server. Web Crypto only,
   so this runs in middleware (Edge) and route handlers (Node). */

export type Cloud = "gcp" | "azure";
export const CLOUD_COOKIE: Record<Cloud, string> = { gcp: "rca_gcp", azure: "rca_az" };
export const STATE_COOKIE = "rca_oauth";

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function aesKey() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) return null;
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`${s}|cloud-token`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(data: unknown) {
  const k = await aesKey();
  if (!k) throw new Error("AUTH_SECRET is not set");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(data)));
  return `${b64url(iv)}.${b64url(ct)}`;
}

export async function unseal<T>(v: string | undefined): Promise<T | null> {
  const k = await aesKey();
  if (!k || !v) return null;
  const [iv, ct] = v.split(".");
  if (!iv || !ct) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv) }, k, unb64url(ct));
    return JSON.parse(new TextDecoder().decode(pt)) as T;
  } catch {
    return null;
  }
}

/** What the cloud cookie holds. `who` is the email shown in the UI; `exp` is ms since epoch. */
export interface CloudSession { t: string; exp: number; who: string; /** Run as the shared Google connection, not the person's own sign-in. */ shared?: boolean; }

export async function readCloud(v: string | undefined): Promise<CloudSession | null> {
  const s = await unseal<CloudSession>(v);
  return s && typeof s.t === "string" && typeof s.exp === "number" && s.exp > Date.now() + 30_000 ? s : null;
}

export interface Provider {
  label: string;
  clientId?: string;
  clientSecret?: string;
  authorize: string;
  token: string;
  scope: string;
  extra: Record<string, string>;
}

export function provider(cloud: Cloud): Provider {
  if (cloud === "gcp") {
    return {
      label: "Google Cloud",
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      authorize: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      scope: "openid email https://www.googleapis.com/auth/cloud-platform",
      extra: { prompt: "select_account consent", access_type: "online" },
    };
  }
  // A personal Microsoft account needs its own directory (tenant) ID; "organizations" suits work accounts.
  const tenant = process.env.AZURE_OAUTH_TENANT || "organizations";
  return {
    label: "Microsoft Azure",
    clientId: process.env.AZURE_OAUTH_CLIENT_ID,
    clientSecret: process.env.AZURE_OAUTH_CLIENT_SECRET,
    authorize: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    scope: "openid profile email https://management.azure.com/user_impersonation",
    extra: { prompt: "select_account" },
  };
}

export function configured(cloud: Cloud) {
  const p = provider(cloud);
  return Boolean(p.clientId && p.clientSecret && process.env.AUTH_SECRET);
}

export function isCloud(v: string): v is Cloud {
  return v === "gcp" || v === "azure";
}

/** Email or user name from an ID token. Only for display: the token came straight from the provider over TLS. */
export function idTokenName(idToken: string | undefined) {
  try {
    const p = JSON.parse(new TextDecoder().decode(unb64url((idToken || "").split(".")[1] || ""))) as Record<string, unknown>;
    return String(p.email || p.preferred_username || p.upn || p.name || "");
  } catch {
    return "";
  }
}

export async function pkce() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
  return { verifier, challenge };
}
