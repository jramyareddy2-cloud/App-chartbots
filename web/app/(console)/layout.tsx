import Link from "next/link";
import { cookies } from "next/headers";
import { AppProvider } from "@/components/app-provider";
import { HelpBot } from "@/components/help-bot";
import { SiteHeader } from "@/components/site-header";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { Suspense } from "react";
import { ProductTour } from "@/components/product-tour";
import { IdleLogout } from "@/components/idle-logout";
import { NavProgress } from "@/components/nav-progress";
import { profileFor } from "@/lib/profile";

export default async function ConsoleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  const me = await profileFor(session?.email);
  return (
    <AppProvider>
      <Suspense fallback={null}><NavProgress /></Suspense>
      <SiteHeader user={session?.email ?? null} admin={!!me?.admin} profile={me ? { name: me.name, initials: me.initials } : null} />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-[1240px] px-4 pt-6 pb-24 sm:px-8 sm:pt-8">{children}</main>
        <footer className="mx-auto max-w-[1240px] border-t px-4 py-6 text-[13px] text-muted-foreground sm:px-8">
          © 2026 R-Cloud-AI · Intelligence meets infrastructure · <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link> · <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
        </footer>
      </div>
      <HelpBot firstName={me?.first} admin={!!me?.admin} />
      {session && <IdleLogout />}
      {session && <ProductTour who={session.email} />}
    </AppProvider>
  );
}
