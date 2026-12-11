#!/usr/bin/env node
/* Add or update a sign-in user for R-Cloud-AI.
     npm run create-user -- you@example.com
   Asks for the password twice (typing hidden), then writes to web/.env.local:
     AUTH_USERS       email:scrypt:<salt>:<hash>, comma-separated. Only the hash is stored.
     AUTH_SECRET      signs session cookies. Generated once if missing.
     API_SHARED_KEY   the website sends it to the API; the API refuses calls without it.
   It also adds the same API_SHARED_KEY to ../api/.env when that file exists and lacks one. */
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env.local");
const apiEnvPath = join(root, "..", "api", ".env");

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!/^[^\s@:,]+@[^\s@:,]+\.[^\s@:,]+$/.test(email)) {
  console.error("Usage: npm run create-user -- you@example.com");
  process.exit(1);
}

// One reader for both prompts: a second reader can lose input the first one already buffered.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
let hide = false;
rl._writeToOutput = (s) => { if (!hide) process.stdout.write(s); };
const lines = [];
const waiters = [];
rl.on("line", (l) => (waiters.length ? waiters.shift()(l) : lines.push(l)));
function ask(prompt) {
  process.stdout.write(prompt);
  hide = true;
  return new Promise((resolve) => {
    const done = (a) => { hide = false; process.stdout.write("\n"); resolve(a); };
    if (lines.length) done(lines.shift()); else waiters.push(done);
  });
}

const pw = await ask("New password (at least 10 characters): ");
if (pw.length < 10) { console.error("Too short: use at least 10 characters. Nothing was changed."); process.exit(1); }
if ((await ask("Type it again: ")) !== pw) { console.error("The two passwords don't match. Nothing was changed."); process.exit(1); }
rl.close();

const salt = randomBytes(16);
const hash = scryptSync(pw, salt, 64);
const entry = `${email}:scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;

const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
const get = (txt, k) => txt.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim() ?? "";
const set = (txt, k, v) => (new RegExp(`^${k}=.*$`, "m").test(txt) ? txt.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : `${txt}${txt && !txt.endsWith("\n") ? "\n" : ""}${k}=${v}\n`);

let env = read(envPath);
const users = get(env, "AUTH_USERS").split(",").map((u) => u.trim()).filter((u) => u && !u.toLowerCase().startsWith(email + ":"));
users.push(entry);
env = set(env, "AUTH_USERS", users.join(","));
if (get(env, "AUTH_SECRET").length < 32) env = set(env, "AUTH_SECRET", randomBytes(32).toString("hex"));
let key = get(env, "API_SHARED_KEY");
if (!key) { key = randomBytes(24).toString("hex"); env = set(env, "API_SHARED_KEY", key); }
writeFileSync(envPath, env);
console.log(`Saved ${email} to web/.env.local (${users.length} user${users.length > 1 ? "s" : ""}). Only the password hash is stored.`);

if (existsSync(apiEnvPath)) {
  const api = read(apiEnvPath);
  if (!get(api, "API_SHARED_KEY")) {
    writeFileSync(apiEnvPath, set(api, "API_SHARED_KEY", key));
    console.log("Added API_SHARED_KEY to api/.env, so the API only answers the website.");
  } else if (get(api, "API_SHARED_KEY") !== key) {
    console.log("Note: api/.env has a different API_SHARED_KEY. Make them match, or the website can't reach the API.");
  }
}
console.log("Restart the website (and the API) to pick up the change.");
