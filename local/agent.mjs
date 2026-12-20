#!/usr/bin/env node
/**
 * Shop-computer copy — the sync program. Runs beside the program on the shop computer:
 *  - checks every 30 seconds whether the internet (the online program) can be reached;
 *  - downloads the data when it is due (every 5 minutes / daily / weekly / only by hand), but never
 *    while work made on this computer is still waiting to be sent (it would be wiped);
 *  - keeps backups: one a day, one before every data download, the last 14 days (and a second copy
 *    in another folder, e.g. a USB stick, when one is set);
 *  - answers the program on 127.0.0.1 only, with a shared token.
 *
 * Env: DATABASE_URL, LOCAL_HOME (data folder), LOCAL_AGENT_PORT (3999), LOCAL_AGENT_TOKEN.
 * Settings live in LOCAL_HOME/config.json: { cloudUrl, deviceKey, mode, backupDir2 }.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { dumpCopy, loadCopy, readCopyFile, writeCopyFile } from "./data-copy.mjs";

const HOME = path.resolve(process.env.LOCAL_HOME || path.join(path.dirname(fileURLToPath(import.meta.url)), "data"));
const CONFIG = path.join(HOME, "config.json");
const STATE = path.join(HOME, "state.json");
const BACKUPS = path.join(HOME, "backups");
const TOKEN = process.env.LOCAL_AGENT_TOKEN || "";
const PORT = Number(process.env.LOCAL_AGENT_PORT || 3999);
const KEEP_DAYS = 14;
const DUE = { auto: 5 * 60e3, daily: 24 * 3600e3, weekly: 7 * 24 * 3600e3, manual: Infinity };
const TICK = Number(process.env.LOCAL_TICK_MS || 30e3);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const config = () => ({ mode: "auto", backupDir2: null, ...readJson(CONFIG, {}) });
let state = { lastPullAt: null, lastPullError: null, lastBackupAt: null, ...readJson(STATE, {}) };
const save = (patch) => { state = { ...state, ...patch }; writeJson(STATE, state); };
let online = false, busy = false;
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function cloud(p, timeout = 60e3) {
  const c = config();
  const r = await fetch(`${String(c.cloudUrl).replace(/\/$/, "")}${p}`, { headers: { authorization: `Bearer ${c.deviceKey}` }, signal: AbortSignal.timeout(timeout) });
  const body = await r.json().catch(() => ({}));
  if (r.status === 401) throw Object.assign(new Error("device"), { code: "device" });
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}

async function checkOnline() {
  try {
    const r = await fetch(`${String(config().cloudUrl).replace(/\/$/, "")}/api/ping`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    online = r.ok;
  } catch { online = false; }
  return online;
}

const pending = async () => Number((await pool.query("select count(*)::int as n from local.outbox where status = 'pending'")).rows[0].n);

// ---------------------------------------------------------------- backups
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
function listBackups() {
  try {
    return fs.readdirSync(BACKUPS).filter((n) => /^backup-\d{8}-\d{6}(-[a-z-]+)?\.json\.gz$/.test(n)).sort().reverse()
      .map((name) => ({ name, size: fs.statSync(path.join(BACKUPS, name)).size }));
  } catch { return []; }
}
async function backup(reason = "daily") {
  const name = `backup-${stamp()}-${reason}.json.gz`;
  const copy = await dumpCopy(pool);
  writeCopyFile(path.join(BACKUPS, name), copy);
  const dir2 = config().backupDir2;
  if (dir2 && fs.existsSync(dir2)) {
    try { fs.copyFileSync(path.join(BACKUPS, name), path.join(dir2, name)); } catch (e) { log("second copy failed", e.message); }
  }
  // keep the last KEEP_DAYS days (always at least 3 copies)
  const all = listBackups();
  const cut = Date.now() - KEEP_DAYS * 24 * 3600e3;
  for (const b of all.slice(3)) {
    const full = path.join(BACKUPS, b.name);
    if (fs.statSync(full).mtimeMs < cut) fs.rmSync(full, { force: true });
  }
  save({ lastBackupAt: new Date().toISOString() });
  log("backup", name);
  return name;
}

// ---------------------------------------------------------------- download the data
async function pull({ force = false } = {}) {
  if (busy) return { error: "busy" };
  busy = true;
  try {
    if (!(await checkOnline())) return { error: "offline" };
    if (!force && (await pending()) > 0) { save({ lastPullError: "waiting_to_send" }); return { error: "waiting_to_send" }; }
    const man = await cloud("/api/local/pull");
    const tables = {};
    for (const t of man.tables) tables[t] = (await cloud(`/api/local/pull?table=${encodeURIComponent(t)}`, 120e3)).rows;
    const hasData = Number((await pool.query("select count(*)::int as n from public.profiles")).rows[0].n) > 0;
    if (hasData) await backup("before-update");
    const r = await loadCopy(pool, { tables, users: man.users });
    save({ lastPullAt: new Date().toISOString(), lastPullError: null });
    log("data downloaded", r);
    return { ok: true, ...r };
  } catch (e) {
    save({ lastPullError: e.code || String(e.message || e).slice(0, 200) });
    log("download failed", e.message);
    return { error: e.code === "device" ? "device" : "failed", detail: e.code === "device" ? undefined : String(e.message || e) };
  } finally {
    busy = false;
  }
}

async function restore(name) {
  if (!/^backup-[0-9a-z-]+\.json\.gz$/.test(String(name)) || !fs.existsSync(path.join(BACKUPS, name))) return { error: "bad_file" };
  if (busy) return { error: "busy" };
  busy = true;
  try {
    const copy = readCopyFile(path.join(BACKUPS, name));
    await backup("before-restore");
    await loadCopy(pool, copy);
    return { ok: true };
  } catch (e) {
    return { error: "failed", detail: String(e.message || e) };
  } finally {
    busy = false;
  }
}

async function tick() {
  await checkOnline();
  const c = config();
  const last = state.lastPullAt ? Date.parse(state.lastPullAt) : 0;
  const due = !state.lastPullAt || Date.now() - last >= (DUE[c.mode] ?? DUE.auto);
  if (online && due && !busy && c.deviceKey) await pull();
  const lastB = state.lastBackupAt ? Date.parse(state.lastBackupAt) : 0;
  if (!busy && state.lastPullAt && Date.now() - lastB >= 24 * 3600e3) await backup("daily").catch((e) => log("backup failed", e.message));
}

// ---------------------------------------------------------------- control (this computer only)
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (!TOKEN || req.headers["x-agent-token"] !== TOKEN) return send(401, { error: "token" });
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { /* empty */ }
    try {
      if (req.method === "GET" && req.url === "/status") {
        const c = config();
        return send(200, { online, mode: c.mode, busy, pending: await pending(), lastPullAt: state.lastPullAt, lastPullError: state.lastPullError, lastBackupAt: state.lastBackupAt, backupDir2: c.backupDir2, backups: listBackups() });
      }
      if (req.method !== "POST") return send(404, { error: "not_found" });
      if (req.url === "/pull") return send(200, await pull({ force: false }));
      if (req.url === "/backup") return send(200, { ok: true, name: await backup(body.reason === "manual" ? "manual" : "daily") });
      if (req.url === "/restore") return send(200, await restore(body.name));
      if (req.url === "/settings") {
        const c = readJson(CONFIG, {});
        if (body.mode && !(body.mode in DUE)) return send(200, { error: "failed" });
        if (body.backupDir2 && !fs.existsSync(body.backupDir2)) return send(200, { error: "bad_dir" });
        writeJson(CONFIG, { ...c, mode: body.mode ?? c.mode ?? "auto", backupDir2: body.backupDir2 || null });
        return send(200, { ok: true });
      }
      return send(404, { error: "not_found" });
    } catch (e) {
      return send(200, { error: "failed", detail: String(e.message || e) });
    }
  });
});

server.listen(PORT, "127.0.0.1", () => log(`sync program on 127.0.0.1:${PORT}, data in ${HOME}`));
const loop = async () => { try { await tick(); } catch (e) { log("tick", e.message); } setTimeout(loop, TICK); };
loop();
