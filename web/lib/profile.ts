import { getAccount } from "@/lib/accounts";
import { isAdmin, isEnvUser } from "@/lib/users";

export interface Profile { email: string; name: string; first: string; initials: string; admin: boolean }

/** Initials for the round avatar: first letters of the first and last names ("Ramya R" -> "RR"). */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Who is signed in, for greetings and the avatar. The built-in administrator is ADMIN_NAME (default "Ramya R");
    everyone else uses the name they gave on Create an account. */
export async function profileFor(email: string | null | undefined): Promise<Profile | null> {
  if (!email) return null;
  const e = email.toLowerCase();
  let name = "";
  const acct = await getAccount(e).catch(() => null);
  if (isEnvUser(e)) name = (acct?.builtin && acct.name?.trim()) || process.env.ADMIN_NAME?.trim() || "Ramya R";
  else name = acct?.name?.trim() || "";
  if (!name) name = e.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return { email: e, name, first: name.split(/\s+/)[0], initials: initials(name), admin: isAdmin(e) };
}
