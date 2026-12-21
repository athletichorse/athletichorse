#!/usr/bin/env node
/**
 * Shop-computer copy — starts everything on this computer:
 *   1. prepares its database (same structure as online: every file in supabase/migrations, once each);
 *   2. the local database service (scripts/e2e/fake-supabase.mjs with LOCAL_MODE=1, port 54321);
 *   3. the sync program (local/agent.mjs, 127.0.0.1:3999);
 *   4. the program itself (same pages as online) on http://localhost:3000.
 *
 * Env: DATABASE_URL (this computer's Postgres), LOCAL_HOME (data folder, default local/data),
 *      first run only: LOCAL_CLOUD_URL (the online program's address) and LOCAL_DEVICE_KEY (from
 *      Company → Computer copy). Optional: LOCAL_PORT (3000), LOCAL_DB_PORT (54321), LOCAL_AGENT_PORT (3999),
 *      LOCAL_NEXT_CMD (how to start the program, e.g. "node server.js"), LOCAL_APP_ROOT (set by the
 *      Windows launcher: where the program versions live, turns on program updates), LOCAL_OPEN_BROWSER=1.
 * Exit code 3 = a new program version was chosen: the launcher (start.cmd) starts it.
 * Secrets made for this computer stay in LOCAL_HOME/secrets.json (never in the repo).
 */
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const HOME = path.resolve(process.env.LOCAL_HOME || path.join(HERE, "data"));
const PORT = Number(process.env.LOCAL_PORT || 3000);
const DB_PORT = Number(process.env.LOCAL_DB_PORT || 54321);
const AGENT_PORT = Number(process.env.LOCAL_AGENT_PORT || 3999);
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) { console.error("DATABASE_URL is missing"); process.exit(1); }
fs.mkdirSync(HOME, { recursive: true });

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const rnd = () => crypto.randomBytes(32).toString("base64url");
const secretsFile = path.join(HOME, "secrets.json");
const secrets = { jwt: rnd(), agent: rnd(), setup: rnd(), cron: rnd(), ...readJson(secretsFile, {}) };
fs.writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
const configFile = path.join(HOME, "config.json");
const config = { mode: "auto", backupDir2: null, ...readJson(configFile, {}) };
if (process.env.LOCAL_CLOUD_URL) config.cloudUrl = process.env.LOCAL_CLOUD_URL;
if (process.env.LOCAL_DEVICE_KEY) config.deviceKey = process.env.LOCAL_DEVICE_KEY;
fs.writeFileSync(configFile, JSON.stringify(config, null, 2), { mode: 0o600 });
if (!config.cloudUrl || !config.deviceKey) console.warn("No online address / computer key yet: the data can't be downloaded (set LOCAL_CLOUD_URL and LOCAL_DEVICE_KEY once).");

// ---------------------------------------------------------------- 1. database structure
const pool = new pg.Pool({ connectionString: DATABASE_URL });
await pool.query(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
  end $$;
  create schema if not exists extensions;
  create extension if not exists pgcrypto schema extensions;
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, created_at timestamptz default now());
  create schema if not exists local;
  create table if not exists local.migrations (name text primary key, applied_at timestamptz not null default now());
  create table if not exists local.outbox (
    id bigserial primary key, at timestamptz not null default now(),
    method text not null, path text not null, query text, body text, prefer text, op text,
    status text not null default 'pending', tries int not null default 0, error text, sent_at timestamptz);
  alter table local.outbox add column if not exists uid uuid not null default gen_random_uuid();
  alter table local.outbox add column if not exists result text;
  create table if not exists local.idmap (local_id uuid primary key, cloud_id uuid not null);
  alter table local.idmap add column if not exists active boolean not null default false;
  alter table local.idmap add column if not exists created_at timestamptz not null default now();`);
const done = new Set((await pool.query("select name from local.migrations")).rows.map((r) => r.name));
const files = fs.readdirSync(path.join(ROOT, "supabase", "migrations")).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
for (const f of files) {
  if (done.has(f)) continue;
  await pool.query(fs.readFileSync(path.join(ROOT, "supabase", "migrations", f), "utf8"));
  await pool.query("insert into local.migrations (name) values ($1) on conflict do nothing", [f]);
  console.log("database:", f);
}
await pool.end();

// ---------------------------------------------------------------- 2-4. services
const keys = JSON.parse(spawnSync(process.execPath, [path.join(ROOT, "scripts", "e2e", "fake-supabase.mjs"), "--keys"], { env: { ...process.env, JWT_SECRET: secrets.jwt }, encoding: "utf8" }).stdout);
const logs = path.join(HOME, "logs");
fs.mkdirSync(logs, { recursive: true });
const kids = [];
function run(name, cmd, args, env) {
  const out = fs.openSync(path.join(logs, `${name}.log`), "a");
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", out, out] });
  kids.push(p);
  p.on("exit", (code) => {
    console.log(`${name} stopped (${code})`);
    if (name === "sync" && code === 3) return stop(3); // switching to the new program version
    if (!stopping) setTimeout(() => run(name, cmd, args, env), 3000);
  });
  return p;
}
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const k of kids) k.kill();
  setTimeout(() => process.exit(code), 1500);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const dbUrl = `http://127.0.0.1:${DB_PORT}`;
run("database", process.execPath, [path.join(ROOT, "scripts", "e2e", "fake-supabase.mjs")], { DATABASE_URL, PORT: String(DB_PORT), JWT_SECRET: secrets.jwt, LOCAL_MODE: "1" });
run("sync", process.execPath, [path.join(HERE, "agent.mjs")], { DATABASE_URL, LOCAL_HOME: HOME, LOCAL_AGENT_PORT: String(AGENT_PORT), LOCAL_AGENT_TOKEN: secrets.agent });
const appEnv = {
  LOCAL_MODE: "1", LOCAL_AGENT_URL: `http://127.0.0.1:${AGENT_PORT}`, LOCAL_AGENT_TOKEN: secrets.agent,
  SUPABASE_URL: dbUrl, SUPABASE_ANON_KEY: keys.anon, NEXT_PUBLIC_SUPABASE_URL: dbUrl, NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anon, SUPABASE_SERVICE_ROLE_KEY: keys.service,
  SETUP_SECRET: secrets.setup, CRON_SECRET: secrets.cron, PORT: String(PORT), HOSTNAME: "0.0.0.0",
  // the computer copy never talks to the website, Meta or other online services by itself
  SHOPIFY_STORE: "", SHOPIFY_CLIENT_ID: "", SHOPIFY_CLIENT_SECRET: "", META_ACCESS_TOKEN: "", META_AD_ACCOUNT_ID: "",
};
const custom = process.env.LOCAL_NEXT_CMD;
if (custom) run("program", custom.split(" ")[0], custom.split(" ").slice(1), appEnv);
else if (fs.existsSync(path.join(ROOT, "server.js"))) run("program", process.execPath, [path.join(ROOT, "server.js")], appEnv);
else run("program", process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], appEnv);
console.log(`The program: http://localhost:${PORT}`);
// open the program in the browser once it answers (the Windows shortcut)
if (process.env.LOCAL_OPEN_BROWSER === "1") {
  const open = async (n = 0) => {
    try { await fetch(`http://127.0.0.1:${PORT}/api/ping`, { signal: AbortSignal.timeout(2000) }); } catch { if (n < 120) setTimeout(() => open(n + 1), 1000); return; }
    const url = `http://localhost:${PORT}`;
    if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    else spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  };
  open();
}
