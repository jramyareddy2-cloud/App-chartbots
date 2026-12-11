import { NextResponse, type NextRequest } from "next/server";
import type { Cloud } from "@/lib/cloud-auth";

/** The site's own origin, for redirect URIs. PUBLIC_URL overrides it behind proxies. */
export function origin(req: NextRequest) {
  return (process.env.PUBLIC_URL || req.nextUrl.origin).replace(/\/$/, "");
}

/** The page the popup ends on: tells the console window the result, then closes itself. */
export function callbackPage(cloud: Cloud, ok: boolean, message: string, status = 200) {
  const payload = JSON.stringify({ type: "rca-cloud-signin", cloud, ok, message }).replace(/</g, "\\u003c");
  const text = message.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${ok ? "Signed in" : "Sign-in failed"} · R-Cloud-AI</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#0b1220;color:#e2e8f0;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:420px;padding:28px;border-radius:16px;background:#111a2e;border:1px solid #1e293b;text-align:center}
h1{font-size:18px;margin:0 0 8px;color:${ok ? "#4ade80" : "#f87171"}}a{color:#60a5fa}</style></head>
<body><main><h1>${ok ? "Signed in" : "Sign-in did not finish"}</h1><p>${text}</p>
<p><a href="/provision?mode=project">Back to New project</a></p></main>
<script>(function(){var m=${payload};
// Google and Microsoft pages cut window.opener (Cross-Origin-Opener-Policy), so tell the console over a same-site channel.
try{new BroadcastChannel("rca-cloud-signin").postMessage(m);}catch(e){}
try{localStorage.setItem("rca-cloud-signin",JSON.stringify(Object.assign({at:Date.now()},m)));}catch(e){}
try{if(window.opener)window.opener.postMessage(m,location.origin);}catch(e){}
setTimeout(function(){try{window.close()}catch(e){}},${ok ? 800 : 5000});})();</script>
</body></html>`;
  return new NextResponse(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
