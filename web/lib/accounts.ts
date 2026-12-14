import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/* Self-service accounts (Create an account → pending → an admin approves).
   Stored in Upstash Redis when KV_REST_API_URL / KV_REST_API_TOKEN (or the UPSTASH_REDIS_REST_* names)
   are set, which is what Vercel's Upstash integration adds. Without them, on this PC only, a local
   JSON file in web/.data is used for testing; on Vercel without Redis, sign-up is switched off. */

export type Status = "pending" | "approved" | "disabled";
export interface Account { email: string; name: string; pw: string; status: Status; created: number; approved_by?: string; approved_at?: number;
  /** A built-in administrator's own settings (name, changed password); not a sign-up. */
  builtin?: boolean; pw_changed_at?: number;
  /** Set when the person asks for a password reset on the login page; cleared when an administrator sets a new one. */
  reset_requested_at?: number;
  /** The Google or Microsoft account the person uses for Live runs: the email entitlements and Google roles are granted to. */
  cloud_email?: string;
  /** When the person finished or skipped the first-visit tour (shown once per account). */
  tour_done_at?: number; }

const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const LOCAL = !URL && !process.env.VERCEL;
const FILE = join(process.cwd(), ".data", "accounts.json");
const KEY = (e: string) => `rca:acct:${e}`;
const SET = "rca:accts";

export function accountsReady() { return Boolean((URL && TOKEN) || LOCAL); }
export function accountsBackend() { return URL && TOKEN ? "redis" : LOCAL ? "local file" : "none"; }

async function redis<T = unknown>(cmd: (string | number)[]): Promise<T> {
  const r = await fetch(URL!, { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd), cache: "no-store" });
  const d = (await r.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!r.ok || d.error) throw new Error(`Account store error: ${d.error || r.status}`);
  return d.result as T;
}

/* Short-lived counters and flags (daily limits, cool-downs): Redis when available, this server's memory otherwise. */
const mem = new Map<string, { n: number; until: number }>();
export async function bumpCounter(key: string, ttlSec: number): Promise<number> {
  if (URL && TOKEN) {
    const n = await redis<number>(["INCR", key]);
    if (n === 1) await redis(["EXPIRE", key, ttlSec]);
    return n;
  }
  const now = Date.now(), c = mem.get(key);
  const v = c && c.until > now ? { n: c.n + 1, until: c.until } : { n: 1, until: now + ttlSec * 1000 };
  mem.set(key, v);
  return v.n;
}
export async function setFlag(key: string, ttlSec: number): Promise<void> {
  if (URL && TOKEN) { await redis(["SET", key, "1", "EX", ttlSec]); return; }
  mem.set(key, { n: 1, until: Date.now() + ttlSec * 1000 });
}
export async function flagOn(key: string): Promise<boolean> {
  if (URL && TOKEN) return Boolean(await redis<string | null>(["GET", key]));
  const c = mem.get(key);
  return Boolean(c && c.until > Date.now());
}

function readLocal(): Record<string, Account> {
  try { return existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {}; } catch { return {}; }
}
function writeLocal(all: Record<string, Account>) {
  mkdirSync(join(process.cwd(), ".data"), { recursive: true });
  writeFileSync(FILE, JSON.stringify(all, null, 2));
}

export async function getAccount(email: string): Promise<Account | null> {
  const e = email.trim().toLowerCase();
  if (URL && TOKEN) {
    const v = await redis<string | null>(["GET", KEY(e)]);
    return v ? (JSON.parse(v) as Account) : null;
  }
  return LOCAL ? readLocal()[e] ?? null : null;
}

/** Creates the account only if the email is free. Returns false if it already exists. */
export async function createAccount(a: Account): Promise<boolean> {
  if (URL && TOKEN) {
    const ok = await redis<string | null>(["SET", KEY(a.email), JSON.stringify(a), "NX"]);
    if (ok) await redis(["SADD", SET, a.email]);
    return ok === "OK";
  }
  if (!LOCAL) throw new Error("No account store");
  const all = readLocal();
  if (all[a.email]) return false;
  all[a.email] = a; writeLocal(all);
  return true;
}

export async function saveAccount(a: Account) {
  if (URL && TOKEN) { await redis(["SET", KEY(a.email), JSON.stringify(a)]); await redis(["SADD", SET, a.email]); return; }
  if (!LOCAL) throw new Error("No account store");
  const all = readLocal(); all[a.email] = a; writeLocal(all);
}

export async function deleteAccount(email: string) {
  const e = email.trim().toLowerCase();
  if (URL && TOKEN) { await redis(["DEL", KEY(e)]); await redis(["SREM", SET, e]); return; }
  if (!LOCAL) return;
  const all = readLocal(); delete all[e]; writeLocal(all);
}

export async function listAccounts(): Promise<Account[]> {
  let list: Account[];
  if (URL && TOKEN) {
    const emails = await redis<string[]>(["SMEMBERS", SET]);
    const vals = emails.length ? await redis<(string | null)[]>(["MGET", ...emails.map(KEY)]) : [];
    list = vals.filter((v): v is string => !!v).map((v) => JSON.parse(v) as Account);
  } else {
    list = LOCAL ? Object.values(readLocal()) : [];
  }
  return list.sort((a, b) => (a.status === b.status ? b.created - a.created : a.status === "pending" ? -1 : 1));
}

/* Small key-value helpers on the same store, for site settings such as the shared cloud connection. */
const KV_FILE = join(process.cwd(), ".data", "kv.json");
function readKv(): Record<string, string> {
  try { return existsSync(KV_FILE) ? JSON.parse(readFileSync(KV_FILE, "utf8")) : {}; } catch { return {}; }
}
export async function kvGet(key: string): Promise<string | null> {
  if (URL && TOKEN) return redis<string | null>(["GET", key]);
  return LOCAL ? readKv()[key] ?? null : null;
}
export async function kvSet(key: string, value: string) {
  if (URL && TOKEN) { await redis(["SET", key, value]); return; }
  if (!LOCAL) throw new Error("No store");
  const all = readKv(); all[key] = value;
  mkdirSync(join(process.cwd(), ".data"), { recursive: true });
  writeFileSync(KV_FILE, JSON.stringify(all, null, 2));
}
export async function kvDel(key: string) {
  if (URL && TOKEN) { await redis(["DEL", key]); return; }
  if (!LOCAL) return;
  const all = readKv(); delete all[key];
  mkdirSync(join(process.cwd(), ".data"), { recursive: true });
  writeFileSync(KV_FILE, JSON.stringify(all, null, 2));
}
