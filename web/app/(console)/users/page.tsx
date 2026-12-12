import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { isAdmin } from "@/lib/users";
import { UsersAdmin } from "@/components/users-admin";

export const metadata = { title: "Users · R-Cloud-AI" };

export default async function UsersPage() {
  const s = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!isAdmin(s?.email)) redirect("/welcome");
  return <UsersAdmin />;
}
