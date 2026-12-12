#!/usr/bin/env node
/* Saves the Live-mode sign-in app IDs into web/.env.local.
   Usage:  npm run set-oauth -- google    (or: azure)
   Asks for each value in the terminal (the secret's typing is hidden) and never prints them. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";

const which = (process.argv[2] || "google").toLowerCase();
const FIELDS = {
  google: [
    ["GOOGLE_OAUTH_CLIENT_ID", "Client ID (ends in .apps.googleusercontent.com): ", false, (v) => v.endsWith(".apps.googleusercontent.com")],
    ["GOOGLE_OAUTH_CLIENT_SECRET", "Client secret (starts with GOCSPX-, typing hidden): ", true, (v) => v.length >= 10],
  ],
  azure: [
    ["AZURE_OAUTH_CLIENT_ID", "Application (client) ID: ", false, (v) => /^[0-9a-f-]{36}$/i.test(v)],
    ["AZURE_OAUTH_CLIENT_SECRET", "Client secret value (typing hidden): ", true, (v) => v.length >= 10],
    ["AZURE_OAUTH_TENANT", "Directory (tenant) ID: ", false, (v) => /^[0-9a-f-]{36}$/i.test(v)],
  ],
}[which];
if (!FIELDS) {
  console.error("Usage: npm run set-oauth -- google   (or: azure)");
  process.exit(1);
}

const envPath = join(dirname(dirname(fileURLToPath(import.meta.url))), ".env.local");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
let hide = false;
rl._writeToOutput = (s) => { if (!hide) process.stdout.write(s); };
const lines = [];
const waiters = [];
rl.on("line", (l) => (waiters.length ? waiters.shift()(l) : lines.push(l)));
function ask(prompt, secret) {
  process.stdout.write(prompt);
  hide = secret;
  return new Promise((resolve) => {
    const done = (a) => { if (hide) process.stdout.write("\n"); hide = false; resolve(a.trim()); };
    if (lines.length) done(lines.shift()); else waiters.push(done);
  });
}

const values = {};
for (const [key, prompt, secret, ok] of FIELDS) {
  const v = await ask(prompt, secret);
  if (!v || !ok(v)) {
    rl.close();
    console.error(`That doesn't look like a valid ${key}. Nothing was changed.`);
    process.exit(1);
  }
  values[key] = v;
}
rl.close();

let env = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
for (const [k, v] of Object.entries(values)) {
  const re = new RegExp(`^${k}=.*$`, "m");
  env = re.test(env) ? env.replace(re, `${k}=${v}`) : `${env}${env && !env.endsWith("\n") ? "\n" : ""}${k}=${v}\n`;
}
writeFileSync(envPath, env);
console.log(`Saved ${Object.keys(values).join(", ")} to web/.env.local.`);
