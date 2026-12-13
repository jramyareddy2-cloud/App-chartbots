import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, readCloud } from "@/lib/cloud-auth";

/* Every page, the introduction included, and every /api call needs a valid session. Fails closed: with no
   AUTH_SECRET set, nobody gets in and the login page says sign-in isn't set up. */
const SEEN_COOKIE = "rca_seen";
const IDLE_MS = 3 * 60_000;

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  // Privacy and Terms are linked from the login page footer, so anyone can read them.
  if (pathname === "/privacy" || pathname === "/terms") return NextResponse.next();
  if (pathname === "/login") {
    return session ? NextResponse.redirect(new URL("/welcome", req.url)) : NextResponse.next();
  }
  // Signed out after 3 minutes without any request, e.g. the tab was closed and reopened later.
  // (While a tab is open, the page's own idle timer signs out after 3 minutes without input.)
  const seen = Number(req.cookies.get(SEEN_COOKIE)?.value) || 0;
  if (session && seen && Date.now() - seen > IDLE_MS) {
    const out = pathname.startsWith("/api/")
      ? NextResponse.json({ detail: "Signed out after inactivity." }, { status: 401 })
      : NextResponse.redirect(new URL("/login?reason=idle", req.url));
    out.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    out.cookies.set(SEEN_COOKIE, "", { path: "/", maxAge: 0 });
    return out;
  }
  if (!session) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
    if (pathname === "/" || pathname === "/welcome") return NextResponse.redirect(new URL("/login", req.url));
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  // Forwarded to the FastAPI service through the /api rewrite. The API rejects calls
  // without this key when API_SHARED_KEY is set there, so it can't be called directly.
  const headers = new Headers(req.headers);
  headers.delete("x-rca-key");
  headers.delete("x-rca-user");
  headers.delete("x-rca-owner");
  headers.delete("x-rca-admin");
  headers.delete("x-cloud-gcp");
  headers.delete("x-cloud-azure");
  headers.delete("x-cloud-gcp-who");
  headers.delete("x-cloud-azure-who");
  if (pathname.startsWith("/api/") && process.env.API_SHARED_KEY) headers.set("x-rca-key", process.env.API_SHARED_KEY);
  if (pathname.startsWith("/api/")) {
    // The person's own cloud sign-in (Live mode), decrypted from its cookie and passed to the API.
    const gcp = await readCloud(req.cookies.get(CLOUD_COOKIE.gcp)?.value);
    const az = await readCloud(req.cookies.get(CLOUD_COOKIE.azure)?.value);
    if (gcp) {
      headers.set("x-cloud-gcp", gcp.t);
      // Which Google account the run uses, for the Activity record.
      headers.set("x-cloud-gcp-who", `${gcp.who}${gcp.shared ? " (shared connection)" : ""}`.slice(0, 160));
    }
    if (az) {
      headers.set("x-cloud-azure", az.t);
      headers.set("x-cloud-azure-who", `${az.who}${az.shared ? " (shared connection)" : ""}`.slice(0, 160));
    }
  }
  headers.set("x-rca-user", session.email);
  // Projects are always labelled with the site administrator as owner, whoever runs them.
  const owner = siteAdmin();
  if (owner) headers.set("x-rca-owner", owner);
  if (siteAdmins().includes(session.email.toLowerCase())) headers.set("x-rca-admin", "1");
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(SEEN_COOKIE, String(Date.now()), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 12 * 3600 });
  return res;
}

/** Administrators: ADMIN_EMAILS if set, otherwise the built-in logins in AUTH_USERS (same rule as lib/users.ts). */
function siteAdmins(): string[] {
  const listed = (process.env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return listed.length ? listed : (process.env.AUTH_USERS ?? "").split(",").map((x) => x.trim().split(":")[0].toLowerCase()).filter(Boolean);
}
const siteAdmin = () => siteAdmins()[0] ?? "";

export const config = {
  matcher: ["/((?!_next/static|_next/image|auth/|icon\\.svg|favicon\\.ico).*)"],
};
