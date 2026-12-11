import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

/* AUTH_USERS = "email:scrypt:<salt hex>:<hash hex>,email2:scrypt:..."
   Written by `npm run create-user`. Hex only, so no "$" for .env expansion to mangle. */

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const DUMMY = { salt: Buffer.alloc(16, 1), hash: Buffer.alloc(64, 2) };

function users() {
  const out = new Map<string, { salt: Buffer; hash: Buffer }>();
  for (const entry of (process.env.AUTH_USERS ?? "").split(",")) {
    const [email, algo, salt, hash] = entry.trim().split(":");
    if (email && algo === "scrypt" && salt && hash) out.set(email.toLowerCase(), { salt: Buffer.from(salt, "hex"), hash: Buffer.from(hash, "hex") });
  }
  return out;
}

/** Returns the canonical email if the password matches. Always runs scrypt, so timing doesn't reveal which emails exist. */
export async function checkPassword(email: string, password: string): Promise<string | null> {
  const e = email.trim().toLowerCase();
  const u = users().get(e);
  const rec = u ?? DUMMY;
  const got = await scryptAsync(password, rec.salt, rec.hash.length);
  return u && got.length === rec.hash.length && timingSafeEqual(got, rec.hash) ? e : null;
}
