import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { CLOUD_COOKIE, readCloud } from "@/lib/cloud-auth";

/* Every page, the introduction included, and every /api call needs a valid session. Fails closed: with no
   AUTH_SECRET set, nobody gets in and the login page says sign-in isn't set up. */
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    return session ? NextResponse.redirect(new URL("/welcome", req.url)) : NextResponse.next();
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
  headers.delete("x-cloud-gcp");
  headers.delete("x-cloud-azure");
  if (pathname.startsWith("/api/") && process.env.API_SHARED_KEY) headers.set("x-rca-key", process.env.API_SHARED_KEY);
  if (pathname.startsWith("/api/")) {
    // The person's own cloud sign-in (Live mode), decrypted from its cookie and passed to the API.
    const gcp = await readCloud(req.cookies.get(CLOUD_COOKIE.gcp)?.value);
    const az = await readCloud(req.cookies.get(CLOUD_COOKIE.azure)?.value);
    if (gcp) headers.set("x-cloud-gcp", gcp.t);
    if (az) headers.set("x-cloud-azure", az.t);
  }
  headers.set("x-rca-user", session.email);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|auth/|icon\\.svg|favicon\\.ico).*)"],
};
