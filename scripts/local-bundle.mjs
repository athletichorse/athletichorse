#!/usr/bin/env node
/**
 * Shop-computer copy — packs the program into one download for the shop computer.
 *
 *   node scripts/local-bundle.mjs [--out DIR] [--skip-build] [--upload]
 *
 * 1. builds the program a second time as a self-contained program (BUILD_STANDALONE=1 → .next-local),
 *    with placeholder settings (the shop computer gives its own when it starts);
 * 2. puts beside it what the shop computer also runs: local/*.mjs, the local database service,
 *    the database files (supabase/migrations) and the database driver (pg);
 * 3. makes program.tar.gz, cut into parts under 40 MB, with its sha256;
 * 4. --upload (production builds on Vercel only): puts the parts in the private storage bucket
 *    "local-app" and then latest.json, which the shop computers check every hour.
 *    An upload problem never stops the website from going live (it is logged and skipped).
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt("--out", path.join(ROOT, ".local-bundle")));
const BUCKET = "local-app";
const PART = 40 * 1024 * 1024;
const upload = flag("--upload");

if (upload && process.env.VERCEL && process.env.VERCEL_ENV !== "production") {
  console.log("computer copy: not a production build, skipped");
  process.exit(0);
}

const sha = (process.env.VERCEL_GIT_COMMIT_SHA || spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout || "dev").trim().slice(0, 7);
const now = new Date();
const VERSION = process.env.LOCAL_APP_VERSION || `${now.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}-${sha}`;

function main() {
  // ------------------------------------------------------------ 1. build
  if (!flag("--skip-build")) {
    const env = {
      ...process.env, BUILD_STANDALONE: "1", LOCAL_APP_VERSION: VERSION, NEXT_TELEMETRY_DISABLED: "1",
      // nothing from the online program is baked into the computer copy
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY: "local",
      SUPABASE_URL: "", SUPABASE_ANON_KEY: "", SUPABASE_SERVICE_ROLE_KEY: "local", SETUP_SECRET: "local", CRON_SECRET: "local",
      SHOPIFY_STORE: "", SHOPIFY_CLIENT_ID: "", SHOPIFY_CLIENT_SECRET: "", META_ACCESS_TOKEN: "", META_AD_ACCOUNT_ID: "",
    };
    const tsconfig = fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8");
    const r = spawnSync(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: ROOT, env, stdio: "inherit" });
    fs.writeFileSync(path.join(ROOT, "tsconfig.json"), tsconfig); // the build may add its folder there
    if (r.status !== 0) throw new Error(`build failed (${r.status})`);
  }

  // ------------------------------------------------------------ 2. put it together
  const dist = path.join(ROOT, ".next-local");
  const stand = path.join(dist, "standalone");
  if (!fs.existsSync(path.join(stand, "server.js"))) throw new Error("no standalone build in .next-local/standalone");
  const B = path.join(OUT, "program");
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(B, { recursive: true });
  fs.cpSync(stand, B, { recursive: true, verbatimSymlinks: false, dereference: true });
  fs.cpSync(path.join(dist, "static"), path.join(B, ".next-local", "static"), { recursive: true });
  if (fs.existsSync(path.join(ROOT, "public"))) fs.cpSync(path.join(ROOT, "public"), path.join(B, "public"), { recursive: true });
  fs.mkdirSync(path.join(B, "local"), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, "local"))) if (/\.(mjs|ps1|cmd)$/.test(f)) fs.copyFileSync(path.join(ROOT, "local", f), path.join(B, "local", f));
  fs.mkdirSync(path.join(B, "scripts", "e2e"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts", "e2e", "fake-supabase.mjs"), path.join(B, "scripts", "e2e", "fake-supabase.mjs"));
  fs.cpSync(path.join(ROOT, "supabase", "migrations"), path.join(B, "supabase", "migrations"), { recursive: true });
  copyPackage("pg", ROOT, path.join(B, "node_modules"));
  // a build made on Linux: native image tools would not run on Windows (the program does not need them)
  for (const d of ["@img", "sharp"]) fs.rmSync(path.join(B, "node_modules", d), { recursive: true, force: true });
  fs.writeFileSync(path.join(B, "version.json"), JSON.stringify({ version: VERSION, built_at: now.toISOString() }, null, 2));

  // ------------------------------------------------------------ 3. one file, in parts
  const tgz = path.join(OUT, "program.tar.gz");
  const t = spawnSync("tar", ["-czf", tgz, "-C", B, "."], { stdio: "inherit" });
  if (t.status !== 0) throw new Error("tar failed");
  const buf = fs.readFileSync(tgz);
  const parts = [];
  for (let i = 0, n = 0; i < buf.length; i += PART, n++) {
    const name = `part-${String(n).padStart(2, "0")}`;
    fs.writeFileSync(path.join(OUT, name), buf.subarray(i, i + PART));
    parts.push(name);
  }
  const latest = { version: VERSION, size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex"), parts, built_at: now.toISOString() };
  fs.writeFileSync(path.join(OUT, "latest.json"), JSON.stringify(latest, null, 2));
  console.log(`computer copy ${VERSION}: ${(buf.length / 1048576).toFixed(1)} MB in ${parts.length} part(s) → ${OUT}`);
  return latest;
}

/** Copies a package and everything it needs from node_modules (plain copies, no links). */
function copyPackage(name, from, to, seen = new Set()) {
  if (seen.has(name)) return;
  seen.add(name);
  const req = createRequire(path.join(from, "noop.js"));
  let pj;
  try { pj = req.resolve(`${name}/package.json`); } catch {
    // packages that hide their package.json: walk up from the main file
    let d = path.dirname(req.resolve(name));
    while (!fs.existsSync(path.join(d, "package.json"))) d = path.dirname(d);
    pj = path.join(d, "package.json");
  }
  const dir = path.dirname(pj);
  const dest = path.join(to, name);
  if (!fs.existsSync(dest)) fs.cpSync(dir, dest, { recursive: true, dereference: true });
  const deps = JSON.parse(fs.readFileSync(pj, "utf8")).dependencies || {};
  for (const d of Object.keys(deps)) copyPackage(d, dir, to, seen);
}

