#!/usr/bin/env node
/**
 * Shop-computer copy — the sync program. Runs beside the program on the shop computer:
 *  - checks every 30 seconds whether the internet (the online program) can be reached;
 *  - sends the work done on this computer to the online program as soon as it can (in order, each piece
 *    once only); what the server refuses goes to "needs review" with the reason;
 *  - downloads the data when it is due (every 5 minutes / daily / weekly / only by hand), but never
 *    while work made on this computer is still waiting to be sent (it would be wiped);
 *  - keeps backups: one a day, one before every data download, the last 14 days (and a second copy
 *    in another folder, e.g. a USB stick, when one is set);
 *  - answers the program on 127.0.0.1 only, with a shared token.
 *
 *  - keeps the program itself up to date (installed with the Windows installer only, LOCAL_APP_ROOT set):
 *    checks every hour, downloads a new version in the background, and switches to it at night
 *    (2–5 am), when the program is opened, or on "Update the program now" — never while work made
 *    here is waiting to be sent. Switching = a backup, then current.txt, then exit code 3 (the
 *    launcher starts the new version).
 *
 * Env: DATABASE_URL, LOCAL_HOME (data folder), LOCAL_AGENT_PORT (3999), LOCAL_AGENT_TOKEN, LOCAL_APP_ROOT.
 * Settings live in LOCAL_HOME/config.json: { cloudUrl, deviceKey, mode, backupDir2 }.
 */
import http from "node:http";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { dumpCopy, loadCopy, readCopyFile, writeCopyFile } from "./data-copy.mjs";
import { describe, groupOps, mapIds, swapIds } from "./sync-core.mjs";

const HOME = path.resolve(process.env.LOCAL_HOME || path.join(path.dirname(fileURLToPath(import.meta.url)), "data"));
const CONFIG = path.join(HOME, "config.json");
const STATE = path.join(HOME, "state.json");
const BACKUPS = path.join(HOME, "backups");
const TOKEN = process.env.LOCAL_AGENT_TOKEN || "";
const PORT = Number(process.env.LOCAL_AGENT_PORT || 3999);
const KEEP_DAYS = 14;
const DUE = { auto: 5 * 60e3, daily: 24 * 3600e3, weekly: 7 * 24 * 3600e3, manual: Infinity };
const TICK = Number(process.env.LOCAL_TICK_MS || 30e3);
const APP_ROOT = process.env.LOCAL_APP_ROOT ? path.resolve(process.env.LOCAL_APP_ROOT) : null;
const PROGRAM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STARTED = Date.now();

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
const config = () => ({ mode: "auto", backupDir2: null, ...readJson(CONFIG, {}) });
const VERSION = readJson(path.join(PROGRAM, "version.json"), {}).version || "dev";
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

