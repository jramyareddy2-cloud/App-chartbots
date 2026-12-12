import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getAccount, type Status } from "./accounts";

/* Two kinds of sign-in:
   - AUTH_USERS = "email:scrypt:<salt hex>:<hash hex>,..." set by `npm run create-user`. These are the
     site's administrators (or ADMIN_EMAILS, if set). Hex only, so no "$" for .env expansion to mangle.
   - Self-service accounts from Create an account, kept in the account store and usable once approved. */

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const DUMMY = { salt: Buffer.alloc(16, 1), hash: Buffer.alloc(64, 2) };

function envUsers() {
  const out = new Map<string, { salt: Buffer; hash: Buffer }>();
  for (const entry of (process.env.AUTH_USERS ?? "").split(",")) {
    const [email, algo, salt, hash] = entry.trim().split(":");
    if (email && algo === "scrypt" && salt && hash) out.set(email.toLowerCase(), { salt: Buffer.from(salt, "hex"), hash: Buffer.from(hash, "hex") });
  }
  return out;
}

function parse(stored: string) {
  const [algo, salt, hash] = stored.split(":");
  return algo === "scrypt" && salt && hash ? { salt: Buffer.from(salt, "hex"), hash: Buffer.from(hash, "hex") } : null;
}

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pw, salt, 64);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function isAdmin(email: string | null | undefined) {
  if (!email) return false;
  const e = email.toLowerCase();
  const list = (process.env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return list.length ? list.includes(e) : envUsers().has(e);
}

export function isEnvUser(email: string) {
  return envUsers().has(email.trim().toLowerCase());
}

export type LoginResult = { email: string; status: "ok" } | { email: string; status: Exclude<Status, "approved"> } | null;

/** Checks the password first and only then the account's status, so the status of an account
    is revealed only to someone who knows its password. Always runs scrypt, so timing doesn't
    reveal which emails exist. */
export async function checkLogin(email: string, password: string): Promise<LoginResult> {
  const e = email.trim().toLowerCase();
  const env = envUsers().get(e);
  const acct = await getAccount(e).catch(() => null);
  // A built-in administrator who changed their password on the profile page uses the new one.
  const own = env && acct?.builtin && acct.pw ? parse(acct.pw) : null;
  const rec = own ?? env ?? (acct && !acct.builtin ? parse(acct.pw) : null) ?? DUMMY;
  const got = await scryptAsync(password, rec.salt, rec.hash.length);
  const match = rec !== DUMMY && got.length === rec.hash.length && timingSafeEqual(got, rec.hash);
  if (!match) return null;
  if (env) return { email: e, status: "ok" };
  return acct!.status === "approved" ? { email: e, status: "ok" } : { email: e, status: acct!.status };
}

/** Kept for callers that only need a yes/no. */
export async function checkPassword(email: string, password: string): Promise<string | null> {
  const r = await checkLogin(email, password);
  return r && r.status === "ok" ? r.email : null;
}
