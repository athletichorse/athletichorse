// The shop-computer copy (local test databases only, never the live app).
// The online test site (BASE) registers a computer; a second copy of the program runs "on the computer"
// (local/start.mjs: its own database, port 3205) and downloads the data with the computer's key.
// Usage: BASE=http://localhost:3105 DATABASE_URL=<online test db> node scripts/e2e/local.mjs   (owner / owner-password-123)
import { createRequire } from "node:module";
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:3105";
const LOCAL = "http://localhost:3205";
const results = [];
const ok = (cond, msg) => { results.push(`${cond ? "✓" : "✗"} ${msg}`); console.log(`${cond ? "✓" : "✗"} ${msg}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LDB = process.env.DATABASE_URL.replace(/\/[^/]+$/, "/portal_local");
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "local-copy-"));
const APP_ROOT = path.join(HOME, "install"); // like %LOCALAPPDATA%\\ShopProgram on Windows
fs.mkdirSync(path.join(APP_ROOT, "app"), { recursive: true });
const psql = (db, sql) => execSync(`psql -tA "${db}" -c "${sql}"`, { encoding: "utf8" }).trim();
let kid;

async function login(p, base, english = true) {
  await p.goto(base + "/login");
  await p.fill("input[name=username]", "owner"); await p.fill("input[name=password]", "owner-password-123");
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { waitUntil: "commit", timeout: 60000 }), p.locator("form button").last().click()]);
  // (on the computer the language is already English: it came with the data; changing it would be a change to send)
  if (english) await p.goto(base + "/lang?to=en&next=/", { waitUntil: "networkidle" });
}

(async () => {
  const b = await chromium.launch();
  // the online site and the computer copy both live on "localhost": separate browsers, so their logins don't mix
  const online = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  let p = online;
  const errs = []; online.on("pageerror", (e) => errs.push(e.message));

  // ---- online: register the computer, the key is shown once
  await login(p, BASE);
  await p.goto(BASE + "/company/local", { waitUntil: "networkidle" });
  await p.fill("#ld-name", "E2E shop computer");
  await p.click("[data-testid=ld-add]");
  await p.locator("[data-testid=ld-key]").waitFor({ timeout: 20000 }).catch(() => {});
  const key = (await p.locator("[data-testid=ld-key]").innerText().catch(() => "")).trim();
  const address = (await p.locator("[data-testid=ld-address]").innerText().catch(() => "")).trim();
  ok(/^lc_[A-Za-z0-9_-]{30,}$/.test(key) && /^https?:\/\//.test(address), "online: computer registered, its key and the program address shown once");
  await p.reload({ waitUntil: "networkidle" });
  ok(/E2E shop computer/.test(await p.locator("[data-testid=ld-table]").innerText()) && !(await p.locator("[data-testid=ld-key]").count()), "the computer is listed; the key is not shown again");
  const bad = await fetch(BASE + "/api/local/pull", { headers: { authorization: "Bearer lc_wrongwrongwrongwrongwrongwrong123" } });
  ok(bad.status === 401, "a wrong key gets no data");

  // ---- the Windows installer: a small file made in the browser (address + key), which runs the installer from the site
  //      (the key box shows only right after registering: register a second computer for this)
  await p.fill("#ld-name", "E2E installer test");
  await p.click("[data-testid=ld-add]");
  await p.locator("[data-testid=ld-installer]").waitFor({ timeout: 20000 }).catch(() => {});
  const [file] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }).catch(() => null), p.click("[data-testid=ld-installer]").catch(() => {})]);
  const keyB = (await p.locator("[data-testid=ld-key]").innerText().catch(() => "")).trim();
  const cmd = file ? fs.readFileSync(await file.path(), "utf8") : "";
  ok(/\.cmd$/.test(file?.suggestedFilename() ?? "") && cmd.includes(`LC_KEY=${keyB}`) && cmd.includes(`LC_URL=${address}`) && cmd.includes("/api/local/install"), "the Windows installer file has this computer's key and the site address");
  const ps = await fetch(BASE + "/api/local/install").then((r) => r.text());
  const launcher = await fetch(BASE + "/api/local/install?file=start.cmd").then((r) => r.text());
  ok(/initdb\.exe/.test(ps) && /\/api\/local\/app/.test(ps) && !/lc_[A-Za-z0-9_-]{30,}/.test(ps) && /current\.txt/.test(launcher) && /ERRORLEVEL%==3/.test(launcher), "the installer and the launcher are served (no key inside)");
  const noKey = await fetch(BASE + "/api/local/app");
  const noProgram = await fetch(BASE + "/api/local/app", { headers: { authorization: `Bearer ${keyB}` } });
  ok(noKey.status === 401 && noProgram.status === 404, "program download: refused without a key; nothing to download before a build is uploaded");

  // ---- the computer: its own database, downloads the data with the key
  execSync(`su postgres -c "dropdb --if-exists portal_local; createdb -O $(echo '${LDB}' | sed -E 's#postgres://([^:]+):.*#\\1#') portal_local"`);
  const env = { ...process.env, DATABASE_URL: LDB, LOCAL_HOME: HOME, LOCAL_PORT: "3205", LOCAL_DB_PORT: "54331", LOCAL_AGENT_PORT: "3999", LOCAL_CLOUD_URL: BASE, LOCAL_DEVICE_KEY: key, LOCAL_TICK_MS: "3000", LOCAL_APP_ROOT: APP_ROOT };
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete env[k];
  kid = spawn(process.execPath, ["local/start.mjs"], { env, stdio: ["ignore", fs.openSync(path.join(HOME, "start.log"), "a"), fs.openSync(path.join(HOME, "start.log"), "a")] });
  let up = false;
  for (let i = 0; i < 90 && !up; i++) { await sleep(2000); up = await fetch(LOCAL + "/login").then((r) => r.ok).catch(() => false); }
  ok(up, "the program starts on the computer");
  let pulled = false;
  for (let i = 0; i < 60 && !pulled; i++) { await sleep(2000); pulled = Number(psql(LDB, "select count(*) from profiles") || 0) > 0; }
  const cloudItems = psql(process.env.DATABASE_URL, "select count(*) from product_variants");
  ok(pulled && psql(LDB, "select count(*) from product_variants") === cloudItems, `data downloaded to the computer (${cloudItems} items, same as online)`);

  // ---- same login, same pages, the status line
  p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await login(p, LOCAL, false);
  ok(await p.locator("[data-testid=local-online]").isVisible().catch(() => false), "same username and password work on the computer; the top line says online");
  const item = psql(process.env.DATABASE_URL, "select name_en from product_list where active and name_en ~ '^[A-Za-z0-9 ]+$' order by name_en limit 1");
  await p.goto(LOCAL + `/products?q=${encodeURIComponent(item)}`, { waitUntil: "networkidle" });
  ok((await p.locator("main").innerText()).includes(item), `the products page on the computer finds "${item}"`);

  // ---- computer settings: when to download, backups, update now
  await p.click("[data-testid=local-settings-link]");
  await p.waitForURL(/\/local$/, { timeout: 20000 }).catch(() => {});
  await p.click("[data-testid=local-mode-manual]");
  await Promise.all([p.waitForURL(/ok=saved/, { timeout: 20000 }), p.locator("[data-testid=local-mode-form] button").click()]).catch(() => {});
  ok(await p.locator("[data-testid=local-mode-manual]").isChecked(), "download schedule saved (only by hand)");
  const nB = await p.locator("[data-testid=local-backups] tbody tr").count();
  await Promise.all([p.waitForURL(/ok=backup|err=/, { timeout: 60000 }), p.getByRole("button", { name: "Back up now" }).click()]).catch(() => {});
  ok(/ok=backup/.test(p.url()) && (await p.locator("[data-testid=local-backups] tbody tr").count()) === nB + 1, "backup made on the computer");
  await Promise.all([p.waitForURL(/ok=pulled|err=/, { timeout: 120000 }), p.getByRole("button", { name: "Update data now" }).click()]).catch(() => {});
  ok(/ok=pulled/.test(p.url()), "update data now: downloaded again");

  // ---- a change on the computer is sent online by itself, then the data comes back down
  const until = async (fn, ms = 60000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(1500); } return false; };
  await p.goto(LOCAL + "/company", { waitUntil: "networkidle" });
  await p.fill("#cr_number", "7000000009");
  await Promise.all([p.waitForURL(/ok=|err=/, { timeout: 20000 }), p.locator("form:has(#cr_number) button[type=submit], form:has(#cr_number) button").first().click()]).catch(() => {});
  ok(psql(LDB, "select count(*) from local.outbox") !== "0", "the change on the computer is kept to send");
  const sentOk = await until(() => psql(LDB, "select count(*) from local.outbox where status = 'pending'") === "0" && psql(process.env.DATABASE_URL, "select cr_number from company") === "7000000009");
  ok(sentOk, "sent online by itself: the online program has the change");
  ok(await until(() => psql(LDB, "select cr_number from company") === "7000000009" && psql(LDB, "select count(*) from local.idmap") === "0"), "after sending, the data came back down and the change is still there");

  // ---- the server refuses one piece of work → needs review; send again / cancel
  const jwt = JSON.parse(fs.readFileSync(path.join(HOME, "secrets.json"), "utf8")).jwt;
  const svc = JSON.parse(execSync("node scripts/e2e/fake-supabase.mjs --keys", { env: { ...process.env, JWT_SECRET: jwt }, encoding: "utf8" })).service;
  const localWrite = (k) => fetch("http://127.0.0.1:54331/rest/v1/settings", { method: "POST", headers: { apikey: svc, authorization: `Bearer ${svc}`, "content-type": "application/json" }, body: JSON.stringify({ key: k, value: "from the computer" }) });
  psql(process.env.DATABASE_URL, "insert into settings (key, value) values ('e2e_clash_a', '\\\"online\\\"'), ('e2e_clash_b', '\\\"online\\\"') on conflict do nothing");
  await localWrite("e2e_clash_a");
  ok(await until(() => psql(LDB, "select count(*) from local.outbox where status = 'failed'") === "1"), "a piece the server refuses is not lost: it waits for review");
  await p.goto(LOCAL + "/", { waitUntil: "networkidle" });
  await p.click("[data-testid=local-review-link]").catch(() => {});
  await p.waitForURL(/\/local\/review/, { timeout: 20000 }).catch(() => {});
  ok(/settings/.test(await p.locator("[data-testid=review-table]").innerText().catch(() => "")), "the top line links to “Needs review”, which shows what and why");
  psql(process.env.DATABASE_URL, "delete from settings where key = 'e2e_clash_a'");
  await Promise.all([p.waitForURL(/ok=retry/, { timeout: 30000 }), p.getByRole("button", { name: "Send again" }).first().click()]).catch(() => {});
  ok(await until(() => psql(process.env.DATABASE_URL, "select value #>> '{}' from settings where key = 'e2e_clash_a'") === "from the computer"), "send again: done online");
  await localWrite("e2e_clash_b");
  await until(() => psql(LDB, "select count(*) from local.outbox where status = 'failed'") === "1");
  await p.goto(LOCAL + "/local/review", { waitUntil: "networkidle" });
  await p.locator('[data-testid=review-table] input[name="sure"]').first().check().catch(() => {});
  await Promise.all([p.waitForURL(/ok=cancel/, { timeout: 30000 }), p.getByRole("button", { name: "Cancel" }).first().click()]).catch(() => {});
  ok(await p.locator("[data-testid=review-none]").isVisible().catch(() => false) && psql(process.env.DATABASE_URL, "select value #>> '{}' from settings where key = 'e2e_clash_b'") === "online", "cancel: not sent, the online value stays");
  await p.goto(LOCAL + "/local", { waitUntil: "networkidle" });

  // ---- restore a backup
  const first = p.locator("[data-testid=local-backups] tbody tr").first();
  await first.locator('input[name="sure"]').check();
  const was = p.url();
  await Promise.all([p.waitForURL((u) => u.href !== was && /ok=restored|err=/.test(u.href), { timeout: 60000 }), first.getByRole("button", { name: "Restore this copy" }).click()]).catch(() => {});
  ok(/ok=restored/.test(p.url()), "a backup can be restored");

  // ---- the till and stock screens on the computer (the same tests as online, incl. their own no-internet
  //      queues), then everything reaches the online program and both sides match
  if (process.env.SKU) {
    for (const t of ["offline", "offline2", "offline3"]) {
      let out = "";
      try { out = execSync(`node scripts/e2e/${t}.mjs "${process.env.SKU}"`, { env: { ...process.env, BASE: LOCAL, CUSTOMER: "Test Customer" }, encoding: "utf8", timeout: 900000 }); }
      catch (e) { out = String(e.stdout ?? "") + String(e.message ?? ""); }
      ok(!/✗/.test(out), `${t} tests on the computer ${(out.match(/✗.*/g) ?? []).slice(0, 3).join(" | ")}`);
    }
    const same = () => ["invoices", "stock_docs", "quotations"].every((tb) => psql(LDB, `select count(*) from ${tb}`) === psql(process.env.DATABASE_URL, `select count(*) from ${tb}`));
    const synced = await until(() => psql(LDB, "select count(*) from local.outbox where status <> 'sent' and status <> 'cancelled'") === "0" && same(), 120000);
    ok(synced, `sales, returns, slips and stock documents made on the computer all reached the online program (${psql(process.env.DATABASE_URL, "select count(*) from invoices")} invoices on both)`);
  }

  // ---- the program's own update: a new version is uploaded online → "Update the program now" downloads it,
  //      checks it, switches to it and restarts (exit code 3 = the launcher starts the new version)
  {
    const v = "29991231-2359-e2etest";
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "local-program-"));
    fs.mkdirSync(path.join(src, "local"));
    fs.writeFileSync(path.join(src, "version.json"), JSON.stringify({ version: v }));
    fs.writeFileSync(path.join(src, "local", "start.mjs"), "console.log('new version')\n");
    const tgz = path.join(src, "..", `${path.basename(src)}.tar.gz`);
    execSync(`tar -czf "${tgz}" -C "${src}" .`);
    const buf = fs.readFileSync(tgz);
    const store = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "") + "/storage/v1/object/local-app/";
    const h = { authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, apikey: process.env.SUPABASE_SERVICE_ROLE_KEY };
    await fetch(store + `${v}/part-00`, { method: "POST", headers: { ...h, "content-type": "application/octet-stream" }, body: buf });
    await fetch(store + "latest.json", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ version: v, size: buf.length, sha256: (await import("node:crypto")).createHash("sha256").update(buf).digest("hex"), parts: ["part-00"] }) });
    const info = await fetch(BASE + "/api/local/app", { headers: { authorization: `Bearer ${key}` } }).then((r) => r.json()).catch(() => ({}));
    ok(info.version === v && info.parts?.length === 1 && info.tools?.node?.url && info.tools?.pg?.url, "online: the computer is told the new version, with download links and the installer tools");
    const exited = new Promise((r) => kid.once("exit", (code) => r(code)));
    await p.goto(LOCAL + "/local", { waitUntil: "networkidle" });
    ok((await p.locator("[data-testid=local-version]").innerText().catch(() => "")) === "dev", "the settings page shows the program version");
    const was = p.url();
    await Promise.all([p.waitForURL((u) => u.href !== was && /ok=updating|err=/.test(u.href), { timeout: 120000 }), p.getByRole("button", { name: "Update the program now" }).click()]).catch(() => {});
    ok(/ok=updating/.test(p.url()), `update the program now: accepted ${p.url().split("?")[1] ?? ""}`);
    const code = await Promise.race([exited, sleep(30000).then(() => "still running")]);
    const cur = fs.existsSync(path.join(APP_ROOT, "current.txt")) ? fs.readFileSync(path.join(APP_ROOT, "current.txt"), "utf8") : "";
    ok(code === 3 && cur === v && fs.existsSync(path.join(APP_ROOT, "app", v, "local", "start.mjs")) && fs.readdirSync(path.join(HOME, "backups")).some((n) => n.includes("before-program-update")),
      `the new version was downloaded, checked and chosen; a backup was made first; the program restarted for it (exit ${code})`);
    kid = null;
  }

  // ---- online: cancel the computer → its key stops working
  p = online;
  await p.goto(BASE + "/company/local", { waitUntil: "networkidle" });
  const row = p.locator("[data-testid=ld-table] tr", { hasText: "E2E shop computer" }).filter({ has: p.locator('input[name="sure"]') }).first(); // newest first
  await row.locator('input[name="sure"]').check();
  await Promise.all([p.waitForURL(/ok=1/, { timeout: 20000 }), row.getByRole("button", { name: "Cancel computer" }).click()]).catch(() => {});
  const after = await fetch(BASE + "/api/local/pull", { headers: { authorization: `Bearer ${key}` } });
  ok(after.status === 401 && /Cancelled/.test(await p.locator("[data-testid=ld-table]").innerText()), "a cancelled computer gets no more data");

  ok(errs.length === 0, `no page errors ${errs.slice(0, 3).join(" | ")}`);
  await b.close();
})().catch((e) => ok(false, "crashed: " + e.message.split("\n")[0])).finally(() => {
  if (kid) kid.kill("SIGTERM"); // stops the computer copy's database service, sync program and program
  const badN = results.filter((r) => r.startsWith("✗")).length;
  console.log(`\n${badN} problems`);
  setTimeout(() => process.exit(badN ? 1 : 0), 1500);
});
