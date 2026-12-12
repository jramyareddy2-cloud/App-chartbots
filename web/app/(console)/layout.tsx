import { cookies } from "next/headers";
import { AppProvider } from "@/components/app-provider";
import { SiteHeader } from "@/components/site-header";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { isAdmin } from "@/lib/users";

export default async function ConsoleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <AppProvider>
      <SiteHeader user={session?.email ?? null} admin={isAdmin(session?.email)} />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-[1240px] px-4 pt-6 pb-16 sm:px-8 sm:pt-8">{children}</main>
        <footer className="mx-auto max-w-[1240px] border-t px-4 py-6 text-[13px] text-muted-foreground sm:px-8">
          R-Cloud-AI · Intelligence meets infrastructure · A vision by Ramya
        </footer>
      </div>
    </AppProvider>
  );
}
