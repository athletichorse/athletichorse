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

  // ---- the computer: its own database, downloads the data with the key
  execSync(`su postgres -c "dropdb --if-exists portal_local; createdb -O $(echo '${LDB}' | sed -E 's#postgres://([^:]+):.*#\\1#') portal_local"`);
  const env = { ...process.env, DATABASE_URL: LDB, LOCAL_HOME: HOME, LOCAL_PORT: "3205", LOCAL_DB_PORT: "54331", LOCAL_AGENT_PORT: "3999", LOCAL_CLOUD_URL: BASE, LOCAL_DEVICE_KEY: key };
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

  // ---- a change on the computer waits to be sent; the next download does not wipe it
  await p.goto(LOCAL + "/company", { waitUntil: "networkidle" });
  await p.fill("#cr_number", "7000000009");
  await Promise.all([p.waitForURL(/ok=|err=/, { timeout: 20000 }), p.locator("form:has(#cr_number) button[type=submit], form:has(#cr_number) button").first().click()]).catch(() => {});
  ok(psql(LDB, "select count(*) from local.outbox where status = 'pending'") !== "0", "the change on the computer is kept to send later");
  ok(/Waiting to send: \d/.test(await p.locator("[data-testid=local-bar]").innerText()), "the top line shows what waits to be sent");
  await p.goto(LOCAL + "/local", { waitUntil: "networkidle" });
  await Promise.all([p.waitForURL(/ok=|err=/, { timeout: 120000 }), p.getByRole("button", { name: "Update data now" }).click()]).catch(() => {});
  ok(/err=waiting_to_send/.test(p.url()) && psql(LDB, "select cr_number from company") === "7000000009", "data is not downloaded over work not sent yet");

  // ---- restore a backup
  const first = p.locator("[data-testid=local-backups] tbody tr").first();
  await first.locator('input[name="sure"]').check();
  const was = p.url();
  await Promise.all([p.waitForURL((u) => u.href !== was && /ok=restored|err=/.test(u.href), { timeout: 60000 }), first.getByRole("button", { name: "Restore this copy" }).click()]).catch(() => {});
  ok(/ok=restored/.test(p.url()), "a backup can be restored");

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