async function cloudPost(p, body, timeout = 120e3) {
  const c = config();
  const r = await fetch(`${String(c.cloudUrl).replace(/\/$/, "")}${p}`, {
    method: "POST", headers: { authorization: `Bearer ${c.deviceKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  const out = await r.json().catch(() => ({}));
  if (r.status === 401) throw Object.assign(new Error("device"), { code: "device" });
  if (!r.ok) throw new Error(out.detail || out.error || `HTTP ${r.status}`);
  return out;
}

async function checkOnline() {
  try {
    const r = await fetch(`${String(config().cloudUrl).replace(/\/$/, "")}/api/ping`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    online = r.ok;
  } catch { online = false; }
  return online;
}

const review = async () => Number((await pool.query("select count(*)::int as n from local.outbox where status in ('failed', 'skipped')")).rows[0].n);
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

// ---------------------------------------------------------------- send the work done here
let sending = false;
async function push() {
  if (sending || !config().deviceKey) return { ok: true, sent: 0 };
  sending = true;
  let sent = 0, refused = 0;
  try {
    const map = new Map((await pool.query("select local_id::text as l, cloud_id::text as c from local.idmap")).rows.map((r) => [r.l, r.c]));
    const rows = (await pool.query("select * from local.outbox where status = 'pending' order by id limit 500")).rows;
    for (const group of groupOps(rows)) {
      const ops = group.map((r) => ({ uid: r.uid, method: r.method, path: swapIds(r.path, map), query: swapIds(r.query, map), body: swapIds(r.body, map), prefer: r.prefer }));
      const res = await cloudPost("/api/local/push", { ops });
      for (const r of group) {
        const x = (res.results || []).find((y) => y.uid === r.uid);
        if (!x) continue;
        if (x.ok) {
          let local = null;
          try { local = r.result ? JSON.parse(r.result) : null; } catch { /* not JSON */ }
          const found = mapIds(local, x.result);
          for (const [l, c] of found) { map.set(l, c); await pool.query("insert into local.idmap (local_id, cloud_id) values ($1, $2) on conflict (local_id) do update set cloud_id = excluded.cloud_id", [l, c]); }
          await pool.query("update local.outbox set status = 'sent', sent_at = now(), error = null, tries = tries + 1 where id = $1", [r.id]);
          sent++;
        } else {
          await pool.query("update local.outbox set status = $2, error = $3, tries = tries + 1 where id = $1", [r.id, x.skipped ? "skipped" : "failed", x.error ?? null]);
          if (!x.skipped) log("refused", r.method, r.path, x.error);
          refused++;
        }
      }
    }
    if (sent || refused) log("sent", sent, "needs review", refused);
    return { ok: true, sent, refused };
  } catch (e) {
    log("send failed", e.message);
    return { error: e.code === "device" ? "device" : "failed", detail: e.code === "device" ? undefined : String(e.message || e) };
  } finally {
    sending = false;
  }
}

/** The work the server refused (and the rest of those button presses), for the review page. */
async function reviewList() {
  const rows = (await pool.query("select id, uid::text, at, method, path, body, op, status, error from local.outbox where status in ('failed', 'skipped') order by id")).rows;
  return groupOps(rows).map((g) => ({
    uid: g[0].uid, at: g[0].at, ...describe(g),
    error: g.find((r) => r.status === "failed")?.error ?? null, count: g.length,
  }));
}
async function reviewAct(uid, action) {
  const row = (await pool.query("select op, id from local.outbox where uid = $1 and status in ('failed', 'skipped')", [uid])).rows[0];
  if (!row) return { error: "bad_file" };
  const where = row.op ? "op = $1 and status in ('failed', 'skipped')" : "id = $1 and status in ('failed', 'skipped')";
  const arg = [row.op ?? row.id];
  // "send again" puts the piece back at the end of the line; "cancel" drops it (it stays on record as cancelled)
  if (action === "retry") {
    const ids = (await pool.query(`select id from local.outbox where ${where} order by id`, arg)).rows;
    for (const r of ids) await pool.query("update local.outbox set status = 'pending', error = null, id = nextval(pg_get_serial_sequence('local.outbox', 'id')) where id = $1", [r.id]);
  } else await pool.query(`update local.outbox set status = 'cancelled' where ${where}`, arg);
  if (action === "retry" && online) await push();
  return { ok: true };
}

// ---------------------------------------------------------------- download the data
async function pull({ force = false } = {}) {
  if (busy) return { error: "busy" };
  busy = true;
  try {
    if (!(await checkOnline())) return { error: "offline" };
    if ((await pending()) > 0) await push();
    if (!force && (await pending()) > 0) { save({ lastPullError: "waiting_to_send" }); return { error: "waiting_to_send" }; }
    const started = new Date().toISOString(); // (this computer's clock, like the id list)
    const man = await cloud("/api/local/pull");
    const tables = {};
    for (const t of man.tables) tables[t] = (await cloud(`/api/local/pull?table=${encodeURIComponent(t)}`, 120e3)).rows;
    const hasData = Number((await pool.query("select count(*)::int as n from public.profiles")).rows[0].n) > 0;
    if (hasData) await backup("before-update");
    const r = await loadCopy(pool, { tables, users: man.users, sequences: man.sequences });
    // the data here now has the online ids: a screen opened before the download still works (its old ids are swapped)
    await pool.query("update local.idmap set active = true where created_at <= $1", [started]);
    await pool.query("delete from local.idmap where active and created_at < now() - interval '7 days'");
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

// ---------------------------------------------------------------- the program's own updates
const upd = { atStart: false, available: null, ready: null, error: null, checkedAt: null, downloading: false, applying: false };
const appDir = (v) => path.join(APP_ROOT, "app", v);
const safeVer = (v) => /^[0-9A-Za-z][0-9A-Za-z._-]{0,60}$/.test(String(v));

async function checkUpdate() {
  if (!APP_ROOT || !config().deviceKey || upd.downloading) return;
  upd.downloading = true;
  try {
    const info = await cloud("/api/local/app");
    upd.checkedAt = new Date().toISOString();
    upd.error = null;
    if (!safeVer(info.version) || info.version === VERSION) { upd.available = null; upd.ready = null; return; }
    upd.available = info.version;
    const dir = appDir(info.version);
    if (fs.existsSync(path.join(dir, "version.json"))) upd.atStart ||= Date.now() - STARTED < 5 * 60e3;
    else {
      const parts = [];
      for (const u of info.parts) {
        const r = await fetch(u, { signal: AbortSignal.timeout(15 * 60e3) });
        if (!r.ok) throw new Error(`download: HTTP ${r.status}`);
        parts.push(Buffer.from(await r.arrayBuffer()));
      }
      const buf = Buffer.concat(parts);
      if (crypto.createHash("sha256").update(buf).digest("hex") !== info.sha256) throw new Error("download: damaged file");
      const dl = path.join(APP_ROOT, "downloads");
      fs.mkdirSync(dl, { recursive: true });
      const file = path.join(dl, `${info.version}.tar.gz`);
      fs.writeFileSync(file, buf);
      const tmp = `${dir}.tmp`;
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      const t = spawnSync("tar", ["-xzf", file, "-C", tmp], { encoding: "utf8" });
      if (t.status !== 0) throw new Error(`unpack: ${t.stderr || t.error?.message || t.status}`);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(tmp, dir);
      fs.rmSync(file, { force: true });
      log("program update downloaded", info.version);
    }
    upd.ready = info.version;
    // older versions are not needed (keep this one and the new one)
    for (const v of fs.readdirSync(path.join(APP_ROOT, "app"))) if (v !== VERSION && v !== info.version) fs.rmSync(appDir(v), { recursive: true, force: true });
  } catch (e) {
    upd.error = e.code === "device" ? "device" : String(e.message || e).slice(0, 200);
    if (!String(e.message).includes("no_program")) log("program update", upd.error);
  } finally {
    upd.downloading = false;
  }
}

async function applyUpdate() {
  if (!APP_ROOT || !upd.ready) return { error: "no_update" };
  // a sync in progress finishes first (short), instead of turning the button press away
  for (let i = 0; i < 120 && busy && !upd.applying; i++) await new Promise((r) => setTimeout(r, 500));
  if (busy || upd.applying) return { error: "busy" };
  if ((await pending()) > 0) return { error: "waiting_to_send" };
  upd.applying = true;
  try {
    if (Number((await pool.query("select count(*)::int as n from public.profiles")).rows[0].n) > 0) await backup("before-program-update");
    fs.writeFileSync(path.join(APP_ROOT, "current.txt"), upd.ready);
    log("switching the program to", upd.ready);
    setTimeout(() => process.exit(3), 500);
    return { ok: true };
  } catch (e) {
    upd.applying = false;
    return { error: "failed", detail: String(e.message || e) };
  }
}

let lastUpdateCheck = 0;
async function updateTick() {
  if (!APP_ROOT || !online) return;
  if (Date.now() - lastUpdateCheck >= 3600e3) { lastUpdateCheck = Date.now(); await checkUpdate(); }
  if (!upd.ready || upd.applying) return;
  const hour = new Date().getHours();
  // right after the program is opened (if it was already downloaded: nobody is working yet), or at night
  if (upd.atStart || (hour >= 2 && hour < 5)) await applyUpdate();
}

async function tick() {
  await checkOnline();
  const c = config();
  if (online && (await pending()) > 0) {
    const r = await push();
    // what was sent now has its real numbers online: bring them here straight away
    if (r.ok && r.sent > 0 && (await pending()) === 0 && !busy) { await pull(); return; }
  }
  const last = state.lastPullAt ? Date.parse(state.lastPullAt) : 0;
  const due = !state.lastPullAt || Date.now() - last >= (DUE[c.mode] ?? DUE.auto);
  if (online && due && !busy && c.deviceKey) await pull();
  const lastB = state.lastBackupAt ? Date.parse(state.lastBackupAt) : 0;
  if (!busy && state.lastPullAt && Date.now() - lastB >= 24 * 3600e3) await backup("daily").catch((e) => log("backup failed", e.message));
  await updateTick().catch((e) => log("program update", e.message));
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
        return send(200, { online, mode: c.mode, busy, pending: await pending(), review: await review(), lastPullAt: state.lastPullAt, lastPullError: state.lastPullError, lastBackupAt: state.lastBackupAt, backupDir2: c.backupDir2, backups: listBackups(),
          program: { version: VERSION, canUpdate: !!APP_ROOT, available: upd.available, ready: upd.ready, downloading: upd.downloading, error: upd.error, checkedAt: upd.checkedAt } });
      }
      if (req.method === "GET" && req.url === "/review") return send(200, { items: await reviewList() });
      if (req.method !== "POST") return send(404, { error: "not_found" });
      if (req.url === "/review") return send(200, await reviewAct(String(body.uid || ""), body.action === "retry" ? "retry" : "cancel"));
      if (req.url === "/push") return send(200, await push());
      if (req.url === "/update") {
        if (!upd.ready) { lastUpdateCheck = Date.now(); await checkUpdate(); }
        return send(200, upd.ready ? await applyUpdate() : { error: upd.error ? "failed" : "no_update", detail: upd.error ?? undefined });
      }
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
