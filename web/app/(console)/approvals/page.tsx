import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { isAdmin } from "@/lib/users";
import { ApprovalsAdmin } from "@/components/approvals-admin";

export const metadata = { title: "Approvals · R-Cloud-AI" };

export default async function ApprovalsPage() {
  const s = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!isAdmin(s?.email)) redirect("/welcome");
  return <ApprovalsAdmin />;
}