async function send(latest) {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.log("computer copy: no storage settings, not uploaded"); return; }
  const h = { authorization: `Bearer ${key}`, apikey: key };
  // the private bucket (made once)
  const b = await fetch(`${url}/storage/v1/bucket/${BUCKET}`, { headers: h });
  if (b.status !== 200) {
    const c = await fetch(`${url}/storage/v1/bucket`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }) });
    if (!c.ok && c.status !== 409) throw new Error(`bucket: HTTP ${c.status} ${await c.text()}`);
  }
  const put = async (obj, body, type) => {
    const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${obj}`, { method: "POST", headers: { ...h, "content-type": type, "x-upsert": "true" }, body });
    if (!r.ok) throw new Error(`${obj}: HTTP ${r.status} ${await r.text()}`);
  };
  for (const p of latest.parts) await put(`${latest.version}/${p}`, fs.readFileSync(path.join(OUT, p)), "application/octet-stream");
  // only once every part is there do the shop computers see it
  await put("latest.json", JSON.stringify(latest), "application/json");
  console.log(`computer copy ${latest.version}: uploaded`);
  // keep the last 3 versions
  const l = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ prefix: "", limit: 1000, sortBy: { column: "name", order: "desc" } }) });
  const folders = l.ok ? (await l.json()).filter((o) => !o.id && /^\d{8}-\d{4}-/.test(o.name)).map((o) => o.name).sort().reverse() : [];
  for (const old of folders.slice(3)) {
    const files = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ prefix: `${old}/`, limit: 100 }) });
    const names = files.ok ? (await files.json()).map((o) => `${old}/${o.name}`) : [];
    if (names.length) await fetch(`${url}/storage/v1/object/${BUCKET}`, { method: "DELETE", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ prefixes: names }) });
  }
}

try {
  const latest = main();
  if (upload) await send(latest);
} catch (e) {
  console.error("computer copy:", e.message || e);
  // never stop the website from going live because of the computer copy
  process.exit(upload ? 0 : 1);
}
