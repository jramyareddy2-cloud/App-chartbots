import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { isAdmin } from "@/lib/users";
import { EntitlementsAdmin } from "@/components/entitlements-admin";

export const metadata = { title: "Entitlements · R-Cloud-AI" };

export default async function EntitlementsPage() {
  const s = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!isAdmin(s?.email)) redirect("/welcome");
  return <EntitlementsAdmin />;
}
