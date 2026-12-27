#!/usr/bin/env node
/**
 * DEV/TEST ONLY — drives the real app in a browser: every page, every internal link,
 * and every working button/form, on desktop and phone, in English and Arabic.
 * Needs: app running at BASE (against scripts/e2e/fake-supabase.mjs), a fresh database.
 * Usage: BASE=http://localhost:3105 OUT=/tmp/shots XLSX=/path/products.xlsx node scripts/e2e/crawl.mjs
 */
import { createRequire } from "node:module";
// Playwright is pre-installed globally on the test machine (require resolves it; ESM import does not).
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";

const BASE = process.env.BASE || "http://localhost:3105";
const OUT = process.env.OUT || "/tmp/e2e-shots";
const SETUP_SECRET = process.env.SETUP_SECRET || "e2e-setup-secret-123";
fs.mkdirSync(OUT, { recursive: true });

const problems = [];
const passed = [];
const fail = (where, what) => { problems.push(`${where}: ${what}`); console.log(`  ✗ ${where}: ${what}`); };
const ok = (what) => { passed.push(what); console.log(`  ✓ ${what}`); };

function watch(page, label) {
  page.on("pageerror", (e) => fail(label(), `JS error: ${e.message}`));
  page.on("console", (m) => {
    // Product photos come from cdn.shopify.com, which the test machine cannot reach (fine on real devices).
    if (m.type() === "error" && !/favicon|Download the React DevTools|net::ERR_ABORTED|ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/.test(m.text())) fail(label(), `console: ${m.text().slice(0, 200)}`);
  });
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin === BASE && r.status() >= 500) fail(label(), `HTTP ${r.status()} ${u.pathname}`);
  });
}

async function checkPage(page, path, label) {
  const res = await page.goto(BASE + path, { waitUntil: "networkidle" });
  const status = res?.status() ?? 0;
  if (status >= 400) fail(label, `${path} → HTTP ${status}`);
  const text = await page.locator("body").innerText();
  if (/Application error|couldn.t load|Unhandled Runtime Error|Internal Server Error/i.test(text)) fail(label, `${path} shows an error page`);
  const vw = page.viewportSize().width;
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > vw + 1) fail(label, `${path} is wider than the screen (${sw}px > ${vw}px)`);
  return { status, text };
}

const browser = await chromium.launch();
const ROUTES = ["/", "/products", "/products/new", "/products/groups", "/products/levels", "/staff", "/locations", "/company", "/company/backup", "/company/local", "/permissions", "/upload", "/pos", "/stock", "/stock/new?kind=receipt", "/stock/new?kind=transfer", "/stock/new?kind=count", "/sales", "/sales/reports", "/sales/reports/sales", "/sales/reports/analysis", "/sales/reports/invoices", "/sales/reports/treasury", "/sales/reports/b2b", "/sales/reports/purchases", "/sales/orders", "/sales/collections", "/sales/b2b", "/sales/b2b/new", "/purchasing", "/purchasing/new", "/purchasing/suppliers", "/purchasing/china", "/purchasing/china/new", "/purchasing/expenses", "/purchasing/expenses/plan", "/purchasing/accounts", "/sales/reports/finance", "/marketing", "/marketing/campaigns", "/sales?tab=returns", "/sales?tab=website", "/sales?tab=quotes", "/pos/shifts", "/pos/day", "/pos/cash-sheet", "/pos/cash-sheet/month", "/pos/expense-types", "/stock/docs", "/stock/count", "/stock/requests", "/stock/requests/quick", "/stock/shortages", "/stock/condition", "/stock/condition/report", "/stock/defects", "/stock/map", "/more", "/products/labels", "/products/web-offers", "/staff/employees", "/staff/attendance", "/staff/attendance/day", "/staff/breaks", "/staff/evaluations", "/staff/payroll", "/staff/commission", "/staff/advances", "/audit/hours", "/audit/devices", "/customers", "/stock-log", "/audit"];

// ---------------------------------------------------------------- 1. setup + flows (desktop, English)
console.log("\n== Setup and main flows (desktop, English)");
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
let where = "setup";
watch(page, () => where);

await page.goto(BASE + "/login");
if ((await page.locator("html").getAttribute("lang")) !== "en") fail("login", "default language is not English");
else ok("login page opens in English");

await page.goto(BASE + "/setup");
await page.fill('input[name="secret"]', SETUP_SECRET);
await page.fill('input[name="username"]', "Owner"); // capital on purpose: must be accepted
await page.fill('input[name="full_name"]', "Alhisan Alriyadi");
await page.fill('input[name="password"]', "owner-password-123");
await page.fill('input[name="pin"]', "2580");
await Promise.all([page.waitForURL(BASE + "/", { waitUntil: "commit", timeout: 30000 }), page.click('form:has(input[name="secret"]) button')]);
ok("first owner created via /setup (username with a capital letter)");

where = "home";
const home = await checkPage(page, "/", "home");
for (const s of ["Branches", "Warehouses", "Active staff", "Products", "Missing SKU", "Website stock from", "All locations"]) {
  if (!home.text.includes(s)) fail("home", `missing "${s}"`);
}
ok("owner dashboard shows the overview tiles");

// every internal link on every page answers (no 404/500)
where = "links";
const seen = new Set();
for (const r of ROUTES) {
  await page.goto(BASE + r, { waitUntil: "networkidle" });
  const hrefs = await page.$$eval("a[href^='/']:not([download])", (as) => as.map((a) => a.getAttribute("href")));
  // /lang links change this browser's language; they are tested separately below.
  for (const h of hrefs) if (!h.startsWith("/lang")) seen.add(h.split("#")[0]);
}
for (const h of seen) {
  const res = await page.request.get(BASE + h, { maxRedirects: 0 });
  if (res.status() >= 400) fail("links", `${h} → HTTP ${res.status()}`);
}
ok(`${seen.size} internal links all answer`);

// home shortcuts go somewhere real (not "Coming soon")
where = "shortcuts";
await page.goto(BASE + "/");
const shortcutHrefs = await page.$$eval("h2 + div a", (as) => as.map((a) => a.getAttribute("href")));
for (const h of shortcutHrefs) {
  await page.goto(BASE + h, { waitUntil: "networkidle" });
  if ((await page.locator("text=Coming soon").count()) > 0) fail("shortcuts", `${h} is a "Coming soon" page`);
}
ok(`${shortcutHrefs.length} home shortcuts open working pages`);

// print / export menu
where = "print menu";
await page.goto(BASE + "/locations");
await page.click("text=Print / Export");
for (const s of ["80 mm receipt", "Print A4", "Excel", "PDF"]) if (!(await page.locator(`text=${s}`).first().isVisible())) fail("print menu", `"${s}" not shown`);
const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 10000 }).catch(() => null), page.click("text=Excel")]);
if (!dl) fail("print menu", "Excel export did not download a file");
else ok("print/export menu opens and Excel export downloads");

// company details
where = "company";
await page.goto(BASE + "/company");
await page.fill('input[name="legal_name_en"]', "Alhisan Alriyadi Trading");
await page.fill('input[name="legal_name_ar"]', "شركة الحصان الرياضي للتجارة");
await page.fill('input[name="vat_number"]', "310122393500003");
await page.fill('input[name="cr_number"]', "1010123456");
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
ok("company details save");
await page.fill('input[name="vat_number"]', "123");
await Promise.all([page.waitForURL(/err=vat/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
if ((await page.locator(".alert-err").count()) === 0) fail("company", "bad VAT number shows no error");
else ok("bad VAT number is rejected with a message");
await page.fill('input[name="vat_number"]', "310122393500003");
await page.selectOption('select[name="website_stock_location"]', { label: "Jeddah Branch" });
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
ok("website stock location saved as Jeddah Branch");

// locations: add + edit
where = "locations";
await page.goto(BASE + "/locations");
const addForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await addForm.locator('input[name="code"]').fill("BR03");
await addForm.locator('select[name="kind"]').selectOption("branch");
await addForm.locator('input[name="name_en"]').fill("Dammam Branch");
await addForm.locator('input[name="name_ar"]').fill("فرع الدمام");
await addForm.locator('input[name="uses_pos"]').check();
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), addForm.locator('button:text-is("Add")').click()]);
if (!(await page.locator("text=Dammam Branch").first().isVisible())) fail("locations", "new branch not listed");
else ok("add a branch");
{
  // sales points (not branches): Bulky and the sports event, each with its own till
  const list = await page.locator("main").innerText();
  if (!/Bulky/.test(list) || !/Sports event \(Abdallah\)/.test(list) || !/Sales point/.test(list)) fail("locations", "sales points Bulky / Sports event (Abdallah) not listed as 'Sales point'");
  else ok("sales points listed: Bulky, Sports event (Abdallah)");
}
await page.locator("summary", { hasText: "Main Warehouse" }).click();
const editWh = page.locator("details", { has: page.locator("summary", { hasText: "Main Warehouse" }) });
await editWh.locator('input[name="address_en"]').fill("Riyadh, Al Sulay");
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), editWh.locator('button:text-is("Save")').click()]);
ok("edit a warehouse");

// staff: add a cashier who works at Riyadh + Main Warehouse
where = "staff";
await page.goto(BASE + "/staff");
const sForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await sForm.locator('input[name="username"]').fill("Cashier1");
await sForm.locator('input[name="full_name"]').fill("Test Cashier");
await sForm.locator('select[name="role"]').selectOption("cashier");
await sForm.locator('select[name="branch_id"]').selectOption({ label: "Riyadh Branch" });
await sForm.locator('input[name="phone"]').fill("0501234567");
await sForm.locator('input[name="password"]').fill("cashier-pass-1");
await sForm.locator('input[name="pin"]').fill("1234");
await sForm.locator("label", { hasText: "Main Warehouse" }).locator("input").check();
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), sForm.locator('button:text-is("Add")').click()]);
if (page.url().includes("err=")) fail("staff", `add staff failed: ${decodeURIComponent(page.url().split("err=")[1])}`);
else {
  const row = await page.locator("tr", { hasText: "Test Cashier" }).innerText();
  if (!/Riyadh Branch/.test(row) || !/Main Warehouse/.test(row) || !/\+966501234567/.test(row)) fail("staff", `row looks wrong: ${row.replace(/\s+/g, " ")}`);
  else ok("add staff with two locations and a normalised mobile number");
}
await page.goto(BASE + "/staff"); // clean URL so we really wait for the next save
await page.locator("summary", { hasText: "Test Cashier" }).click();
const editS = page.locator("details", { has: page.locator("summary", { hasText: "Test Cashier" }) });
await editS.locator('input[name="all_locations"]').check();
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), editS.locator('button:text-is("Save")').click()]);
if ((await page.locator("tr", { hasText: "Test Cashier" }).innerText()).includes("All locations")) ok("edit staff → All locations");
else fail("staff", "All locations not saved");

// permissions: role + person
where = "permissions";
await page.goto(BASE + "/permissions?role=cashier");
await page.selectOption('select[name="p:pos.discount"]', "1");
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
if ((await page.locator('select[name="p:pos.discount"]').inputValue()) !== "1") fail("permissions", "role override not saved");
else ok("role permission override saves");
await page.goto(BASE + "/permissions?tab=user");
await page.locator("a", { hasText: "Test Cashier" }).click();
await page.selectOption('select[name="p:stock.view"]', "1");
await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
ok("person permission override saves");

// products: website sync (real athletic-horse.com)
where = "products sync";
await page.goto(BASE + "/products");
await page.click("text=Sync with website now");
await page.waitForSelector("text=Synced", { timeout: 180000 }).catch(() => fail("products sync", "did not finish within 3 minutes"));
const syncTxt = await page.locator("body").innerText();
if (/Sync failed/.test(syncTxt)) fail("products sync", "sync failed: " + syncTxt.match(/Sync failed[\s\S]{0,200}/)?.[0]);
const count = Number((syncTxt.match(/(\d[\d,]*) products/i)?.[1] || "0").replace(/,/g, ""));
if (count < 300) fail("products sync", `only ${count} products after sync`);
else ok(`website sync imported ${count} products from athletic-horse.com`);
await page.goto(BASE + "/");
await page.waitForFunction(() => document.body.innerText.includes("Synced"), null, { timeout: 15000 }).catch(() => {}); // streamed after the loading screen
if (!(await page.locator("body").innerText()).includes("Synced")) fail("home", "last sync status not shown on home");

// product edit
where = "product edit";
await page.goto(BASE + "/products?f=missing");
await page.locator("tbody a").first().click();
await page.waitForLoadState("networkidle");
const editUrl = page.url().split("?")[0];
await page.fill('input[name="name_ar"]', "منتج تجريبي");
const firstSku = page.locator('input[name^="sku:"]').first();
await firstSku.fill("E2E-SKU-001");
await page.locator('input[name^="cost:"]').first().fill("12.5");
// storage & buying: place in the store, pieces per carton, carton CBM, China price
await page.fill("#lg-bin", "A-03-2");
await page.fill("#lg-upc", "10");
await page.fill("#lg-cbm", "0.05");
await page.fill("#lg-cp", "18");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), page.click("text=Save changes")]);
if (page.url().includes("err=")) fail("product edit", decodeURIComponent(page.url().split("err=")[1]));
// saved → back on the list it was opened from; open the item again to see what was saved
await page.waitForURL((u) => u.pathname === "/products", { timeout: 20000 }).catch(() => {});
if (!page.url().includes("err=")) await page.goto(editUrl, { waitUntil: "networkidle" });
if (page.url().includes("err=")) {}
else if ((await page.locator('input[name^="sku:"]').first().inputValue()) !== "E2E-SKU-001") fail("product edit", "SKU not saved");
else if ((await page.inputValue("#lg-bin")) !== "A-03-2" || (await page.inputValue("#lg-upc")) !== "10" || (await page.inputValue("#lg-cbm")) !== "0.05" || (await page.inputValue("#lg-cp")) !== "18") fail("product edit", "storage & buying fields not saved");
else ok("edit a website product: Arabic name, SKU, cost, shelf A-03-2, 10 per carton, 0.05 CBM, China price 18");

// new product + groups
where = "new product";
await page.goto(BASE + "/products/new");
await page.fill('input[name="name_en"]', "Test Jump Rope");
await page.fill('input[name="name_ar"]', "حبل قفز تجريبي");
await page.fill('input[name="sku"]', "E2E-ROPE-1");
await page.fill('input[name="price"]', "35");
await page.fill('input[name="cost"]', "12");
await Promise.all([page.waitForURL(/\/products\/[0-9a-f-]{36}\?ok=1/), page.click('button:text-is("Save item")')]);
ok("create a new product");
const ropeUrl = page.url().split("?")[0];

// price levels: add "VIP", give the rope a VIP price of 30
where = "price levels";
await page.goto(BASE + "/products/levels");
const lvForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') });
await lvForm.locator('input[name="name_en"]').fill("VIP");
await lvForm.locator('input[name="name_ar"]').fill("كبار العملاء");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), lvForm.locator('button:text-is("Add")').click()]);
if (page.url().includes("err=")) fail("price levels", decodeURIComponent(page.url().split("err=")[1]));
else if (!(await page.locator('input[name="name_en"][value="VIP"]').count())) fail("price levels", "VIP not listed");
else ok("add a price level (VIP); Wholesale is there from the start");
// a second level priced by %: 10% off the sale price for every item
await lvForm.locator('input[name="name_en"]').fill("Staff price");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), lvForm.locator('button:text-is("Add")').click()]);
{
  const lp = page.locator("[data-testid=level-percent]");
  await lp.locator("#lp-level").selectOption({ label: "Staff price" });
  await lp.locator("#lp-pct").fill("10");
  await Promise.all([page.waitForURL(/filled=|err=/, { timeout: 30000 }), lp.locator("button").click()]);
  const n = Number((page.url().match(/filled=(\d+)/) ?? [])[1] ?? 0);
  if (!(n > 0)) fail("price levels", `work out prices by %: ${page.url()}`);
  else ok(`price level worked out by %: 10% off the sale price for ${n} items`);
}
await page.goto(ropeUrl);
const vipBox = page.locator("[data-testid=level-prices] input").first();
await vipBox.fill("32");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), page.click("text=Save changes")]);
if (page.url().includes("err=")) fail("price levels", decodeURIComponent(page.url().split("err=")[1]));
else if ((await page.locator("[data-testid=level-prices] input").first().inputValue()) !== "32.00") fail("price levels", "VIP price not saved");
else ok("item price for the VIP level saved on the product page (32.00 instead of 35.00)");
// prices file with a column for the level: "سعر VIP" 32 → 30
{
  const csv = `${OUT}/prices-levels.csv`;
  fs.writeFileSync(csv, "Barcode,سعر VIP,رصيد Jeddah Branch\nE2E-ROPE-1,30,5\n");
  await page.goto(BASE + "/upload", { waitUntil: "networkidle" });
  if (!/VIP/.test(await page.locator("[data-testid=level-columns]").innerText().catch(() => ""))) fail("price levels", "prices file does not mention the VIP column");
  await page.locator("#prices input[type=file]").setInputFiles(csv);
  await page.locator("#prices table tbody tr").first().waitFor({ timeout: 20000 }).catch(() => {});
  const prev = await page.locator("#prices table").innerText().catch(() => "");
  if (!/VIP/.test(prev) || !/32\.00/.test(prev) || !/30\.00/.test(prev)) fail("price levels", `file preview: ${prev.replace(/\s+/g, " ").slice(0, 200)}`);
  await page.locator("#prices button.btn-primary").click();
  await page.locator("#prices .alert-ok, #prices .alert-err").first().waitFor({ timeout: 20000 }).catch(() => {});
  const res = await page.locator("#prices .alert-ok, #prices .alert-err").first().innerText().catch(() => "");
  await page.goto(ropeUrl);
  if ((await page.locator("[data-testid=level-prices] input").first().inputValue()) !== "30.00") fail("price levels", `prices file did not set the VIP price (${res})`);
  else ok("prices file: a column per level (\"سعر VIP\") — preview 32.00 → 30.00, saved");
  if (!/Counts posted: Jeddah Branch CT-\d{5}/.test(res) || !/Quantity in Jeddah Branch/.test(prev)) fail("prices file", `store column: ${res} | ${prev.replace(/\s+/g, " ").slice(0, 160)}`);
  else ok("prices file: a column per store (\"رصيد Jeddah Branch\" = 5) — previewed, saved as a count");
  // the owner's old-system sheet as it is: adds missing items; an item without a price is not for sale until re-uploaded with one
  const egy = `${OUT}/egypt-sheet.csv`;
  const upload = async (rowsCsv) => {
    fs.writeFileSync(egy, "كود الصنف,الباركود / الرقم البديل,الصنف,وحدة اساسية,المجموعة,سعر الشراء,اخر س شراء,سعر البيع,الرصيد,حالة الضريبه\n" + rowsCsv);
    await page.goto(BASE + "/upload", { waitUntil: "networkidle" });
    await page.locator("#prices input[type=file]").setInputFiles(egy);
    await page.locator("#prices [data-testid=qty-store] select, #prices table").first().waitFor({ timeout: 20000 }).catch(() => {});
  };
  await upload("9001,E2E-NEW-1,صنف تجريبي بدون سعر,قطعة,أدوات,10,0,,0,غير خاضع للضريبه\n9002,E2E-NEW-2,صنف تجريبي بسعر,قطعة,أدوات,15,0,25,4,غير خاضع للضريبه\n");
  if (!(await page.locator("#prices [data-testid=add-missing] input").isChecked().catch(() => false))) fail("prices file", "add missing items option not shown");
  await page.locator("#prices [data-testid=qty-store] select").selectOption({ label: "Jeddah Branch" });
  await page.waitForTimeout(800);
  await page.locator("#prices button.btn-primary").click();
  await page.locator("#prices .alert-ok, #prices .alert-err").first().waitFor({ timeout: 30000 }).catch(() => {});
  const r1 = await page.locator("#prices .alert-ok, #prices .alert-err").first().innerText().catch(() => "");
  if (!/Items added: 2/.test(r1) || !/Jeddah Branch CT-\d{5}/.test(r1)) fail("prices file", `old-system sheet, first upload: ${r1}`);
  else ok("old-system sheet as it is: 2 missing items added (barcode column used), quantity column put in the chosen store");
  await upload("9001,E2E-NEW-1,صنف تجريبي بدون سعر,قطعة,أدوات,10,0,12,0,غير خاضع للضريبه\n");
  await page.locator("#prices button.btn-primary").click();
  await page.locator("#prices .alert-ok, #prices .alert-err").first().waitFor({ timeout: 30000 }).catch(() => {});
  const r2 = await page.locator("#prices .alert-ok, #prices .alert-err").first().innerText().catch(() => "");
  if (!/Put on sale \(got a price\): 1/.test(r2)) fail("prices file", `re-upload with a price: ${r2}`);
  else ok("same sheet re-uploaded with a price: the item is put on sale");
  // the form to fill in: download it with every item, upload it straight back → understood, nothing to change
  await page.goto(BASE + "/upload", { waitUntil: "networkidle" });
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.locator('[data-testid=price-form-downloads] a').first().click()]);
  const form = `${OUT}/prices-form.xlsx`;
  await dl.saveAs(form);
  if (!/^prices-and-stock-\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename())) fail("prices file", `form name: ${dl.suggestedFilename()}`);
  await page.locator("#prices input[type=file]").setInputFiles(form);
  await page.waitForSelector("#prices >> text=/Nothing to change|SKUs not found|rows/", { timeout: 30000 }).catch(() => {});
  const back = await page.locator("#prices").innerText();
  if (!/Nothing to change/.test(back) || /SKUs not found/.test(back) || /No SKU/.test(back)) fail("prices file", `downloaded form uploaded back: ${back.replace(/\s+/g, " ").slice(0, 260)}`);
  else ok("download the form with all items, upload it back: every column understood, nothing changes");
}
where = "groups";
await page.goto(BASE + "/products/groups");
const gForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') });
await gForm.locator('input[name="name_en"]').fill("Jump Ropes");
await gForm.locator('input[name="name_ar"]').fill("حبال القفز");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit", timeout: 30000 }), gForm.locator('button:text-is("Add")').click()]);
if (page.url().includes("err=")) fail("groups", decodeURIComponent(page.url().split("err=")[1]));
else ok("add a product group");
// new item with colours × sizes, a new type typed by hand, wholesale + offer price
where = "new item with colours and sizes";
await page.goto(BASE + "/products/new");
const np = page.locator("[data-testid=new-product]");
await np.locator("#np-sku").fill("E2E-SHIRT");
await np.locator("#np-group").selectOption({ label: "Jump Ropes" });
await np.locator("#np-type").fill("Speed ropes");
await np.locator("#np-ar").fill("حبل سرعة تجريبي");
await np.locator("#np-en").fill("Test Speed Rope");
await np.locator("#np-supplier").fill("E2E Supplier");
await np.locator("#np-factory").fill("E2E Factory");
await np.locator("#np-price").fill("50");
await np.locator("#np-wh").fill("40");
await np.locator("#np-reorder").fill("2");
await np.locator("#np-offer").fill("45");
await np.locator("#np-from").fill("2026-01-01");
await np.locator("#np-to").fill("2099-12-31");
await np.locator("#np-colours").fill("Red، Blue");
await np.locator("#np-sizes").fill("S, M");
await Promise.all([page.waitForURL(/\/products\/[0-9a-f-]{36}\?ok=1|err=/), page.click('button:text-is("Save item")')]);
if (page.url().includes("err=")) fail("new item", decodeURIComponent(page.url().split("err=")[1]));
else {
  const skus = await page.locator('input[name^="sku:"]').evaluateAll((els) => els.map((e) => e.value));
  if (skus.join(",") !== "E2E-SHIRT-01,E2E-SHIRT-02,E2E-SHIRT-03,E2E-SHIRT-04") fail("new item", `colours × sizes: ${skus.join(",")}`);
  else ok("new item: 2 colours × 2 sizes → 4 items with barcodes -01 … -04");
  const wh = await page.locator('input[name^="wholesale:"]').first().inputValue();
  const offer = await page.locator('input[name^="sale:"]').first().inputValue();
  if ((await page.locator("#np-supplier").inputValue()) !== "E2E Supplier" || (await page.locator("#np-factory").inputValue()) !== "E2E Factory") fail("new item", "supplier / factory not saved");
  else ok("new item: supplier name and factory name saved (shown on the item page)");
  if (Number(wh) !== 40 || Number(offer) !== 45) fail("new item", `wholesale ${wh}, offer ${offer}`); else ok("new item: wholesale price and offer price saved");
  await page.goto(BASE + "/products/groups");
  if (!(await page.locator('input[name="name_en"][value="Speed ropes"]').count())) fail("new item", "the new type was not added to the list"); else ok("a type typed by hand is added to the groups list");
}

// upload file
where = "upload";
if (process.env.XLSX) {
  await page.goto(BASE + "/upload");
  await page.setInputFiles('input[type="file"]', process.env.XLSX);
  await page.waitForSelector("text=File summary", { timeout: 60000 });
  await page.click('button:text-is("Import products")');
  await page.waitForSelector("text=Import finished", { timeout: 300000 }).catch(() => fail("upload", "import did not finish"));
  const t = await page.locator("body").innerText();
  if (/Import stopped/.test(t)) fail("upload", t.match(/Import stopped[^\n]*/)?.[0]);
  else if (/Import finished/.test(t)) ok("Excel upload: " + (t.match(/New products\s*\n?\s*(\d+)/)?.[0] || "").replace(/\s+/g, " "));
}


// ---------------------------------------------------------------- stock
async function stockDoc(pg, kind, sku, qty, { to, mgr, reason } = {}) {
  await pg.goto(BASE + `/stock/new?kind=${kind}`, { waitUntil: "networkidle" });
  if (to) await pg.locator("select").nth(1).selectOption({ label: to });
  if (kind === "write_off") await pg.locator("select").nth(1).selectOption(reason ?? "damaged");
  const box = pg.locator('input[placeholder*="SKU"]').first();
  await box.fill(sku);
  await box.press("Enter");
  await pg.waitForSelector("table tbody tr", { timeout: 15000 });
  await pg.locator("table tbody tr input").first().fill(String(qty));
  if (mgr) {
    await pg.locator('input[autocapitalize="none"]').last().fill(mgr.u);
    await pg.locator('input[type="password"]').last().fill(mgr.p);
  }
  await pg.click(kind === "transfer" ? 'button:text-is("Send transfer")' : 'button:text-is("Post")');
  await pg.waitForSelector(".alert-ok, .alert-err", { timeout: 20000 });
  return (await pg.locator(".alert-ok, .alert-err").first().innerText()).trim();
}
where = "stock";
const m1 = await stockDoc(page, "receipt", "E2E-ROPE-1", 10);
if (!/Posted/.test(m1)) fail("stock", `receipt: ${m1}`); else ok("stock receipt (scan by SKU) posts");
const m2 = await stockDoc(page, "transfer", "E2E-ROPE-1", 4, { to: "Jeddah Branch" });
if (!/Posted/.test(m2)) fail("stock", `transfer: ${m2}`); else ok("stock transfer to Jeddah sent (in transit)");
// Jeddah receives it: all 4 arrived
const trNo = (m2.match(/TR-\d{5}/) ?? [])[0];
if (!trNo) fail("stock", `transfer number should look like TR-00012: ${m2}`);
// stock movements page: new-document buttons, filters, the transfer with its prefix and "on the way"
await page.goto(BASE + "/stock/docs", { waitUntil: "networkidle" });
const mvBtns = await page.locator("[data-testid=moves-actions]").innerText();
for (const w of ["New transfer", "New transfer request", "New goods received", "New issue", "Count"]) if (!mvBtns.includes(w)) fail("stock", `stock movements: button "${w}" missing`);
await page.click('[data-testid=moves-filters] a:text-is("Incoming to me")');
await page.waitForURL(/incoming=1/);
const inc = await page.locator("main table").innerText();
if (!inc.includes(trNo) || !/On the way: waiting to be received/.test(inc)) fail("stock", `incoming to me: ${inc.slice(0, 200)}`);
else ok(`stock movements: buttons, filters; incoming transfer ${trNo} shows "on the way"`);
await page.locator(`a:has-text("${trNo}")`).first().click();
await page.waitForSelector("[data-testid=receive]", { timeout: 15000 });
await page.click('button:text-is("Receive transfer")');
await page.waitForFunction(() => document.body.innerText.includes("Received"), null, { timeout: 20000 });
ok("transfer received at Jeddah");
// A5 carton sheets for the received transfer: one per carton, with barcode, pieces, branch
await page.click("[data-testid=open-cartons]");
await page.waitForSelector("[data-testid=carton-table]", { timeout: 15000 }).catch(() => {});
{
  const n = Number(await page.locator("[data-testid=carton-count]").innerText().catch(() => "0"));
  const pv = page.frameLocator("[data-testid=carton-preview]");
  const hasBar = (await pv.locator(".bc svg").count().catch(() => 0)) > 0;
  const pvText = await pv.locator("body").innerText().catch(() => "");
  const per = page.locator("[data-testid=carton-per-0]");
  const q = Number(await page.locator("[data-testid=carton-table] tbody tr").first().locator("td").nth(1).innerText().catch(() => "0"));
  await per.fill("1");
  const n1 = Number(await page.locator("[data-testid=carton-count]").innerText().catch(() => "0"));
  if (!(n >= 1) || !hasBar || !/Pieces in this carton/.test(pvText) || !/Branch/.test(pvText) || n1 < q) fail("cartons", `carton sheets: count ${n}, barcode ${hasBar}, 1 per carton → ${n1} (qty ${q}), preview ${pvText.slice(0, 160)}`);
  else ok(`A5 carton sheets for the transfer: ${n} sheet(s) with barcode, pieces, branch; 1 piece per carton → ${n1} sheets`);
}
// search by columns on the Stores lists: stock movements, number starts with "TR-"
await page.goto(BASE + "/stock/docs", { waitUntil: "networkidle" });
await page.click("[data-testid=column-filter-open]");
const cf = page.locator("[data-testid=column-filter]");
await cf.locator('select[aria-label="No. · Match"]').selectOption("starts");
await cf.locator('input[aria-label="No."]').fill("TR-");
await page.waitForSelector("[data-testid=column-filter-count]", { timeout: 10000 }).catch(() => {});
const visibleNos = await page.locator("main table tbody tr:visible td:first-child").evaluateAll((tds) => tds.map((td) => td.innerText.trim().slice(0, 8)));
if (!visibleNos.length || visibleNos.some((x) => !x.startsWith("TR-"))) fail("stock", `column filter on movements: ${visibleNos.join(" | ")}`);
else ok(`search by columns on stock movements: only TR- rows (${visibleNos.length})`);
// stock by store: the item finder in look-up mode (no "Add")
await page.goto(BASE + "/stock", { waitUntil: "networkidle" });
await page.click("[data-testid=column-search-open]");
const sf = page.locator("[data-testid=column-search]");
await sf.locator('input[aria-label="Code"]').fill("E2E-ROPE");
await page.waitForFunction(() => /E2E-ROPE-1/.test(document.querySelector("[data-testid=column-search] tbody")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
if (!/E2E-ROPE-1/.test(await sf.innerText()) || (await sf.locator('button:text-is("Add")').count())) fail("stock", "stock by store: item finder (look-up) did not work");
else ok("stock by store: search by columns finds the item with its stock here (look-up only)");
await sf.locator('input[aria-label="Code"]').fill("");
await sf.locator('input[aria-label="Supplier"]').fill("E2E Supp");
await page.waitForFunction(() => /E2E-SHIRT-0\d/.test(document.querySelector("[data-testid=column-search] tbody")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
const bySup = await sf.locator("tbody").innerText().catch(() => "");
if (!/E2E-SHIRT-01/.test(bySup) || !/E2E Factory/.test(bySup)) fail("stock", `search by supplier: ${bySup.slice(0, 200)}`);
else ok("item finder: search by supplier name finds its items (with the factory shown)");
const m3 = await stockDoc(page, "write_off", "E2E-ROPE-1", 1);
if (!/Posted/.test(m3)) fail("stock", `write-off: ${m3}`); else ok("write-off posts");
const m4 = await stockDoc(page, "count", "E2E-ROPE-1", 7);
if (!/Posted/.test(m4)) fail("stock", `count: ${m4}`); else ok("stock count posts");
await page.goto(BASE + "/stock?q=e2e-rope", { waitUntil: "networkidle" });
const stockTxt = await page.locator("table").first().innerText();
if (!/Riyadh Branch[\s\S]*7|7[\s\S]*Riyadh/i.test(stockTxt) || !/Jeddah Branch/i.test(stockTxt)) fail("stock", `levels look wrong: ${stockTxt.replace(/\s+/g, " ").slice(0, 200)}`);
else ok("stock levels: Riyadh 7 after count, Jeddah holds the transfer");
{
  // all stores side by side: one column per store, tick stores to total, all items on one page
  const head = await page.locator("[data-testid=stock-grid] thead").innerText();
  const row = (await page.locator("[data-testid=stock-grid] tbody tr").filter({ hasText: "E2E-ROPE-1" }).first().innerText()).replace(/\s+/g, " ");
  if (!/Riyadh Branch/i.test(head) || !/Jeddah Branch/i.test(head) || !/Total/i.test(head)) fail("stock", `grid columns: ${head.replace(/\s+/g, " ")}`);
  // one branch picked → only its column; a search under the code column narrows the rows
  await page.selectOption("[data-testid=store-select]", { label: "Riyadh Branch" });
  await page.locator('[data-testid=grid-filters] input[aria-label="Code"]').fill("E2E-ROPE");
  await Promise.all([page.waitForURL(/f_code=E2E-ROPE/, { timeout: 15000 }), page.locator('[data-testid=grid-filters] input[aria-label="Code"]').press("Enter")]);
  const head2 = await page.locator("[data-testid=stock-grid] thead").innerText();
  const row2 = (await page.locator("[data-testid=stock-grid] tbody tr").filter({ hasText: "E2E-ROPE-1" }).first().locator("td").allInnerTexts()).join(" ").replace(/\s+/g, " ");
  const rowsN = await page.locator("[data-testid=stock-grid] tbody tr").count();
  if (/Jeddah Branch/i.test(head2) || !/\b7 7\b/.test(row2) || rowsN !== 1) fail("stock", `grid: only Riyadh + code search → ${head2.replace(/\s+/g, " ")} | ${row2} | rows ${rowsN} (before: ${row})`);
  else ok("stock balances: all stores side by side; Riyadh only + code search shows one row, Riyadh 7 = total 7");
  // items without stock and the cost column (owner sees cost)
  await page.goto(BASE + "/stock?zero=1&cost=1&count=1", { waitUntil: "networkidle" });
  const head3 = await page.locator("[data-testid=stock-grid] thead tr").first().innerText();
  if (!/Cost price/i.test(head3) || !/Count/i.test(head3)) fail("stock", `grid: cost / count columns: ${head3.replace(/\s+/g, " ")}`);
  else ok("stock balances: cost price and count columns show when ticked");
  await page.click("[data-testid=stock-grid-all]");
  await page.waitForURL(/all=1/, { timeout: 15000 }).catch(() => {});
  if (!page.url().includes("all=1") || !(await page.locator("[data-testid=stock-grid] tbody tr").count())) fail("stock", "grid: all items on one page did not open");
  else ok("stock by store: all items on one page (for the Excel export)");
}
// website-only offers: hold an item's website price until a day, then end it
await page.goto(BASE + "/products/web-offers", { waitUntil: "networkidle" });
await page.locator("#wh-codes").fill("E2E-ROPE-1\nNO-SUCH-CODE");
await page.locator("#wh-until").fill(new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10));
await page.locator("#wh-note").fill("web week e2e");
await Promise.all([page.waitForURL(/ok=|err=/, { timeout: 20000 }), page.locator("[data-testid=web-hold-form] button").click()]);
{
  const said = await page.locator(".alert-ok, .alert-err").first().innerText().catch(() => "");
  const list = (await page.locator("[data-testid=web-holds]").innerText()).replace(/\s+/g, " ");
  if (!/Items held: 1/.test(said) || !/NO-SUCH-CODE/.test(said) || !/E2E-ROPE-1/.test(list) || !/web week e2e/.test(list)) fail("products", `website offers: ${said} | ${list.slice(0, 160)}`);
  else ok("website-only offers: the item's website price is kept until the day chosen (unknown codes reported)");
  await Promise.all([page.waitForURL(/ok=ended/, { timeout: 20000 }), page.locator('[data-testid=web-holds] button:text-is("End now")').first().click()]);
  if (/E2E-ROPE-1/.test(await page.locator("[data-testid=web-holds]").innerText())) fail("products", "website offer did not end");
  else ok("ending a website offer sends the portal's price again");
}
// branch shortages: the item missing at Dammam shows the stores that have it
await page.goto(BASE + "/stock/shortages", { waitUntil: "networkidle" });
await page.locator('form[action="/stock/shortages"] select[name=loc]').selectOption({ label: "Dammam Branch" });
await page.locator('form[action="/stock/shortages"] input[name=q]').fill("e2e-rope-1");
await Promise.all([page.waitForURL(/q=e2e/, { timeout: 15000 }), page.locator('form[action="/stock/shortages"] button').click()]);
{
  const el = await page.locator("[data-testid=shortage-elsewhere]").first().innerText().catch(() => "");
  if (!/Jeddah Branch: 9/.test(el) || !/Riyadh Branch: 7/.test(el)) fail("stock", `shortages: other stores that have it → "${el}"`);
  else ok("branch shortages: shows which other stores have the item (Jeddah Branch: 9 · Riyadh Branch: 7)");
}
// item activity: balance at the start, every move with the running balance, balance at the end
await page.goto(BASE + "/stock/item?sku=E2E-ROPE-1&from=2000-01-01", { waitUntil: "networkidle" });
await page.locator("#ia-loc").selectOption({ label: "Riyadh Branch" });
await Promise.all([page.waitForURL(/loc=/, { timeout: 15000 }), page.locator('[data-testid=item-activity-form] button:text-is("Show")').click()]);
{
  const tot = (await page.locator("[data-testid=item-activity-totals]").innerText().catch(() => "")).replace(/\s+/g, " ");
  const body = (await page.locator("[data-testid=item-activity]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/Balance at the start\s*0/.test(tot) || !/Balance at the end\s*7\b/.test(tot) || !/Receipt/.test(body) || !/Write-off/.test(body)) fail("stock", `item activity: ${tot} | ${body.slice(0, 200)}`);
  else ok("item activity (Riyadh): opening 0, every move with a running balance, closing 7");
  await page.goto(BASE + `/stock/item?sku=E2E-ROPE-1&from=${new Date().toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}`, { waitUntil: "networkidle" });
}
// stock log: dates and store filters
await page.goto(BASE + "/stock-log?from=2000-01-01&to=2000-01-02", { waitUntil: "networkidle" });
if ((await page.locator("table tbody tr").first().innerText()).match(/E2E/)) fail("stock log", "date filter shows moves outside the dates"); else ok("stock log: date filter");
await page.goto(BASE + "/stock-log", { waitUntil: "networkidle" });
const logTxt = await page.locator("table").first().innerText();
for (const k of ["Receipt", "Transfer out", "Transfer in", "Write-off", "Count"]) if (!logTxt.includes(k)) fail("stock log", `missing ${k}`);
ok("stock log lists every movement");

// any list table: press a column name to sort; drag its edge to widen it (kept after reload)
{
  const tbl = page.locator("main table.table").first();
  const heads = tbl.locator("thead th");
  const n = await heads.count();
  const vals = async (i) => tbl.locator("tbody tr").evaluateAll((rs, k) => rs.filter((r) => r.cells.length > k && !r.querySelector("td[colspan]")).map((r) => (r.cells[k].textContent || "").trim()), i);
  let done = false;
  for (let k = 0; k < n && !done; k++) {
    const th = heads.nth(k);
    if (await th.locator("a, button, input, select").count()) continue;
    const before = await vals(k);
    if (new Set(before).size < 2) continue;
    const bb = await th.boundingBox();
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    const asc = await vals(k); const sAsc = await th.getAttribute("aria-sort");
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    const desc = await vals(k); const sDesc = await th.getAttribute("aria-sort");
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    const back = await vals(k);
    if (sAsc !== "ascending" || sDesc !== "descending") fail("table tools", `sort arrow does not follow the presses (${sAsc}, ${sDesc})`);
    else if (JSON.stringify(asc) === JSON.stringify(desc)) fail("table tools", "pressing a column name twice does not reverse the order");
    else if (JSON.stringify(back) !== JSON.stringify(before)) fail("table tools", "a third press does not put the rows back as they came");
    else ok("table tools: press a column name to sort small→big, again big→small, a third time back as it came");
    done = true;
  }
  if (!done) fail("table tools", "no column of the stock log could be tried for sorting");
  // drag the end edge of the first column name
  const th0 = heads.first();
  const b0 = await th0.boundingBox();
  const w0 = b0.width;
  const edgeX = b0.x + b0.width - 2, y = b0.y + b0.height / 2;
  await page.mouse.move(edgeX, y);
  await page.mouse.down();
  await page.mouse.move(edgeX + 40, y, { steps: 4 });
  await page.mouse.move(edgeX + 80, y, { steps: 4 });
  await page.mouse.up();
  const w1 = (await th0.boundingBox())?.width ?? 0;
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const w2 = (await page.locator("main table.table").first().locator("thead th").first().boundingBox())?.width ?? 0;
  if (w1 < w0 + 40) fail("table tools", `dragging the column edge did not widen it (${Math.round(w0)} → ${Math.round(w1)})`);
  else if (Math.abs(w2 - w1) > 3) fail("table tools", `the wider column was not kept after reload (${Math.round(w1)} → ${Math.round(w2)})`);
  else ok("table tools: drag a column edge to widen it; kept on this device");
  const b2 = await page.locator("main table.table").first().locator("thead th").first().boundingBox();
  await page.mouse.dblclick(b2.x + b2.width - 2, b2.y + b2.height / 2);
}

// item condition: sound → damaged / partial (same quantity), red balance, owner alert, report, owner's decision settles the store
where = "condition";
{
  const condSave = async () => {
    await page.click("[data-testid=cond-save]");
    await page.waitForSelector("[data-testid=cond-form] .alert-ok, [data-testid=cond-form] .alert-err", { timeout: 15000 });
    return page.locator("[data-testid=cond-form] .alert-ok, [data-testid=cond-form] .alert-err").first().innerText();
  };
  await page.goto(BASE + "/stock/condition", { waitUntil: "networkidle" });
  await page.locator("#cond-store").selectOption({ label: "Riyadh Branch" });
  await page.fill("[data-testid=cond-search]", "E2E-ROPE-1");
  await page.press("[data-testid=cond-search]", "Enter");
  await page.waitForFunction(() => /On hand\s*7/.test(document.querySelector("[data-testid=cond-info]")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
  if (!/On hand\s*7/.test(await page.locator("[data-testid=cond-info]").innerText().catch(() => ""))) fail("condition", "item info: on hand 7 not shown");
  await page.click("[data-testid=cond-from-good]"); await page.click("[data-testid=cond-to-damaged]");
  await page.fill("[data-testid=cond-qty]", "2");
  const c1 = await condSave();
  await page.click("[data-testid=cond-from-good]"); await page.click("[data-testid=cond-to-partial]");
  await page.fill("[data-testid=cond-qty]", "1");
  const c2 = await condSave();
  await page.waitForFunction(() => /Damaged\s*2/.test(document.querySelector("[data-testid=cond-info]")?.textContent ?? "") && /Partial defect\s*1/.test(document.querySelector("[data-testid=cond-info]")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
  const info = await page.locator("[data-testid=cond-info]").innerText();
  if (!/condition changed/i.test(c1) || !/condition changed/i.test(c2) || !/On hand\s*7/.test(info) || !/Sound\s*4/.test(info)) fail("condition", `change: ${c1} / ${c2} / ${info.replace(/\s+/g, " ")}`);
  else ok("item condition: 2 → damaged, 1 → partial defect; on hand stays 7, sound 4");
  await page.click("[data-testid=cond-from-damaged]"); await page.click("[data-testid=cond-to-good]");
  await page.fill("[data-testid=cond-qty]", "5");
  const c3 = await condSave();
  if (!/Not enough/.test(c3)) fail("condition", `more than there is: ${c3}`); else ok("condition: can't move more pieces than there are in that condition");
  await page.goto(BASE + "/stock?q=e2e-rope", { waitUntil: "networkidle" });
  const red = page.locator("td[data-bad='1']");
  if (!(await red.count()) || !/Damaged 2 · Partial defect 1/.test(await red.first().innerText()) || !/red/.test(await red.first().getAttribute("class") ?? "")) fail("condition", "stock by store: balance not red with the faulty pieces");
  else ok("stock by store: balance in red with 'Damaged 2 · Partial defect 1'");
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  const al = await page.locator("[data-testid=defects-alert]").innerText().catch(() => "");
  if (!/3 faulty pieces/.test(al)) fail("condition", `owner alert: ${al}`); else ok("owner sees the alert: 3 faulty pieces waiting for a decision");
  await page.goto(BASE + "/stock/condition/report", { waitUntil: "networkidle" });
  const rep = (await page.locator("[data-testid=cond-report]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/E2E-ROPE-1/.test(rep) || !/28\.6%/.test(rep) || !/14\.3%/.test(rep) || !/42\.9%/.test(rep)) fail("condition", `report: ${rep.slice(0, 200)}`);
  else ok("condition report: damaged 28.6%, partial 14.3%, not sound 42.9% of the 7 on hand");
  // owner's decision: scrap 1 damaged, repair 1 damaged, repair the partial one
  const decide = async (cond, action, qty) => {
    await page.goto(BASE + "/stock/defects", { waitUntil: "networkidle" });
    const f = page.locator("[data-testid=defect-case]").filter({ hasText: "E2E" }).filter({ hasText: cond }).first();
    await f.locator("[data-testid=defect-action]").selectOption(action);
    await f.locator("[data-testid=defect-qty]").fill(String(qty));
    await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), f.locator('button:text-is("Apply")').click()]);
    return page.url();
  };
  const d1 = await decide("Damaged", "scrap", 1), d2 = await decide("Damaged", "repair", 1), d3 = await decide("Partial defect", "repair", 1);
  const hist = (await page.locator("[data-testid=defect-history]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (![d1, d2, d3].every((u) => u.includes("ok=1")) || !/Scrap/.test(hist) || !/Repair/.test(hist)) fail("condition", `decisions: ${[d1, d2, d3].join(" ")} ${hist.slice(0, 160)}`);
  else ok("owner's decisions: scrap 1, repair 2 — listed in the history");
  await page.goto(BASE + "/stock?q=e2e-rope", { waitUntil: "networkidle" });
  const after6 = await page.locator("table").first().innerText();
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  if ((await page.locator("[data-testid=defects-alert]").count()) || (await page.goto(BASE + "/stock?q=e2e-rope", { waitUntil: "networkidle" }), await page.locator("td[data-bad='1']").count()) || !/Riyadh Branch[\s\S]*\b6\b|\b6\b[\s\S]*Riyadh/i.test(after6)) fail("condition", `after decisions: ${after6.replace(/\s+/g, " ").slice(0, 200)}`);
  else ok("store settled: scrapped piece left the stock (Riyadh 6), no red balance, alert gone");
  const back = await stockDoc(page, "receipt", "E2E-ROPE-1", 1);
  if (!/Posted/.test(back)) fail("condition", `restore stock: ${back}`);
}

// warehouse user needs a manager's PIN for receipts
where = "approval";
await page.goto(BASE + "/staff");
const wForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await wForm.locator('input[name="username"]').fill("store1");
await wForm.locator('input[name="full_name"]').fill("Store Keeper");
await wForm.locator('select[name="role"]').selectOption("warehouse");
await wForm.locator('select[name="branch_id"]').selectOption({ label: "Main Warehouse" });
await wForm.locator('input[name="password"]').fill("store-pass-1");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit" }), wForm.locator('button:text-is("Add")').click()]);
const wctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const wp = await wctx.newPage();
watch(wp, () => where);
await wp.goto(BASE + "/login");
await wp.fill('input[name="username"]', "store1");
await wp.fill('input[name="password"]', "store-pass-1");
await Promise.all([wp.waitForURL(BASE + "/", { waitUntil: "commit" }), wp.click('form:has(input[name="password"]) button')]);
const a1 = await stockDoc(wp, "receipt", "E2E-ROPE-1", 2);
if (!/manager/i.test(a1)) fail("approval", `receipt without PIN was not stopped: ${a1}`); else ok("warehouse receipt without manager PIN is refused");
const a2 = await stockDoc(wp, "receipt", "E2E-ROPE-1", 2, { mgr: { u: "owner", p: "0000" } });
if (!/wrong/i.test(a2)) fail("approval", `wrong PIN accepted: ${a2}`); else ok("wrong manager PIN is refused");
const a3 = await stockDoc(wp, "receipt", "E2E-ROPE-1", 2, { mgr: { u: "owner", p: "2580" } });
if (!/Posted/.test(a3)) fail("approval", `right PIN refused: ${a3}`); else ok("receipt with the manager's username + PIN posts");
await wctx.close();

// customers
where = "customers";
await page.goto(BASE + "/customers");
const cForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await cForm.locator('input[name="phone"]').fill("0551234567");
await cForm.locator('input[name="name"]').fill("Test Customer");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit" }), cForm.locator('button:text-is("Add")').click()]);
if (!(await page.locator("table").first().innerText()).includes("+966551234567")) fail("customers", "new customer not listed");
else ok("add a customer (mobile normalised, customer # given)");
await page.goto(BASE + "/customers");
const cForm2 = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await cForm2.locator('input[name="phone"]').fill("+966 55 123 4567");
await Promise.all([page.waitForURL(/err=/, { waitUntil: "commit" }), cForm2.locator('button:text-is("Add")').click()]);
if (!/already exists/.test(await page.locator(".alert-err").innerText())) fail("customers", "duplicate mobile not refused");
else ok("duplicate customer mobile is refused");
// a customer on the VIP price level
await page.goto(BASE + "/customers");
const vForm = page.locator("form").filter({ has: page.locator('button:text-is("Add")') }).first();
await vForm.locator('input[name="phone"]').fill("0559876543");
await vForm.locator('input[name="name"]').fill("VIP Customer");
await vForm.locator('select[name="price_level_id"]').selectOption({ label: "VIP" });
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit" }), vForm.locator('button:text-is("Add")').click()]);
if (page.url().includes("err=")) fail("customers", "VIP customer: " + decodeURIComponent(page.url().split("err=")[1]));
else ok("add a customer on the VIP price level");
// edit from the customer's own page ("Edit customers" permission)
await page.goto(BASE + "/customers?q=Test");
await page.locator('a:text-is("Edit")').first().click();
await page.waitForSelector("#edit", { timeout: 15000 });
const customerUrl = page.url().split("#")[0];
const eForm = page.locator("form#edit");
await eForm.locator('input[name="discount_pct"]').fill("5");
await eForm.locator('input[name="notes"]').fill("e2e edit");
// business details: VAT no., CR no., national address
await eForm.locator('input[name="vat_number"]').fill("300000000000003");
await eForm.locator('input[name="cr_number"]').fill("1010123456");
await eForm.locator('input[name="addr_building"]').fill("1234");
await eForm.locator('input[name="addr_street"]').fill("King Fahd Road");
await eForm.locator('input[name="addr_district"]').fill("Al Olaya");
await eForm.locator('input[name="addr_city"]').fill("Riyadh");
await eForm.locator('input[name="addr_country"]').fill("Saudi Arabia");
await eForm.locator('input[name="addr_postal"]').fill("12345");
await eForm.locator('input[name="addr_additional"]').fill("6789");
await Promise.all([page.waitForURL(/ok=1|err=/, { waitUntil: "commit" }), eForm.locator('button:text-is("Save")').click()]);
// saved → back on the customer list it was opened from, "Saved" shown; open the customer again to see it
await page.waitForURL((u) => u.pathname === "/customers", { timeout: 20000 }).catch(() => {});
if (new URL(page.url()).pathname !== "/customers") fail("customers", `after saving a customer: still on ${page.url()}`);
await page.goto(customerUrl, { waitUntil: "networkidle" });
const cAfter = await page.locator("main").innerText();
if (!/5%/.test(cAfter)) fail("customers", `edit customer: ${cAfter.slice(0, 200)}`);
else ok("edit a customer from their page (usual discount 5%)");
const biz = await page.locator("[data-testid=customer-business]").innerText().catch(() => "");
for (const w of ["300000000000003", "1010123456", "1234", "King Fahd Road", "Al Olaya", "Riyadh", "12345", "6789", "Saudi Arabia"]) if (!biz.includes(w)) fail("customers", `business details missing "${w}"`);
ok("customer VAT no., CR no. and national address saved and shown");
// a wrong postal code is refused with a clear message
await page.locator("form#edit").locator('input[name="addr_postal"]').fill("12");
await Promise.all([page.waitForURL(/err=/, { waitUntil: "commit" }), page.locator("form#edit").locator('button:text-is("Save")').click()]);
if (!/Postal code: 5 digits/.test(await page.locator(".alert-err").innerText().catch(() => ""))) fail("customers", "bad postal code not explained");
else ok("wrong postal code refused with a clear message");
await eForm.locator('input[name="discount_pct"]').fill("0");
await page.locator("form#edit").locator('input[name="addr_postal"]').fill("12345");
await page.locator("form#edit").locator('button:text-is("Save")').click(); // back to no discount (the till tests use this customer)
await page.waitForURL((u) => u.pathname === "/customers", { timeout: 20000 }).catch(() => {});
await page.goto(customerUrl, { waitUntil: "networkidle" });
await page.waitForFunction(() => /\b0%/.test(document.querySelector("main")?.innerText ?? ""), null, { timeout: 15000 }).catch(() => fail("customers", "discount not set back to 0"));

// audit
where = "audit";
await page.goto(BASE + "/audit", { waitUntil: "networkidle" });
const auditTxt = await page.locator("table").first().innerText();
for (const a of ["stock.receipt", "customer.create", "staff.create", "company.update"]) if (!auditTxt.includes(a)) fail("audit", `missing ${a}`);
ok("audit log records stock, customers, staff and company changes");

// order follow-up: website orders; each cell saves on its own; filters
where = "order follow-up";
await page.goto(BASE + "/sales/orders", { waitUntil: "networkidle" });
{
  const row = page.locator('[data-testid=orders-table] tr[data-order="#E2E1"]');
  await row.waitFor({ timeout: 15000 }).catch(() => {});
  const rowTxt = await row.innerText().catch(() => "");
  if (!/Riyadh Region - Riyadh/.test(rowTxt) || !/230\.00/.test(rowTxt)) fail("orders", `cash-on-delivery order row: ${rowTxt.replace(/\s+/g, " ").slice(0, 200)}`);
  // one column per detail (the owner's old program); the order number stays in view when scrolling sideways
  const heads = (await page.locator("[data-testid=orders-table] thead").innerText()).replace(/\s+/g, " ");
  const sticky = await page.evaluate(() => getComputedStyle(document.querySelector("[data-testid=orders-table] tbody td")).position);
  if (!/Waybill no\./i.test(heads) || !/Order status/i.test(heads) || !/Tracking/i.test(heads) || sticky !== "sticky") fail("orders", `follow-up columns: ${heads} (order no. ${sticky})`);
  else ok("order follow-up: one column per detail, order number stays in view when scrolling sideways");
  // order details inside the portal
  await row.locator("[data-testid=order-link]").click();
  await page.waitForURL(/\/sales\/orders\/[0-9a-f-]{36}/, { timeout: 15000 }).catch(() => {});
  const det = await page.locator("main").innerText().catch(() => "");
  if (!/Web Test Item/.test(det) || !/WEB-SKU-1/.test(det) || !/Web Buyer/.test(det) || !/King Fahd Rd 1/.test(det)) fail("orders", `order details: ${det.replace(/\s+/g, " ").slice(0, 200)}`);
  else ok("order number opens the order's details in the portal: customer, address, items, totals");
  // website buttons: pending cash-on-delivery order → ship / paid / cancel; each asks first
  const wa = page.locator("[data-testid=website-actions]");
  if (!(await wa.count())) fail("orders", "order page has no 'On the website' buttons");
  else {
    const n = await Promise.all(["ship", "paid", "cancel"].map((a) => wa.locator(`[data-testid=website-${a}]`).count()));
    if (n.some((x) => x !== 1)) fail("orders", `website buttons ship/paid/cancel: ${n.join("/")}`);
    await wa.locator("[data-testid=website-paid]").click();
    await wa.locator("[data-testid=website-yes]").click();
    const said = await wa.locator("[role=status]").innerText({ timeout: 15000 }).catch(() => "");
    // the test stack's website is a dummy: the answer must be a clear message, not a crash
    if (!/isn't connected|The website said:/.test(said)) fail("orders", `mark-paid on a dummy website should report the website's answer: ${said}`);
    else ok("order page: ship / mark paid / cancel on the website, each asks first and reports back");
  }
  await page.goto(BASE + "/sales/orders", { waitUntil: "networkidle" });
  const paid = await page.locator('[data-testid=orders-table] tr[data-order="#E2E2"]').innerText().catch(() => "");
  if (!/0\.00/.test(paid) || !/paid online/.test(paid)) fail("orders", `paid order should have nothing to collect: ${paid.replace(/\s+/g, " ").slice(0, 160)}`);
  const remainTxt = (await page.locator("[data-testid=orders-remaining]").innerText()).replace(/\s+/g, " ");
  if (!/Left to collect: 230\.00 SAR/i.test(remainTxt)) fail("orders", `left to collect should be 230.00: ${remainTxt}`);
  await row.locator('input[aria-label^="Shipping company"]').fill("Aramex");
  await row.locator('input[aria-label^="Waybill no."]').fill("AWB-E2E-77");
  await row.locator('input[aria-label^="Notes"]').fill("call before delivery");
  await row.locator('input[aria-label^="Notes"]').press("Tab");
  await row.locator('select[aria-label^="Order status"]').selectOption("confirmed");
  await row.locator('select[aria-label^="Branch in charge"]').selectOption({ label: "Riyadh Branch" });
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "networkidle" });
  const r2 = page.locator('[data-testid=orders-table] tr[data-order="#E2E1"]');
  const kept = [await r2.locator('input[aria-label^="Shipping company"]').inputValue(), await r2.locator('input[aria-label^="Waybill no."]').inputValue(), await r2.locator('select[aria-label^="Order status"]').inputValue(), await r2.locator('input[aria-label^="Notes"]').inputValue()];
  if (kept.join("|") !== "Aramex|AWB-E2E-77|confirmed|call before delivery") fail("orders", `cells not saved: ${kept.join("|")}`);
  else ok("order follow-up: shipping company, waybill, status, branch and notes each save on their own");
  const trackHref = await r2.locator("[data-testid=order-track]").getAttribute("href").catch(() => "");
  if (!/aramex\.com\/track\/results\?ShipmentNumber=AWB-E2E-77/.test(trackHref ?? "")) fail("orders", `Aramex tracking link: ${trackHref}`);
  else ok("order follow-up: an Aramex waybill gets a tracking link");
  await page.goto(BASE + "/sales/orders?nowaybill=1", { waitUntil: "networkidle" });
  const noWb = await page.locator("[data-testid=orders-table]").innerText().catch(() => "");
  await page.goto(BASE + "/sales/orders?q=AWB-E2E-77", { waitUntil: "networkidle" });
  const byWb = await page.locator("[data-testid=orders-table]").innerText().catch(() => "");
  if (/#E2E1/.test(noWb) || !/#E2E2/.test(noWb) || !/#E2E1/.test(byWb) || /#E2E2/.test(byWb)) fail("orders", "filters: without waybill / search by waybill");
  else ok("order follow-up filters: without waybill, search by waybill");
}

// collections: the shipping company's statement (by waybill) → orders collected
where = "collections";
await page.goto(BASE + "/sales/collections", { waitUntil: "networkidle" });
{
  const waiting = await page.locator("[data-testid=waiting]").innerText();
  if (!/Aramex/.test(waiting) || !/230\.00/.test(waiting)) fail("collections", `waiting per company: ${waiting.replace(/\s+/g, " ")}`);
  const csv = `${OUT}/statement.csv`;
  fs.writeFileSync(csv, "رقم البوليصة,المبلغ المحصل,الرسوم\nAWB-E2E-77,230,15\nAWB-UNKNOWN-1,50,0\n");
  await page.locator("#col-courier").fill("Aramex");
  await page.locator("#col-ref").fill("ST-E2E-1");
  await page.locator("[data-testid=statement-file]").setInputFiles(csv);
  await page.waitForSelector("text=/Matched by waybill: 1 \/ 2/", { timeout: 10000 }).catch(() => {});
  const tot = (await page.locator("[data-testid=collection-totals]").innerText()).replace(/\s+/g, " ");
  if (!/Net received: 215\.00/i.test(tot) || !/AWB-UNKNOWN-1/.test(await page.locator("[data-testid=unmatched]").innerText().catch(() => ""))) fail("collections", `statement matching: ${tot}`);
  else ok("collections: statement matched by waybill (1 of 2), unknown waybill listed, net 230 − 15 = 215.00");
  await page.locator('[data-testid=collection-form] button:text-is("Save collection")').click();
  await page.waitForSelector("text=/Collection saved/", { timeout: 15000 }).catch(() => {});
  await page.reload({ waitUntil: "networkidle" });
  const hist = await page.locator("[data-testid=collections-history]").innerText().catch(() => "");
  if (!/ST-E2E-1/.test(hist) || !/215\.00/.test(hist)) fail("collections", `history: ${hist.replace(/\s+/g, " ").slice(0, 200)}`);
  await page.goto(BASE + "/sales/orders?q=AWB-E2E-77", { waitUntil: "networkidle" });
  const st = await page.locator('[data-testid=orders-table] tr[data-order="#E2E1"] select[aria-label^="Order status"]').inputValue().catch(() => "");
  if (st !== "collected") fail("collections", `order status after collection: ${st}`);
  else ok("collection saved: shown in history, the order is now 'Collected' on the follow-up page");
}
// WhatsApp buttons on the website order (open WhatsApp with the message ready; tracking once there is a waybill)
{
  await page.locator('[data-testid=orders-table] tr[data-order="#E2E1"] a[href^="/sales/orders/"]').first().click().catch(() => {});
  await page.waitForURL(/\/sales\/orders\/[0-9a-f-]{36}/, { timeout: 15000 }).catch(() => {});
  const wa = page.locator("[data-testid=whatsapp]");
  const conf = await wa.locator("[data-testid=wa-confirm]").getAttribute("href").catch(() => null);
  const trk = await wa.locator("[data-testid=wa-tracking]").getAttribute("href").catch(() => null);
  const txt = await wa.innerText().catch(() => "");
  if (!(await wa.count())) fail("whatsapp", `no WhatsApp box on ${page.url()}`);
  else if (conf && !/^https:\/\/wa\.me\/\d{8,15}\?text=/.test(conf)) fail("whatsapp", `confirm link: ${conf}`);
  else if (trk && !/AWB-E2E-77/.test(decodeURIComponent(trk))) fail("whatsapp", `tracking link: ${trk}`);
  else ok(`website order: WhatsApp box (${conf ? "confirm" : "no phone"}${trk ? " + tracking with the waybill" : ""}) — ${txt.replace(/\s+/g, " ").slice(0, 60)}`);
}

// backups: monthly reminder on Home → download a full backup → the file has every table → reminder gone
where = "backups";
await page.goto(BASE + "/", { waitUntil: "networkidle" });
if (!(await page.locator("[data-testid=backup-reminder]").count())) fail("backups", "monthly backup reminder not shown before the first download");
await page.goto(BASE + "/company/backup", { waitUntil: "networkidle" });
{
  const [bk] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.locator('[data-testid=backup-download] a[download]').click()]);
  const f = `${OUT}/backup.json.gz`;
  await bk.saveAs(f);
  const zlib = await import("node:zlib");
  let parsed = null;
  try { parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString("utf8")); } catch (e) { fail("backups", `backup file unreadable: ${e.message}`); }
  const tables = parsed ? Object.keys(parsed.tables ?? {}) : [];
  if (parsed && (parsed.kind !== "portal-backup" || tables.length < 30 || !(parsed.tables.products?.length > 0) || !tables.includes("invoices"))) fail("backups", `backup content: ${parsed.kind} ${tables.length} tables`);
  else if (parsed) ok(`full backup download: ${tables.length} tables, ${Object.values(parsed.tables).reduce((n, r) => n + r.length, 0)} rows`);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  if (await page.locator("[data-testid=backup-reminder]").count()) fail("backups", "reminder still shown after this month's download");
  else ok("monthly backup reminder on Home goes away after the download");
}


// purchasing: supplier (EGP) → purchase order → receive part of it → stock doc, average cost, owed → pay
where = "purchasing";
// exchange rate for the expected purchase price (China price × rate)
await page.goto(BASE + "/purchasing", { waitUntil: "networkidle" });
await page.evaluate(() => document.querySelector("[data-testid=fx-rates]")?.setAttribute("open", ""));
await page.fill("#fx-CNY", "0.52");
await Promise.all([page.waitForURL(/ok=fx|err=/, { timeout: 20000 }), page.locator('[data-testid=fx-rates] button:text-is("Save")').click()]);
if (!page.url().includes("ok=fx")) fail("purchasing", "exchange rates not saved");
await page.goto(BASE + "/purchasing/suppliers", { waitUntil: "networkidle" });
{
  await page.evaluate(() => document.querySelector("details:has([data-testid=new-supplier])")?.setAttribute("open", ""));
  await page.locator("#sup-name").fill("Nile Supplies E2E");
  await page.locator("#sup-factory").fill("Cairo Factory");
  await page.locator("#sup-currency").selectOption("EGP");
  await Promise.all([page.waitForURL(/\/purchasing\/suppliers\/[0-9a-f-]{36}\?/, { timeout: 20000 }), page.locator('form:has(#sup-name) button:text-is("Save")').click()]);
  const supUrl = page.url().split("?")[0];
  await page.locator('a:has-text("New purchase order")').first().click();
  await page.waitForURL(/\/purchasing\/new\?supplier=/, { timeout: 20000 });
  await page.locator("#po-store").selectOption({ label: "Main Warehouse" });
  if ((await page.locator("#po-cur").inputValue()) !== "EGP") fail("purchasing", "new order did not take the supplier's currency (EGP)");
  await page.locator("#po-rate").fill("0.08");
  const box = page.locator('input[aria-label="Scan or type SKU / name, then Enter"]');
  await box.fill("E2E-SKU-001"); await box.press("Enter");
  await page.locator('input[aria-label="Qty E2E-SKU-001"]').fill("5");
  await page.locator('input[aria-label="Unit cost (EGP) E2E-SKU-001"]').fill("500");
  await page.waitForFunction(() => /Cartons: 1/.test(document.querySelector("[data-testid=po-cbm]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  const cbmTxt = (await page.locator("[data-testid=po-cbm]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/Cartons: 1/.test(cbmTxt) || !/0\.05 CBM/.test(cbmTxt) || !/20 ft container \(28 CBM\) 0\.2%/.test(cbmTxt)) fail("purchasing", `cartons / CBM / container: ${cbmTxt}`);
  else ok("purchase order: 5 pieces = 1 carton, 0.05 CBM, 0.2% of a 20 ft container");
  await page.waitForFunction(() => /46\.80 SAR/.test(document.querySelector("[data-testid=po-cbm]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  const packTxt = await page.locator("[data-testid=line-pack]").first().innerText().catch(() => "");
  const cbm2 = (await page.locator("[data-testid=po-cbm]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/Expected purchase price: 9\.36 SAR/.test(packTxt) || !/Expected \(China price × rate\): 46\.80 SAR/.test(cbm2)) fail("purchasing", `expected price (18 CNY × 0.52): ${packTxt} | ${cbm2}`);
  else ok("expected purchase price: 18 CNY × 0.52 = 9.36 SAR per piece, 46.80 for 5 (a guide, not the cost)");
  const poTot = await page.locator("[data-testid=po-total]").innerText().catch(() => "");
  if (!/2500\.00 EGP/.test(poTot) || !/200\.00 SAR/.test(poTot)) fail("purchasing", `order total preview: ${poTot}`);
  await Promise.all([page.waitForURL(/\/purchasing\/[0-9a-f-]{36}\?ok=1/, { timeout: 20000 }), page.click("[data-testid=po-save-ordered]")]);
  if (!/Ordered/.test(await page.locator("h1 + p, main").first().innerText())) fail("purchasing", "order not marked Ordered");
  else ok("purchasing: supplier in EGP, purchase order of 5 × 500 EGP (= 200 SAR at 0.08) saved as Ordered");
  const poUrl = page.url().split("?")[0];
  const rc = page.locator("[data-testid=receive]");
  await rc.locator('input[aria-label="Qty E2E-SKU-001"]').fill("3");
  await page.locator("#rc-bill").fill("EG-INV-1");
  await rc.locator("[data-testid=receive-now]").click();
  await rc.locator("[role=status]").waitFor({ timeout: 20000 }).catch(() => {});
  const said = await rc.locator("[role=status]").innerText().catch(() => "");
  if (!/Saved/.test(said)) fail("purchasing", `receive: ${said}`);
  await page.waitForSelector("[data-testid=po-receipts]", { timeout: 20000 }).catch(() => {});
  const rcs = (await page.locator("[data-testid=po-receipts]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/EG-INV-1/.test(rcs) || !/1500\.00 EGP/.test(rcs) || !/120\.00/.test(rcs)) fail("purchasing", `received so far: ${rcs}`);
  else if (!/Partly received/.test(await page.locator("main").innerText())) fail("purchasing", "status should be Partly received");
  else ok("receive 3 of 5: stock document made, 1500 EGP = 120 SAR owed, order 'Partly received'");
  await page.goto(supUrl, { waitUntil: "networkidle" });
  const head = await page.locator("main").innerText();
  if (!/We owe: 1500\.00 EGP/.test(head)) fail("purchasing", "supplier balance should be 1500.00 EGP");
  await page.locator("#pay-amount").fill("500");
  await page.locator("#pay-rate").fill("0.08");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('[data-testid=supplier-pay] button:text-is("Pay the supplier")').click()]);
  const after = await page.locator("main").innerText();
  if (!/We owe: 1000\.00 EGP/.test(after) || !/We owe \(SAR\): 80\.00/.test(after)) fail("purchasing", `after paying 500 EGP: ${after.slice(0, 200)}`);
  else ok("pay the supplier 500 EGP: statement shows the payment, 1000 EGP (80 SAR) still owed");
  // return 1 piece to the supplier: leaves the store, the supplier is owed 500 EGP less
  await page.goto(poUrl, { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelector("[data-testid=po-return]")?.setAttribute("open", ""));
  const rt = page.locator("[data-testid=po-return]");
  await rt.locator('input[aria-label="Return E2E-SKU-001"]').fill("5");
  await rt.locator("[data-testid=return-now]").click();
  await rt.locator("[role=status]").waitFor({ timeout: 20000 }).catch(() => {});
  if (!/more than what was received/.test(await rt.locator("[role=status]").innerText().catch(() => ""))) fail("purchasing", "return: 5 of 3 received should be refused");
  await rt.locator('input[aria-label="Return E2E-SKU-001"]').fill("1");
  await page.locator("#pr-reason").fill("broken e2e");
  await rt.locator("[data-testid=return-now]").click();
  await page.waitForSelector("[data-testid=po-returns]", { timeout: 20000 }).catch(() => {});
  const rets = (await page.locator("[data-testid=po-returns]").innerText().catch(() => "")).replace(/\s+/g, " ");
  await page.goto(supUrl, { waitUntil: "networkidle" });
  const afterRet = await page.locator("main").innerText();
  if (!/R-\d+/.test(rets) || !/500\.00 EGP/.test(rets) || !/We owe: 500\.00 EGP/.test(afterRet) || !/Returned to supplier/.test(afterRet)) fail("purchasing", `return to supplier: ${rets} | ${afterRet.slice(0, 200)}`);
  else ok("return to the supplier: more than received is refused; 1 piece back → stock document, supplier owed 500 EGP, on the statement");
  // correct the price of the goods received: 500 → 400 EGP (3 received = 1200; payment 500; return 500 at the old price) → owed 200
  await page.goto(poUrl, { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelector("[data-testid=fix-price]")?.setAttribute("open", ""));
  await page.locator('[data-testid=fix-price] input[name=unit_cost]').fill("400");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('[data-testid=fix-price] button').click()]);
  const rcs2 = (await page.locator("[data-testid=po-receipts]").innerText().catch(() => "")).replace(/\s+/g, " ");
  await page.goto(supUrl, { waitUntil: "networkidle" });
  const afterFix = await page.locator("main").innerText();
  if (!/1200\.00 EGP/.test(rcs2) || !/We owe: 200\.00 EGP/.test(afterFix)) fail("purchasing", `correct the price: ${rcs2} | ${afterFix.slice(0, 160)}`);
  else ok("correct a received price (500 → 400 EGP): receipt 1200 EGP, supplier owed 200 EGP");
}

// purchase invoice with a discount off the bill and extra costs: 10 × 100 EGP, discount 100 EGP, shipping 40 SAR at 0.08
//   owed to the supplier 900 EGP; cost per piece = 100 × 0.9 × 0.08 + 40 × 100 ÷ 1000 = 11.20 SAR
where = "purchase extras";
{
  await page.goto(BASE + "/purchasing/new", { waitUntil: "networkidle" });
  await page.locator("#po-supplier").selectOption({ label: "Nile Supplies E2E" });
  await page.locator("#po-store").selectOption({ label: "Main Warehouse" });
  await page.locator("#po-cur").selectOption("EGP");
  await page.locator("#po-rate").fill("0.08");
  const box = page.locator('input[aria-label="Scan or type SKU / name, then Enter"]');
  await box.fill("E2E-SKU-001"); await box.press("Enter");
  await page.locator('input[aria-label="Qty E2E-SKU-001"]').fill("10");
  await page.locator('input[aria-label="Unit cost (EGP) E2E-SKU-001"]').fill("100");
  if (!(await page.locator("[data-testid=po-extras]").count())) fail("purchase extras", "no discount / extra costs boxes on the purchase invoice");
  else {
    await page.locator("#po-discount").fill("100");
    await page.locator("#po-extra").fill("40");
    await page.locator("#po-extra-note").fill("shipping e2e");
    await page.waitForFunction(() => /11\.20 SAR/.test(document.querySelector("[data-testid=line-pack]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
    const pre = (await page.locator("[data-testid=po-total]").innerText()).replace(/\s+/g, " ");
    const piece = await page.locator("[data-testid=line-pack]").first().innerText().catch(() => "");
    if (!/900\.00 EGP/.test(pre) || !/72\.00 SAR/.test(pre) || !/11\.20 SAR/.test(piece)) fail("purchase extras", `preview: ${pre} | ${piece}`);
    else ok("purchase invoice: discount 100 EGP → owed 900 EGP (72 SAR); with 40 SAR shipping each piece costs 11.20 SAR");
    await Promise.all([page.waitForURL(/\/purchasing\/[0-9a-f-]{36}\?ok=1/, { timeout: 20000 }), page.click("[data-testid=po-save-ordered]")]);
    const id = page.url().split("?")[0].split("/").pop();
    const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    const pc = await page.locator("[data-testid=po-piece-cost]").first().innerText().catch(() => "");
    if (!/900\.00 EGP/.test(main) || !(await page.locator("[data-testid=po-discount]").count()) || !/shipping e2e/.test(main) || !/11\.20 SAR/.test(pc)) fail("purchase extras", `saved invoice: ${main.slice(0, 300)} | ${pc}`);
    else ok("saved purchase invoice shows the discount, the extra costs and 11.20 SAR per piece; total owed 900 EGP");
    await page.goto(BASE + `/purchasing/new?id=${id}`, { waitUntil: "networkidle" });
    const d = await page.locator("#po-discount").inputValue().catch(() => "");
    const pr = await page.locator('input[aria-label="Unit cost (EGP) E2E-SKU-001"]').inputValue().catch(() => "");
    if (d !== "100" || pr !== "100") fail("purchase extras", `changing the invoice: discount "${d}", price "${pr}" (should be 100 and the price as typed, 100)`);
    else ok("changing the purchase invoice: the discount and the price as typed come back");
  }
}

// branch accounts: Riyadh cash (opening 1000) and a company bank (opening 5000); move 300 cash → bank, 50 bank fees out,
// pay the supplier 100 SAR from the bank → cash 700, bank 5150, all money 5850; the bank statement shows every line
where = "accounts";
{
  const newAcc = async (name, kind, loc, opening) => {
    await page.goto(BASE + "/purchasing/accounts", { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("[data-testid=money-new]")?.setAttribute("open", ""));
    await page.locator("#ma-name").fill(name);
    await page.locator("#ma-kind").selectOption(kind);
    await page.locator("#ma-loc").selectOption({ label: loc });
    await page.locator("#ma-open").fill(opening);
    await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('[data-testid=money-new] button:text-is("Save")').click()]);
  };
  await newAcc("Riyadh cash E2E", "cash", "Riyadh Branch", "1000");
  await newAcc("Bank E2E", "bank", "Company (all branches)", "5000");
  const bankRow = () => page.locator('tr[data-account="Bank E2E"] [data-testid=money-balance]');
  const cashRow = () => page.locator('tr[data-account="Riyadh cash E2E"] [data-testid=money-balance]');
  if ((await cashRow().innerText().catch(() => "")) !== "1,000.00" || (await bankRow().innerText().catch(() => "")) !== "5,000.00") fail("accounts", "new accounts do not start at their opening balance");
  else ok("accounts: branch cash and a company bank added with their opening balances");
  // transfer 300 cash → bank
  await page.evaluate(() => document.querySelector("[data-testid=money-transfer]")?.setAttribute("open", ""));
  await page.locator("#mt-from").selectOption({ label: "Riyadh Branch · Riyadh cash E2E" });
  await page.locator("#mt-to").selectOption({ label: "Company (all branches) · Bank E2E" });
  await page.locator("#mt-amount").fill("300");
  await page.locator("#mt-note").fill("deposit e2e");
  await Promise.all([page.waitForURL(/ok=transfer|err=/, { timeout: 20000 }), page.locator('[data-testid=money-transfer] button').click()]);
  // 50 out of the bank (fees)
  await page.evaluate(() => document.querySelector("[data-testid=money-move]")?.setAttribute("open", ""));
  await page.locator("#mm-acc").selectOption({ label: "Company (all branches) · Bank E2E" });
  await page.locator("#mm-dir").selectOption("out");
  await page.locator("#mm-amount").fill("50");
  await page.locator("#mm-note").fill("bank fees e2e");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('[data-testid=money-move] button').click()]);
  // pay the supplier 100 SAR from the bank
  await page.goto(BASE + "/purchasing/suppliers", { waitUntil: "networkidle" });
  await page.locator('a:has-text("Nile Supplies E2E")').first().click();
  await page.waitForURL(/\/purchasing\/suppliers\/[0-9a-f-]{36}/, { timeout: 20000 });
  if (!(await page.locator("#pay-account").count())) fail("accounts", "the supplier payment has no \"paid from account\" choice");
  else {
    await page.locator("#pay-amount").fill("100");
    await page.locator("#pay-cur").fill("SAR");
    await page.locator("#pay-rate").fill("1");
    await page.locator("#pay-account").selectOption({ label: "Bank E2E" });
    await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('[data-testid=supplier-pay] button:text-is("Pay the supplier")').click()]);
  }
  await page.goto(BASE + "/purchasing/accounts", { waitUntil: "networkidle" });
  const cash = await cashRow().innerText().catch(() => ""), bank = await bankRow().innerText().catch(() => "");
  if (cash !== "700.00" || bank !== "5,150.00") fail("accounts", `after the transfer, the fees and the supplier payment: cash ${cash} (700.00), bank ${bank} (5,150.00)`);
  else ok("accounts: 300 moved cash → bank, 50 fees out, supplier paid 100 from the bank → cash 700, bank 5,150");
  await page.locator('tr[data-account="Bank E2E"] a').click();
  await page.waitForURL(/\/purchasing\/accounts\/[0-9a-f-]{36}/, { timeout: 20000 });
  const stTxt = (await page.locator("[data-testid=money-statement]").innerText().catch(() => "")).replace(/\s+/g, " ");
  const closing = await page.locator("[data-testid=money-closing]").innerText().catch(() => "");
  if (!/5,000\.00/.test(stTxt) || !/Riyadh cash E2E/.test(stTxt) || !/bank fees e2e/.test(stTxt) || !/Supplier payment/.test(stTxt) || !/Nile Supplies E2E/.test(stTxt) || closing !== "5,150.00") fail("accounts", `bank statement: ${stTxt.slice(0, 300)} | closing ${closing}`);
  else ok("bank statement: opening 5,000, transfer from the Riyadh cash, the fees, the supplier payment, closing 5,150");
}

// China order from a real .xlsx with item pictures: each line shows its picture; nothing scrolls sideways
where = "china pictures";
await page.goto(BASE + "/purchasing/china/new", { waitUntil: "networkidle" });
{
  await page.locator("[data-testid=cn-sheet]").setInputFiles("tests/fixtures/proforma-pictures.xlsx");
  await page.waitForSelector("text=/2 lines added from the sheet/", { timeout: 15000 }).catch(() => fail("china pictures", "xlsx with pictures: lines not added"));
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=cn-pic]").length >= 2, null, { timeout: 10000 }).catch(() => {});
  const pics = await page.$$eval("[data-testid=cn-pic]", (els) => els.map((e) => [e.getAttribute("src")?.slice(0, 15), e.naturalWidth]));
  if (pics.length < 2 || pics.some(([src, w]) => !String(src).startsWith("data:image/") || !w)) fail("china pictures", `pictures from the sheet: ${JSON.stringify(pics)}`);
  else ok("China order: the small picture of each item in the Excel file shows next to its line");
  const fits = await page.evaluate(() => {
    const t = document.querySelector("[data-testid=cn-lines]");
    return document.documentElement.scrollWidth <= window.innerWidth + 1 && !!t && t.scrollWidth <= (t.parentElement?.clientWidth ?? 0) + 2;
  });
  if (!fits) fail("china pictures", "the China order page scrolls sideways");
  else ok("China order page fits the screen: no sideways scrolling");
}

// China (container) order: supplier sheet → auto-linked line + unlinked line → fees spread → landed cost → purchase order
where = "china";
await page.goto(BASE + "/purchasing/china/new", { waitUntil: "networkidle" });
{
  const csv = `${OUT}/china-sheet.csv`;
  fs.writeFileSync(csv, "PROFORMA INVOICE\nItem No,Description,CTNS,PCS/CTN,Unit Price,CBM\nE2E-SKU-001,Rope test,2,10,19,0.05\nJC-9,涤纶排网 白色,3,50,10,0.2\nTOTAL,,5,,,\n");
  await page.fill("#cn-title", "Dec container E2E");
  await page.locator("[data-testid=cn-sheet]").setInputFiles(csv);
  await page.waitForSelector("text=/2 lines added from the sheet \\(1 linked to items\\)/", { timeout: 15000 }).catch(() => fail("china", "sheet upload message missing"));
  if ((await page.inputValue("#cn-rate")) !== "0.52") fail("china", `order rate should start from the CNY exchange rate (0.52), is ${await page.inputValue("#cn-rate")}`);
  await page.fill("#cn-ship", "100");
  await page.fill("#cn-cust", "30");
  await page.click("[data-testid=cn-s-shipped]");
  const sum = (await page.locator("[data-testid=cn-summary]").innerText()).replace(/\s+/g, " ");
  const row1 = (await page.locator('[data-testid=cn-lines] tr[data-code="E2E-SKU-001"]').innerText()).replace(/\s+/g, " ");
  if (!/1,107\.6 SAR/.test(sum) || !/0\.7 \/ 58 CBM/.test(sum)) fail("china", `summary: ${sum}`);
  else if (!/11\.19/.test(row1) || !/✓ E2E-SKU-001/.test(row1) || !/0\.5891/.test(sum)) fail("china", `landed rate / cost of the linked line: ${row1} | ${sum}`);
  else ok("China order: sheet read, code linked to our item, 0.7 / 58 CBM, landed rate (1880 + 250) ÷ 1880 × 0.52 = 0.5891 → 19 ¥ = 11.19 SAR per piece, total 1,107.6 SAR");
  // "Link to item" opens a search window, starts with the supplier code, finds our items by code or name
  await page.locator('[data-testid=cn-lines] tr[data-code="JC-9"] [data-testid=cn-link]').click();
  await page.locator("[data-testid=cn-link-dialog]").waitFor({ timeout: 5000 }).catch(() => fail("china", "link window didn't open"));
  if ((await page.inputValue("[data-testid=cn-link-search]").catch(() => "")) !== "JC-9") fail("china", "link search should start with the supplier code");
  await page.fill("[data-testid=cn-link-search]", "E2E-SKU");
  await page.waitForFunction(() => /E2E-SKU-001/.test(document.querySelector("[data-testid=cn-link-results]")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  if (!/E2E-SKU-001/.test(await page.locator("[data-testid=cn-link-results]").innerText().catch(() => ""))) fail("china", "link search finds nothing for E2E-SKU");
  else ok("link to item: a search window (code or name) with the matching items to pick");
  await page.keyboard.press("Escape");
  // fees in dollars: 130 USD × 3.75 = 487.5 SAR → total 977.6 + 487.5; back to riyals before saving
  await page.click("[data-testid=cn-fee-USD]");
  const usdTot = await page.locator("[data-testid=cn-total]").innerText();
  if (!/1,465\.1 SAR/.test(usdTot)) fail("china", `fees in USD should make the total 1,465.1 SAR: ${usdTot}`);
  else ok("fees can be typed in dollars (or yuan): 130 USD = 487.5 SAR, total 1,465.1 SAR");
  await page.click("[data-testid=cn-fee-SAR]");
  await Promise.all([page.waitForURL(/\/purchasing\/china\/[0-9a-f-]{36}\?ok=1/, { timeout: 20000 }), page.click("[data-testid=cn-save]")]);
  const back = (await page.locator('[data-testid=cn-lines] tr[data-code="JC-9"]').count()) === 1 && /1,107\.6 SAR/.test(await page.locator("[data-testid=cn-total]").innerText());
  if (!back) fail("china", "saved order doesn't show its lines / total again");
  // reorder: a new draft from this order; the linked item brings its saved China price (19), CBM and pieces per carton
  const cnUrl = page.url().split("?")[0];
  await page.click("[data-testid=cn-reorder]");
  await page.waitForURL(/\/purchasing\/china\/new\?from=/, { timeout: 20000 });
  const rLine = page.locator('[data-testid=cn-lines] tr[data-code="E2E-SKU-001"]');
  const rPrice = await rLine.locator('input[aria-label^="Price per piece"]').inputValue().catch(() => "");
  const rCbm = await rLine.locator('input[aria-label^="CBM/carton"]').inputValue().catch(() => "");
  if (rPrice !== "19" || rCbm !== "0.05" || !(await page.locator('[data-testid=cn-lines] tr[data-code="JC-9"]').count())) fail("china", `reorder should bring the lines with China price 19 and CBM 0.05: price ${rPrice}, cbm ${rCbm}`);
  else ok("reorder: a new China order from the old one, the item brings its China price (19 ¥) and CBM");
  await page.goto("/products?q=E2E-SKU-001".replace(/^/, BASE), { waitUntil: "networkidle" });
  await page.locator("tbody a").first().click();
  await page.waitForLoadState("networkidle");
  if ((await page.inputValue("#lg-cp").catch(() => "")) !== "19") fail("china", "linking on the China order didn't save the China price on the product");
  else ok("the China order taught the product its China price (19 ¥)");
  await page.goto(cnUrl, { waitUntil: "networkidle" });
  await page.click("[data-testid=cn-open-po]");
  await page.waitForURL(/\/purchasing\/[0-9a-f-]{36}$/, { timeout: 20000 });
  const po = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  if (!/Dec container E2E/.test(po) || !/Shipped/.test(po) || !(await page.locator("[data-testid=receive]").count())) fail("china", `purchase order of the China order: ${po.slice(0, 200)}`);
  else ok("the China order is a purchase order: shipped, ready to receive (landed cost becomes the item cost)");
  await page.goto(BASE + "/purchasing/china", { waitUntil: "networkidle" });
  if (!/Dec container E2E/.test(await page.locator("[data-testid=cn-table]").innerText().catch(() => ""))) fail("china", "China orders list doesn't show the order");
  // A5 carton sheets straight from the China order: cartons, pieces per carton and CBM as on the order
  await page.goto(cnUrl, { waitUntil: "networkidle" });
  await page.click("[data-testid=cn-cartons]");
  await page.waitForSelector("[data-testid=carton-table]", { timeout: 15000 }).catch(() => {});
  {
    const tbl = (await page.locator("[data-testid=carton-table]").innerText().catch(() => "")).replace(/\s+/g, " ");
    const n = Number(await page.locator("[data-testid=carton-count]").innerText().catch(() => "0"));
    const pvText = await page.frameLocator("[data-testid=carton-preview]").locator("body").innerText().catch(() => "");
    if (!(n >= 1) || !/E2E-SKU-001|Dec container E2E/.test(pvText + tbl) || !/m³/.test(tbl) || !/Carton/.test(pvText)) fail("china", `carton sheets for the China order: ${n} | ${tbl.slice(0, 200)} | ${pvText.slice(0, 160)}`);
    else ok(`A5 carton sheets for the China order: ${n} sheets, with pieces per carton and CBM from the order`);
  }
  // turn the China order into a purchase invoice in SAR: our code, qty, landed cost per piece, no pictures
  where = "china convert";
  await page.goto(cnUrl, { waitUntil: "networkidle" });
  await page.click("[data-testid=cn-convert]");
  await page.waitForURL(/\/purchasing\/china\/[0-9a-f-]{36}\/convert$/, { timeout: 20000 });
  const cvRows = (await page.locator("[data-testid=convert-lines] tbody").innerText()).replace(/\s+/g, " ");
  const cvGrand = await page.locator("[data-testid=convert-grand]").innerText();
  if (!/E2E-SKU-001/.test(cvRows) || !/\b20\b/.test(cvRows) || !/11\.19/.test(cvRows) || !/223\.80/.test(cvRows) || !/223\.80 SAR/.test(cvGrand)
    || (await page.locator('[data-testid=convert-lines] tr[data-linked="0"]').count()) !== 1 || (await page.locator("[data-testid=convert-lines] img").count())) fail("china convert", `review: ${cvRows} | ${cvGrand}`);
  else ok("convert review: our code, 20 pcs × 11.19 SAR = 223.80, the unlinked line marked red, no pictures");
  // without ticking "skip", the unlinked line stops it
  if (await page.locator("#cv-sup").count()) await page.locator("#cv-sup").selectOption({ index: 1 });
  await Promise.all([page.waitForURL(/\/convert\?err=unlinked/, { timeout: 20000 }), page.click("[data-testid=convert-form] button")]).catch(() => fail("china convert", "unlinked lines should stop the conversion"));
  if (await page.locator("#cv-sup").count()) await page.locator("#cv-sup").selectOption({ index: 1 });
  await page.check('input[name="skip_unlinked"]');
  await Promise.all([page.waitForURL(/\/purchasing\/[0-9a-f-]{36}\?ok=converted/, { timeout: 20000 }), page.click("[data-testid=convert-form] button")]).catch(() => fail("china convert", "conversion didn't open the purchase invoice"));
  const inv = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  if (!(await page.locator("[data-testid=po-converted]").count()) || !(await page.locator("[data-testid=po-from-china]").count()) || !/E2E-SKU-001/.test(inv) || !/11\.19/.test(inv) || !(await page.locator("[data-testid=receive]").count())) fail("china convert", `purchase invoice: ${inv.slice(0, 300)}`);
  else ok("China order → purchase invoice in SAR, ready to receive, links back to the China order");
  await page.goto(cnUrl, { waitUntil: "networkidle" });
  if (!(await page.locator("[data-testid=cn-converted]").count()) || (await page.locator("[data-testid=cn-save]").count()) || (await page.locator("[data-testid=cn-convert]").count())) fail("china convert", "converted China order should be locked and link to the invoice");
  else ok("the converted China order is locked and links to its purchase invoice");
}

// B2B: business order → deliver (out of stock, on the customer's account) → payment → invoiced
where = "b2b";
await page.goto(BASE + "/sales/b2b/new", { waitUntil: "networkidle" });
{
  await page.locator("#b2b-cust").fill("0559876543"); await page.locator("#b2b-cust").press("Enter");
  await page.locator("[data-testid=b2b-customer]").waitFor({ timeout: 15000 }).catch(() => fail("b2b", "customer not found by mobile"));
  await page.locator("#b2b-store").selectOption({ label: "Main Warehouse" });
  await page.locator("#b2b-ref").fill("CLUB-PO-9");
  const box = page.locator('input[aria-label="Scan or type SKU / name, then Enter"]');
  await box.fill("E2E-SKU-001"); await box.press("Enter");
  await page.locator('input[aria-label="Qty E2E-SKU-001"]').fill("3");
  await page.locator('input[aria-label="Price (incl. VAT) E2E-SKU-001"]').fill("115");
  await page.locator('input[aria-label="Disc. % E2E-SKU-001"]').fill("10");
  const tot = (await page.locator("[data-testid=b2b-totals]").innerText()).replace(/\s+/g, " ");
  if (!/Before VAT: 270\.00/.test(tot) || !/VAT: 40\.50/.test(tot) || !/Total: 310\.50/.test(tot)) fail("b2b", `totals preview: ${tot}`);
  await Promise.all([page.waitForURL(/\/sales\/b2b\/[0-9a-f-]{36}\?ok=1/, { timeout: 20000 }), page.click("[data-testid=b2b-save]")]);
  ok("B2B order: customer by mobile, 3 × 115 with 10% off = 310.50 (270.00 + 40.50 VAT)");
  // open it again without "?ok=1", so the next "saved" is this payment's
  const b2bUrl = page.url().split("?")[0];
  await page.goto(b2bUrl, { waitUntil: "networkidle" });
  await page.click("[data-testid=b2b-to-delivered]");
  await page.click("[data-testid=b2b-yes]");
  await page.waitForSelector("[data-testid=b2b-to-invoiced]", { timeout: 20000 }).catch(() => fail("b2b", "not delivered"));
  await page.locator("#bp-amount").fill("100");
  await Promise.all([page.waitForURL(/\?(ok=1|err=)/, { timeout: 20000 }), page.locator('[data-testid=b2b-pay] button:text-is("Add payment")').click()]);
  await page.waitForLoadState("networkidle");
  const money = (await page.locator("[data-testid=b2b-money]").innerText()).replace(/\s+/g, " ");
  if (!/Paid 100\.00/.test(money) || !/Left to pay 210\.50/.test(money)) fail("b2b", `after a payment of 100: ${money}`);
  else ok("deliver (taken from stock, on the customer's account), pay 100: 210.50 left");
  await page.click("[data-testid=b2b-to-invoiced]");
  await page.locator('input[aria-label="Invoice no."]').fill("INV-B2B-1");
  await page.click("[data-testid=b2b-yes]");
  await page.waitForFunction(() => !document.querySelector("[data-testid=b2b-steps]"), null, { timeout: 20000 }).catch(() => {});
  const det = await page.locator("main").innerText();
  if (!/INV-B2B-1/.test(det)) fail("b2b", "invoice no. not shown after 'Mark invoiced'");
  await page.goto(BASE + "/sales/b2b?status=invoiced", { waitUntil: "networkidle" });
  const list = (await page.locator("[data-testid=b2b-table]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/VIP Customer/.test(list) || !/310\.50/.test(list) || !/210\.50/.test(list)) fail("b2b", `list: ${list.slice(0, 200)}`);
  else ok("B2B list: the order is 'Invoiced', 310.50 total, 210.50 left to pay");
}


// recurring expenses: shop rent from last month → both months due/overdue → reminder on Home → pay one
where = "expenses";
await page.goto(BASE + "/purchasing/expenses", { waitUntil: "networkidle" });
{
  const now = new Date(Date.now() + 3 * 3600_000);
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  // budget view: the four numbers, money by type, the next 12 months; the add form has 4 boxes (the rest folded)
  for (const id of ["expense-totals", "expense-groups", "expense-months", "new-expense"]) if (!(await page.locator(`[data-testid=${id}]`).count())) fail("expenses", `missing ${id}`);
  if (await page.locator("#ex-kind-new").isVisible()) fail("expenses", "add form: details should be folded");
  await page.locator("#ex-name-new").fill("Shop rent E2E");
  await page.locator("#ex-amount-new").fill("3000");
  await page.locator("#ex-start-new").fill(prev);
  await page.locator("#ex-freq-new").selectOption("monthly");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('form:has(#ex-name-new) button:text-is("Save")').click()]);
  if (page.url().includes("err=")) fail("expenses", "save: " + decodeURIComponent(page.url().split("err=")[1]));
  const due = page.locator('[data-testid=expenses-due] tr[data-expense="Shop rent E2E"]');
  const n = await due.count();
  if (n < 2) fail("expenses", `rent from last month should be due twice (last month + this month), shows ${n}`);
  else ok("recurring expense: monthly shop rent from last month — 2 months due, the past one marked overdue");
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  if (!(await page.locator("[data-testid=expenses-reminder]").count())) fail("expenses", "no overdue reminder on Home");
  else ok("Home reminds about overdue recurring expenses");
  await page.goto(BASE + "/purchasing/expenses", { waitUntil: "networkidle" }); // fresh address, so the next "ok=1" is this payment
  await page.locator('[data-testid=expenses-due] tr[data-expense="Shop rent E2E"]').first().locator("summary").click();
  await page.locator('[data-testid=expenses-due] tr[data-expense="Shop rent E2E"]').first().locator('input[aria-label="Ref."]').fill("TRF-RENT-1");
  await Promise.all([page.waitForURL(/\?(ok=1|err=)/, { timeout: 20000 }), page.locator('[data-testid=expenses-due] tr[data-expense="Shop rent E2E"]').first().locator('button:text-is("Save payment")').click()]);
  const hist = await page.locator("[data-testid=expense-payments]").innerText().catch(() => "");
  const left = await page.locator('[data-testid=expenses-due] tr[data-expense="Shop rent E2E"]').count();
  if (!/TRF-RENT-1/.test(hist) || !/3000\.00/.test(hist) || left !== n - 1) fail("expenses", `after paying: payments "${hist.slice(0, 120)}", still due ${left}`);
  else ok("pay the oldest month: it leaves the due list and shows in payments");
  // occasional expense with a changing amount, and a one-off expense
  await page.locator("[data-testid=new-more] summary").click();
  await page.locator("#ex-name-new").fill("Insurance renewal E2E");
  await page.locator("#ex-amount-new").fill("1200");
  await page.locator("#ex-kind-new").selectOption("variable");
  await page.locator("#ex-freq-new").selectOption("occasional");
  const soonDay = new Date(Date.now() + 3 * 3600_000 + 3 * 86_400_000).toISOString().slice(0, 10);
  await page.locator("#ex-start-new").fill(soonDay);
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('form:has(#ex-name-new) button:text-is("Save")').click()]);
  const occ = await page.locator('[data-testid=expenses-due] tr[data-expense="Insurance renewal E2E"]').innerText().catch(() => "");
  if (!occ.includes(`${soonDay.slice(8, 10)}/${soonDay.slice(5, 7)}/${soonDay.slice(2, 4)}`) || !/≈ 1200\.00/.test(occ)) fail("expenses", `occasional estimate due on its date: ${occ.replace(/\s+/g, " ")}`);
  else ok("occasional expense with a changing amount: due once on its date, shown as an estimate (≈)");
  // yearly budget of a group: set it, see "within budget"
  {
    await page.goto(BASE + "/purchasing/expenses", { waitUntil: "networkidle" }); // fresh address, so the next "ok=1" is this save
    const g = page.locator('[data-testid=expense-groups] li[data-group="Other"]');
    await g.locator("summary").click();
    await g.locator('input[name=amount]').fill("100000");
    await Promise.all([page.waitForURL(/\?(ok=1|err=)/, { timeout: 20000 }), g.locator('button:text-is("Save")').click()]);
    if (page.url().includes("err=")) fail("expenses", "budget: " + decodeURIComponent(page.url().split("err=")[1]));
    const txt = await page.locator('[data-testid=expense-groups] li[data-group="Other"]').innerText().catch(() => "");
    if (!/Within budget/.test(txt) || !/100,000/.test(txt)) fail("expenses", `budget: ${txt.replace(/\s+/g, " ")}`);
    else ok("yearly budget per expense type: set it, shows how much is left");
  }
  // staff salaries: one button adds each employee with a monthly salary as a monthly expense under their name (twice → no repeats)
  await page.goto(BASE + "/purchasing/expenses", { waitUntil: "networkidle" });
  if (!(await page.locator("datalist#staff-names option").count())) fail("expenses", "staff names to pick from are missing");
  await Promise.all([page.waitForURL(/ok=staff/, { timeout: 20000 }), page.locator("[data-testid=staff-salaries] button").click()]);
  const firstN = Number(new URL(page.url()).searchParams.get("n"));
  await Promise.all([page.waitForURL(/ok=staff&n=0/, { timeout: 20000 }).catch(() => fail("expenses", "staff salaries added twice")), page.locator("[data-testid=staff-salaries] button").click()]);
  if (!(await page.locator("[data-testid=staff-added]").isVisible())) fail("expenses", "staff salaries: no message");
  else ok(`staff salaries added to recurring expenses by name (${firstN}), not repeated`);
  await page.goto(BASE + "/purchasing/expenses", { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelector("details:has([data-testid=one-off])")?.setAttribute("open", ""));
  await page.locator("#oo-name").fill("AC repair E2E");
  await page.locator("#oo-amount").fill("450");
  await Promise.all([page.waitForURL(/\?(ok=1|err=)/, { timeout: 20000 }), page.locator('form:has(#oo-name) button:text-is("Save")').click()]);
  if (!/AC repair E2E/.test(await page.locator("[data-testid=expense-payments]").innerText().catch(() => ""))) fail("expenses", "one-off expense not in payments");
  else ok("one-off expense recorded (not on the list)");
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  if (!(await page.locator("[data-testid=expenses-soon]").count())) fail("expenses", "Home doesn't show expenses due in the next 7 days");
  else ok("Home: reminder for expenses due in the next 7 days");
  await page.goto(BASE + "/purchasing/expenses/plan", { waitUntil: "networkidle" });
  const plan = await page.locator("[data-testid=plan-table]").innerText().catch(() => "");
  if (!/Shop rent E2E/.test(plan) || !/AC repair|Other expenses/.test(plan)) fail("expenses", `yearly plan: ${plan.replace(/\s+/g, " ").slice(0, 160)}`);
  else ok("yearly plan: each expense × 12 months (planned / paid) with one-off expenses");
  await page.goto(BASE + "/sales/reports/finance", { waitUntil: "networkidle" });
  const fin = (await page.locator("[data-testid=finance-table] tfoot").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/3450\.00/.test(fin)) fail("expenses", `financial report should show 3450.00 expenses paid this year: ${fin}`);
  else ok("yearly financial report: sales and costs month by month (expenses 3450.00 this year)");
}

// marketing: budget for this month → a campaign with typed spend → spent shows on the plan; Meta not connected here
where = "marketing";
await page.goto(BASE + "/marketing", { waitUntil: "networkidle" });
{
  const mo = new Date(Date.now() + 3 * 3600_000).getUTCMonth() + 1;
  await page.locator(`input[name="b:influencer:${mo}"]`).fill("3000");
  await page.locator(`input[name="b:meta:${mo}"]`).fill("1000");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('button:text-is("Save budget")').click()]);
  const tot = (await page.locator("[data-testid=mkt-totals]").innerText()).replace(/\s+/g, " ");
  if (!/Budget 4000\.00/.test(tot)) fail("marketing", `budget total: ${tot}`);
  else ok("marketing plan: budget per channel per month saved (4000 this month)");
  await page.goto(BASE + "/marketing/campaigns", { waitUntil: "networkidle" });
  if (!(await page.locator("[data-testid=meta-not-connected]").count())) fail("marketing", "no 'Meta not connected' note on the test site");
  await page.evaluate(() => document.querySelector("details:has([data-testid=new-campaign])")?.setAttribute("open", ""));
  await page.locator("#mc-name-new").fill("Endurance season influencers E2E");
  await page.locator("#mc-ch-new").selectOption("influencer");
  await page.locator("#mc-st-new").selectOption("active");
  await page.locator("#mc-budget-new").fill("3000");
  await page.locator("#mc-spend-new").fill("2500");
  await page.locator("#mc-code-new").fill("ENDURANCE10");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator('form:has(#mc-name-new) button:text-is("Save")').click()]);
  const row = await page.locator('[data-testid=campaigns-table] tr[data-campaign="Endurance season influencers E2E"]').innerText().catch(() => "");
  if (!/2500\.00/.test(row) || !/Running/.test(row)) fail("marketing", `campaign row: ${row.replace(/\s+/g, " ")}`);
  else ok("campaign saved: influencers, running, 2500 spent");
  await page.waitForLoadState("networkidle");
  const campHref = await page.locator('[data-testid=campaigns-table] tr[data-campaign="Endurance season influencers E2E"] a').first().getAttribute("href");
  await page.goto(BASE + campHref);
  await page.waitForURL(/\/marketing\/campaigns\/[0-9a-f-]{36}/, { timeout: 20000 });
  const nums = (await page.locator("[data-testid=campaign-numbers]").innerText()).replace(/\s+/g, " ");
  if (!/2500\.00/.test(nums)) fail("marketing", `campaign page numbers: ${nums}`);
  else ok("campaign page: budget, spent and sales in its dates");
  await page.goto(BASE + "/marketing", { waitUntil: "networkidle" });
  const inf = (await page.locator('[data-testid=mkt-plan] tr[data-channel=influencer]').innerText()).replace(/\s+/g, " ");
  if (!/2500/.test(inf)) fail("marketing", `plan should show 2500 spent on influencers: ${inf.slice(0, 160)}`);
  else ok("plan shows what was spent next to the budget, and marketing as % of sales");
}

// ---------------------------------------------------------------- cashier
where = "pos";
await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
{
  const tills = await page.locator("select").first().locator("option").allInnerTexts();
  if (!tills.some((x) => /Bulky/.test(x)) || !tills.some((x) => /Sports event/.test(x))) fail("pos", `sales points missing from the till's place list: ${tills.join(", ")}`);
  else ok("the till can open a shift at the sales points (Bulky, Sports event)");
}
await page.locator("select").first().selectOption({ label: "Riyadh Branch" });
await page.locator('input[inputmode="decimal"]').first().fill("100");
await page.click('button:text-is("Open shift")');
await page.waitForSelector("text=Shift open since", { timeout: 20000 });
ok("open a shift with 100 SAR in the drawer");
// start screen: big tiles, each named in both languages; Point of sale opens the till
await page.waitForSelector("[data-testid=pos-tiles]", { timeout: 15000 }).catch(() => {});
const tileTxt = await page.locator("[data-testid=pos-tiles]").innerText().catch(() => "");
for (const w of ["Point of sale", "نقاط بيع", "Collect payment", "تحصيل", "Return", "مرتجع", "Close shift", "إغلاق الوردية"]) if (!tileTxt.includes(w)) fail("pos", `start tile missing "${w}"`);
ok("cashier start screen: big tiles in English + Arabic");
await page.click("[data-tile=sell]");

async function scan(code) {
  const box = page.locator('input[placeholder*="Scan barcode"]');
  await box.fill(code);
  await box.press("Enter");
  await page.waitForSelector(`td:has-text("${code}")`, { timeout: 15000 }).catch(() => {});
}
await scan("E2E-ROPE-1");
await scan("E2E-ROPE-1"); // second scan → qty 2
await page.waitForFunction(() => document.querySelector("main table tbody tr input")?.value === "2", null, { timeout: 10000 }).catch(() => {});
const qtyVal = await page.locator("main table tbody tr input").first().inputValue();
if (qtyVal !== "2") fail("pos", `scanning twice should give qty 2, got ${qtyVal}`); else ok("scan adds items; scanning again increases the quantity");
const totalTxt = await page.locator("[data-testid=till-summary]").innerText();
if (!/70\.00/.test(totalTxt)) fail("pos", `total should be 70.00 (2 × 35): ${totalTxt.replace(/\s+/g, " ").slice(0, 160)}`); else ok("cart total 70.00 incl. VAT (net 60.87 + VAT 9.13)");
// the whole mobile typed → the customer comes up by itself (no Enter, no button)
await page.locator('input[placeholder="Mobile, name or customer no."]').first().fill("0551234567");
await page.waitForSelector("[data-testid=customer]", { timeout: 10000 }).then(() => ok("customer: typing the whole mobile brings them up by itself")).catch(() => fail("pos", "customer not found by mobile"));
await page.locator('label:has-text("Cash given") + input').fill("100");
await page.click('button:has-text("Pay SAR") >> visible=true');
await page.waitForSelector(".alert-ok, .alert-err", { timeout: 20000 });
const saleMsg = await page.locator(".alert-ok, .alert-err").first().innerText();
if (!/Sale complete — invoice BR01-\d{6}/.test(saleMsg) || !/Change: 30\.00/.test(saleMsg)) fail("pos", `sale: ${saleMsg}`);
else ok(`sale posted (${saleMsg.match(/BR01-\d{6}/)[0]}), change 30.00 from 100`);
const invoiceNo = saleMsg.match(/BR01-\d{6}/)?.[0];
const receiptHref = await page.locator('a:has-text("Print receipt")').getAttribute("href");
const rp = await ctx.newPage();
watch(rp, () => "receipt");
await rp.goto(BASE + receiptHref.replace("?print=1", ""), { waitUntil: "networkidle" });
const rTxt = await rp.locator("article").innerText();
// 310122393500003 = the VAT no. set in the company step above
for (const s of ["فاتورة ضريبية مبسطة", "Simplified Tax Invoice", "310122393500003", invoiceNo, "70.00", "9.13"]) if (!rTxt.includes(s)) fail("receipt", `missing "${s}"`);
if ((await rp.locator("article svg").count()) < 2) fail("receipt", "QR code or barcode missing");
else ok("80 mm receipt: bilingual title, VAT no., totals, ZATCA QR and Code 128 barcode");
await rp.close();

// item finder (search by columns): each column has its own match type
await page.click("[data-testid=column-search-open]");
const cs = page.locator("[data-testid=column-search]");
await cs.locator("[data-testid=finder-count]").waitFor({ timeout: 15000 }).catch(() => {});
if (!/First \d+ of \d+ items/.test(await cs.locator("[data-testid=finder-count]").innerText().catch(() => ""))) fail("pos", "item finder: count of items not shown");
await cs.locator('input[aria-label="Item name"]').fill("jump rope");                          // contains (default)
await cs.locator('select[aria-label="Code · Match"]').selectOption("ends");
await cs.locator('input[aria-label="Code"]').fill("rope-1");                                  // ends with
await page.waitForFunction(() => /E2E-ROPE-1/.test(document.querySelector("[data-testid=column-search] tbody")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
const csRow = await cs.locator("tbody tr").first().innerText().catch(() => "");
if (!/E2E-ROPE-1/.test(csRow) || !/35\.00/.test(csRow)) fail("pos", `item finder: ${csRow}`);
else ok("item finder: name contains + code ends with → the item, its price and stock here");
// price with / without VAT (its own permission): 35.00 with 15% VAT → 30.43 before VAT
await cs.locator('[data-testid=finder-vat] button:text-is("excl. VAT")').click().catch(() => {});
await page.waitForFunction(() => /30\.43/.test(document.querySelector("[data-testid=column-search] tbody tr")?.textContent ?? ""), null, { timeout: 15000 })
  .then(() => ok("item finder: price switched to without VAT (35.00 → 30.43)")).catch(() => fail("pos", "item finder: the without-VAT price is not shown"));
await cs.locator('[data-testid=finder-vat] button:text-is("incl. VAT")').click().catch(() => {});
await cs.locator("[data-testid=finder-tick]").first().check();
if (!/Add ticked items \(1\)/.test(await cs.locator("[data-testid=finder-add-ticked]").innerText().catch(() => ""))) fail("pos", "item finder: ticking a row does not offer “Add ticked items (1)”");
else ok("item finder: tick several items and add them together");
await cs.locator('button:text-is("Clear ticks")').click();
await cs.locator('select[aria-label="Code · Match"]').selectOption("starts");
await page.waitForFunction(() => /No items match/.test(document.querySelector("[data-testid=column-search]")?.textContent ?? ""), null, { timeout: 15000 })
  .then(() => ok("item finder: code starts with (no match for the end of a code)")).catch(() => fail("pos", "item finder: starts with should not match the end of a code"));
await cs.locator('select[aria-label="Code · Match"]').selectOption("contains");
await cs.locator('select[aria-label="Sale price · Match"]').selectOption("gt");
await cs.locator('input[aria-label="Sale price"]').fill("100");
await page.waitForFunction(() => /No items match/.test(document.querySelector("[data-testid=column-search]")?.textContent ?? ""), null, { timeout: 15000 })
  .then(() => ok("item finder: price greater than 100 → none")).catch(() => fail("pos", "item finder: price filter"));
await cs.locator('select[aria-label="Sale price · Match"]').selectOption("lte");
await cs.locator('input[aria-label="Sale price"]').fill("35");
await cs.locator("tbody tr[data-hit]").first().waitFor({ timeout: 15000 }).catch(() => {});
// ask the quantity: pick the item → quantity box → 3 in the cart
await cs.locator('label:has-text("Ask the quantity") input').check();
await cs.locator("tbody tr[data-hit]").first().click();
await cs.locator("[data-testid=finder-qty] input").fill("3");
await cs.locator('[data-testid=finder-qty] button:text-is("Add")').click();
await page.waitForFunction(() => [...document.querySelectorAll("main table tbody tr input")].some((x) => x.value === "3"), null, { timeout: 10000 })
  .then(() => ok("item finder: ask the quantity → 3 added to the cart")).catch(() => fail("pos", "item finder: quantity not added"));
await cs.locator('button:text-is("Close the finder")').click();
// the VIP customer: the rope's price changes to the VIP price, the server accepts it
await page.locator('input[placeholder="Mobile, name or customer no."]').first().fill("0559876543");
await page.waitForSelector("[data-testid=customer-level]", { timeout: 10000 }).catch(() => fail("pos", "customer's price level not shown"));
await page.waitForFunction(() => /90\.00/.test(document.querySelector("[data-testid=till-summary]")?.textContent ?? ""), null, { timeout: 10000 })
  .then(() => ok("customer on VIP level: 3 × 30.00 = 90.00 at the till")).catch(async () => fail("pos", `VIP total: ${(await page.locator("[data-testid=till-summary]").innerText()).replace(/\s+/g, " ").slice(0, 160)}`));
{
  const bp = await page.locator("[data-testid=base-price]").first().innerText().catch(() => "");
  if (!/was 35\.00/.test(bp)) fail("pos", `the normal price should show under the VIP price: "${bp}"`);
  else ok("the till shows the normal price (35.00, crossed out) under the customer's price");
}
await page.locator('label:has-text("Cash given") + input').fill("90");
await page.click('button:has-text("Pay SAR") >> visible=true');
await page.waitForSelector(".alert-ok, .alert-err", { timeout: 20000 });
const vipMsg = await page.locator(".alert-ok, .alert-err").first().innerText();
if (!/Sale complete/.test(vipMsg)) fail("pos", `VIP sale: ${vipMsg}`); else ok("VIP sale accepted by the server at the level price");

// hold a sale, start empty, resume it; see the item's stock in every store
await scan("E2E-ROPE-1");
await page.click("[data-testid=hold-sale]");
await page.waitForFunction(() => !document.querySelector("main table tbody tr input"), null, { timeout: 10000 })
  .then(() => ok("hold a sale: the cart empties for the next customer")).catch(() => fail("pos", "hold: the cart was not emptied"));
await page.click("[data-testid=held-open]");
{
  const hl = await page.locator("[data-testid=held-list]").innerText().catch(() => "");
  if (!/1 items · \d+\.\d\d/.test(hl)) fail("pos", `held sales list: ${hl.replace(/\s+/g, " ").slice(0, 160)}`);
  await page.locator("[data-testid=held-resume]").first().click();
  await page.waitForSelector('main table tbody td:has-text("E2E-ROPE-1")', { timeout: 10000 })
    .then(() => ok("held sales list → resume brings the sale back to the cart")).catch(() => fail("pos", "resume: the held sale did not come back"));
}
await page.locator("[data-testid=stock-elsewhere]").first().click();
await page.waitForFunction(() => /Riyadh Branch/.test(document.querySelector("[data-testid=stock-elsewhere-list]")?.textContent ?? ""), null, { timeout: 15000 })
  .then(() => ok("cart line: stock of the item in every store")).catch(async () => fail("pos", `stock in every store: ${await page.locator("[data-testid=stock-elsewhere-list]").innerText().catch(() => "none")}`));
if ((await page.locator("[data-testid=pay-methods] [data-paymethod]").count()) < 1) fail("pos", "payment method buttons missing"); else ok("payment method buttons (← → to move, Enter in the amount pays)");
await page.click("[data-testid=hold-sale]"); // park it again so the shift's cash count below stays the same

// "payment only on the Collect screen" (company setting, on by default for the shop): Point of sale only enters items
{
  const setCollectOnly = async (on) => {
    await page.goto(BASE + "/company", { waitUntil: "networkidle" });
    await page.locator("[data-testid=collect-only]").setChecked(on);
    await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
    await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
    await page.click("[data-tile=sell]");
  };
  await setCollectOnly(true);
  const sb = await page.locator("[data-testid=till-save] >> visible=true").innerText().catch(() => "");
  const pays = await page.locator("[data-testid=pay-methods]").count();
  if (!/Save quotation #\d+/.test(sb) || /\bPay\b/.test(sb) || pays) fail("pos", `collect only: Point of sale should save with a number, no payment (${sb}, pay buttons ${pays})`);
  else ok("setting 'payment only on Collect': Point of sale saves the items with a number, no payment part");
  await setCollectOnly(false);
  const sb2 = await page.locator("[data-testid=till-save] >> visible=true").innerText().catch(() => "");
  if (!/\bPay\b/.test(sb2) || /Save quotation/.test(sb2)) fail("pos", `collect only off: Point of sale should pay again (${sb2})`);
}
// quotation at the desk → collect at the cashier
await page.click('button:text-is("Quotation")');
{
  // the save button sits next to "All" with the quotation number it should take and the total
  const sb = await page.locator("[data-testid=till-save] >> visible=true").innerText().catch(() => "");
  if (!/Save quotation #\d+/.test(sb)) fail("pos", `save button without the next quotation number: "${sb}"`);
  else ok(`desk: save button next to "All" shows the next quotation number (${sb.match(/#\d+/)[0]})`);
}
await scan("E2E-ROPE-1");
{
  // after a scan the quantity box of that line has the focus; Enter goes back to the code box
  const focusedQty = await page.evaluate(() => document.activeElement?.hasAttribute("data-qty"));
  await page.keyboard.press("Enter");
  const backToCode = await page.evaluate(() => document.activeElement?.hasAttribute("data-code-box"));
  if (!focusedQty || !backToCode) fail("pos", `qty in the line after a scan (${focusedQty}), Enter back to the code (${backToCode})`);
  else ok("after a scan: type the quantity in the line, Enter goes back to the code box");
  // 0 then Enter opens the search by columns (and closes it again)
  await page.locator("[data-code-box]").fill("0");
  await page.locator("[data-code-box]").press("Enter");
  const opened = await page.locator("[data-testid=column-search]").isVisible().catch(() => false);
  await page.locator("[data-code-box]").fill("0");
  await page.locator("[data-code-box]").press("Enter");
  if (!opened || (await page.locator("[data-testid=column-search]").isVisible().catch(() => false))) fail("pos", "0 then Enter should open / close the search by columns");
  else ok("0 then Enter opens and closes the search by columns");
  // this branch's stock on the line (coloured), and a comment on the quotation
  if (!(await page.locator("[data-testid=line-stock]").count())) fail("pos", "the branch stock is not shown on the line");
  else ok("each line shows this branch's stock");
  // a new mobile: "+ Add" registers the customer, then their name is typed under it
  await page.locator('input[placeholder="Mobile, name or customer no."]').first().fill("0501239876");
  await page.waitForSelector("[data-testid=add-customer]", { timeout: 10000 }).catch(() => {});
  if (!(await page.locator("[data-testid=add-customer]").count())) fail("pos", "new mobile: no \"+ Add\"");
  else {
    await page.click("[data-testid=add-customer]");
    await page.locator("[data-testid=customer-name]").fill("New Customer E2E");
    await page.locator('[data-testid=customer-name] + button').click();
    await page.waitForFunction(() => /New Customer E2E/.test(document.querySelector("[data-testid=customer]")?.textContent ?? ""), null, { timeout: 10000 })
      .then(() => ok("new mobile → \"+ Add\" → the customer is added, then their name (only the name shows)")).catch(() => fail("pos", "new customer: name not saved"));
  }
  await page.click("[data-testid=tool-note]");
  await page.locator("[data-testid=till-note]").fill("deliver Thursday e2e");
}
const qSaveTxt = await page.locator("[data-testid=till-save] >> visible=true").innerText().catch(() => "");
await page.keyboard.press("F6"); // F6 saves
await page.waitForSelector('.alert-ok:has-text("number"), .alert-err', { timeout: 20000 });
const qMsg = await page.locator(".alert-ok, .alert-err").first().innerText();
const qNo = qMsg.match(/number (\d+)/)?.[1];
if (!qNo) fail("pos", `quotation: ${qMsg}`); else ok(`desk quotation saved (#${qNo})`);
{
  const href = await page.locator("[data-testid=msg-link]").first().getAttribute("href").catch(() => null);
  if (!href || !/^\/sales\/quotes\/[0-9a-f-]{36}\?print=1$/.test(href)) fail("pos", `quotation: no print link (${href})`);
  else {
    const qp = await ctx.newPage();
    await qp.addInitScript(() => { window.print = () => { window.__printed = true; }; });
    await qp.goto(BASE + href, { waitUntil: "networkidle" });
    await qp.waitForTimeout(800);
    const txt = await qp.locator("[data-testid=quote-lines]").innerText().catch(() => "");
    const pics = await qp.locator("[data-testid=quote-lines] tbody td.cell-media").count();
    const printed = await qp.evaluate(() => Boolean(window.__printed));
    if (!/E2E-ROPE-1/.test(txt) || pics < 1 || !/Picture/i.test(txt) || !printed) fail("pos", `quotation page: ${txt.replace(/\s+/g, " ").slice(0, 200)} pics=${pics} printed=${printed}`);
    else if (!/deliver Thursday e2e/.test(await qp.locator("[data-testid=quote-note]").innerText().catch(() => ""))) fail("pos", "the comment typed at the till is not on the quotation");
    else if (!qSaveTxt.includes(`#${qNo}`)) fail("pos", `the save button said "${qSaveTxt}" but the quotation got #${qNo}`);
    else ok("quotation opens on the website with a picture column and prints (A4 / PDF / Excel from the Print menu)");
    await qp.goto(BASE + "/sales?tab=quotes", { waitUntil: "networkidle" });
    if (!(await qp.locator("[data-testid=quotes-list]").innerText()).includes(`#${qNo}`)) fail("sales", "quotation not in Sales → Quotations"); else ok("Sales → Quotations lists it");
    await qp.close();
  }
}
await page.click('button:text-is("Collect")');
await page.locator('input[placeholder="Quotation #"]').fill(qNo ?? "0");
await page.click('button:text-is("Load")');
await page.waitForSelector("table tbody tr", { timeout: 15000 });
await page.click('button:has-text("Pay SAR") >> visible=true');
await page.waitForSelector(".alert-ok, .alert-err", { timeout: 20000 });
const cMsg = await page.locator(".alert-ok, .alert-err").first().innerText();
if (!/Sale complete/.test(cMsg)) fail("pos", `collect: ${cMsg}`); else ok("quotation collected at the cashier → invoice");

// two quotations of one customer → the cashier adds the second with one press (then they are cancelled, the drawer is unchanged)
{
  const mergeNos = [];
  for (let k = 0; k < 2; k++) {
    await page.click('button:text-is("Quotation")');
    await scan("E2E-ROPE-1");
    await page.locator('input[placeholder="Mobile, name or customer no."]').first().fill("0551234567");
    await page.waitForSelector("[data-testid=customer]", { timeout: 10000 }).catch(() => {});
    await page.keyboard.press("F6");
    await page.waitForSelector('.alert-ok:has-text("number"), .alert-err', { timeout: 20000 });
    const m = (await page.locator(".alert-ok, .alert-err").first().innerText()).match(/number (\d+)/)?.[1];
    if (m) mergeNos.push(m);
    await page.waitForTimeout(500);
  }
  if (mergeNos.length !== 2) fail("pos", `merge: could not save two quotations (${mergeNos.join(",")})`);
  else {
    await page.click('button:text-is("Collect")');
    await page.waitForSelector("[data-waiting]", { timeout: 10000 }).catch(() => {});
    const waitTxt = await page.locator("[data-waiting]").allInnerTexts();
    await page.locator('input[placeholder="Quotation #"]').fill(mergeNos[0]);
    await page.click('button:text-is("Load")');
    await page.waitForSelector("[data-testid=add-customer-quote]", { timeout: 15000 }).catch(() => {});
    const chips = await page.locator("[data-testid=add-customer-quote]").allInnerTexts();
    if (!chips.some((c) => c.includes(`#${mergeNos[1]}`))) fail("pos", `merge: the customer's other quotation is not offered (${chips.join(" | ")}; waiting: ${waitTxt.join(" | ").slice(0, 200)})`);
    else {
      await page.locator("[data-testid=add-customer-quote]", { hasText: `#${mergeNos[1]}` }).click();
      await page.waitForTimeout(800);
      const badges = await page.locator(".badge-blue").allInnerTexts();
      const rows = await page.locator("[data-testid=till-summary]").innerText().catch(() => "");
      if (!badges.includes(`#${mergeNos[0]}`) || !badges.includes(`#${mergeNos[1]}`)) fail("pos", `merge: both quotations should be on the receipt (${badges.join(",")})`);
      else if (!/70\.00/.test(rows)) fail("pos", `merge: total should be 70.00 (35 + 35): ${rows.replace(/\s+/g, " ").slice(0, 160)}`);
      else ok("collect: the same customer's other quotation is offered; one press puts both on one receipt (70.00)");
    }
    await page.locator('button:text-is("Cancel quotation")').click();
    await page.waitForSelector(".alert-ok, .alert-err", { timeout: 15000 });
  }
}

// return with receipt
await page.click('button:text-is("Return")');
// find the receipt from the past receipts list (search by part of its number)
await page.click("[data-testid=past-open]");
await page.locator('[data-testid=past-receipts] input[placeholder*="Receipt no."]').fill((invoiceNo ?? "").slice(-4));
await page.locator('[data-testid=past-receipts] button:text-is("Find")').click();
await page.waitForSelector("[data-testid=past-list] button", { timeout: 15000 }).catch(() => {});
{
  const pl = await page.locator("[data-testid=past-list]").innerText().catch(() => "");
  if (!pl.includes(invoiceNo ?? "-")) fail("pos", `past receipts: ${pl.replace(/\s+/g, " ").slice(0, 160)}`);
  else ok("return screen: past receipts search finds the invoice");
}
await page.locator(`[data-testid=past-list] button:has-text("${invoiceNo}")`).first().click();
await page.waitForSelector("table tbody tr", { timeout: 15000 });
await page.locator("table tbody tr input").first().fill("1");
await page.click('button:text-is("Refund")');
await page.waitForSelector(".alert-ok, .alert-err", { timeout: 20000 });
const rMsg = await page.locator(".alert-ok, .alert-err").first().innerText();
if (!/credit note BR01-CN-\d{6}/.test(rMsg) || !/35\.00/.test(rMsg)) fail("pos", `return: ${rMsg}`); else ok("return with receipt → credit note, refund 35.00");

// expenses screen: record one, see it in this shift's list
await page.click('button:text-is("Expenses")');
const exv = page.locator("[data-testid=expenses]");
await exv.locator("select").first().selectOption({ label: "Transport" });
await exv.locator("input[inputmode=decimal]").fill("5");
await exv.locator("input:not([inputmode])").first().fill("taxi e2e");
await exv.locator('button:text-is("Save expense")').click();
await page.waitForFunction(() => /taxi e2e/.test(document.querySelector("[data-testid=expenses]")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
const exTxt = await exv.innerText();
if (!/taxi e2e/.test(exTxt) || !/Total:\s*5\.00/.test(exTxt)) fail("pos", `expenses: ${exTxt.replace(/\s+/g, " ").slice(0, 200)}`);
else ok("expense recorded from the Expenses screen; listed with this shift's total 5.00");
// pay a supplier from the drawer: type "Supplier payment" → choose the supplier → it is on their account too
await exv.locator("select").first().selectOption({ label: "Supplier payment" });
await exv.locator("[data-testid=expense-supplier]").selectOption({ label: "Nile Supplies E2E" });
await exv.locator("input[inputmode=decimal]").fill("50");
await exv.locator("input:not([inputmode])").first().fill("cash to driver e2e");
await exv.locator('button:text-is("Save expense")').click();
await page.waitForFunction(() => /Total:\s*55\.00/.test(document.querySelector("[data-testid=expenses]")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
const supTxt = await exv.innerText();
if (!/Supplier payment · Nile Supplies E2E/.test(supTxt) || !/Total:\s*55\.00/.test(supTxt)) fail("pos", `supplier payment from the drawer: ${supTxt.replace(/\s+/g, " ").slice(0, 220)}`);
else ok("cashier pays a supplier from the drawer: listed with the supplier, drawer total 55.00");

// cash out, close shift
await page.click('button:text-is("Drawer")'); // drawer panel: Cash out is the first choice
await page.locator('input[placeholder="Amount"]').fill("10");
await page.locator('input[placeholder="Reason"]').fill("e2e");
await page.click('section >> button:text-is("Save")');
await page.waitForSelector(".alert-ok, .alert-err", { timeout: 15000 });
ok("cash out recorded");
await page.click('button:text-is("Close shift")');
// expected: 100 + 70 + 90 (VIP) + 35 (quotation, paid cash) − 35 (refund) − 5 (expense) − 50 (paid to a supplier) − 10 (cash out) = 195
await page.locator('input[placeholder*="Counted cash"]').fill("195");
await page.locator('section >> button:text-is("Close shift")').click();
await page.waitForSelector("text=Shift closed", { timeout: 15000 });
const closeTxt = await page.locator(".alert-ok").first().innerText();
if (!/Expected cash 195\.00/.test(closeTxt) || !/Difference 0\.00/.test(closeTxt)) fail("pos", `close: ${closeTxt}`); else ok("close shift: expected 195.00 (after the expense and the supplier payment) = counted, difference 0.00");

// daily cash sheet: type the day blind → change it (no PIN yet: owner may) → set a PIN → wrong PIN refused → right PIN → month vs till
where = "cash sheet";
await page.goto(BASE + "/pos/cash-sheet", { waitUntil: "networkidle" });
await page.locator("#cs-loc").selectOption({ label: "Riyadh Branch" });
await Promise.all([page.waitForURL(/loc=/, { timeout: 15000 }), page.locator('form[action="/pos/cash-sheet"] button').click()]);
{
  const sheetUrl = page.url().split("&ok=")[0];
  // open the clean page, type, send, and wait for this save's answer (ok=1 or err=…)
  const send = async (fill) => {
    await page.goto(sheetUrl, { waitUntil: "networkidle" });
    await fill();
    await Promise.all([page.waitForURL(/[?&](ok=1|err=)/, { timeout: 20000 }), page.locator("[data-testid=cash-sheet-form] button").last().click()]);
    return { url: page.url(), msg: await page.locator(".alert-err, .alert-ok").first().innerText().catch(() => "") };
  };
  const blind = await page.locator("main").innerText();
  if (/195/.test(blind) || /Till:/.test(blind)) fail("cash sheet", "the entry page shows the till's numbers (should be blind)");
  const s1 = await send(() => page.locator("#cs-cash").fill("190"));
  if (!s1.url.includes("ok=1")) fail("cash sheet", `save: ${s1.url}`); else ok("daily cash sheet: cashier types the day blind (the till's numbers are hidden)");
  const s2 = await send(() => page.locator("#cs-cash").fill("195"));
  if (!s2.url.includes("ok=1")) fail("cash sheet", `change without a PIN set (owner): ${s2.url}`);
  await page.goto(BASE + "/pos/cash-sheet/month?" + sheetUrl.split("?")[1].replace(/&?day=[^&]*/, ""), { waitUntil: "networkidle" });
  await page.locator('[data-testid=cash-sheet-pin] input[name=pin]').fill("4321");
  await Promise.all([page.waitForURL(/ok=pin|err=/, { timeout: 20000 }), page.locator("[data-testid=cash-sheet-pin] button").click()]);
  if (!page.url().includes("ok=pin")) fail("cash sheet", `set PIN: ${page.url()}`);
  const month = (await page.locator("[data-testid=cash-sheet-month] tbody").innerText()).replace(/\s+/g, " ");
  if (!/195\.00 195\.00 0\.00 195\.00 0\.00/.test(month)) fail("cash sheet", `month vs till: ${month.slice(0, 220)}`);
  else ok("cash sheet month: typed 195.00 next to the till's expected 195.00, difference 0.00");
  const w = await send(async () => { await page.locator("#cs-cash").fill("200"); await page.locator("#cs-pin").fill("1111"); });
  const r = await send(async () => { await page.locator("#cs-cash").fill("195"); await page.locator("#cs-pin").fill("4321"); });
  if (!/Wrong PIN/.test(w.msg) || !r.url.includes("ok=1")) fail("cash sheet", `PIN to change a saved day: wrong → "${w.msg}", right → ${r.url}`);
  else ok("changing a saved day needs the branch's cash sheet PIN: wrong PIN refused, right PIN saves");
}

// permissions page: search box hides rows that don't match
where = "permissions search";
await page.goto(BASE + "/permissions?role=manager", { waitUntil: "networkidle" });
{
  const all = await page.locator("tr[data-perm]:visible").count();
  await page.locator("[data-testid=perm-search]").fill("cash sheet");
  const some = await page.locator("tr[data-perm]:visible").count();
  if (!(some > 0 && some < all)) fail("permissions", `search: ${all} rows → ${some}`);
  else ok(`permissions page search: "cash sheet" shows ${some} of ${all} permissions`);
}
// sales report: branches compared item by item
await page.goto(BASE + "/sales/reports/sales?from=2020-01-01", { waitUntil: "networkidle" });
{
  const cmp = await page.locator("#branch-compare").innerText().catch(() => "");
  if (!/compared item by item/i.test(cmp) || !/E2E-ROPE-1/.test(cmp)) fail("reports", `branches compared item by item: ${cmp.slice(0, 200)}`);
  else ok("sales report: branches compared item by item (one column per branch)");
}
// activity log: plain names next to the codes
await page.goto(BASE + "/audit", { waitUntil: "networkidle" });
if (!/Sale at the till|Customer added|Item added/.test(await page.locator("table").first().innerText())) fail("audit", "activity log: actions not named in words");
else ok("activity log: every action has a plain name (codes kept small underneath)");

// staff evaluation: owner sets a target and a rating → a score (70% numbers + 30% rating)
where = "evaluations";
await page.goto(BASE + "/staff/evaluations", { waitUntil: "networkidle" });
{
  const ev = page.locator("[data-testid=evaluations]");
  const first = ev.locator("tbody tr[data-person]").first();
  if (!(await first.count())) fail("evaluations", "no staff listed for the branch");
  else {
    await first.locator('input[name^="t:"]').fill("100");
    await first.locator('input[name^="r:"]').fill("80");
    const who = await first.getAttribute("data-person");
    await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), ev.locator("[data-testid=eval-save]").click()]);
    const row = page.locator(`[data-testid=evaluations] tbody tr[data-person="${who}"]`);
    const total = Number(await row.locator("[data-testid=eval-total]").innerText().catch(() => "NaN"));
    if (!page.url().includes("ok=1") || !(total >= 24 && total <= 100)) fail("evaluations", `save → ${page.url()} total ${total}`);
    else ok(`staff evaluation: target + rating → score ${total} (70% numbers + 30% rating)`);
  }
}

// items linked to a supplier (paste codes: one found, one not) → supplier reorder → draft purchase order
where = "supplier items";
await page.goto(BASE + "/purchasing/suppliers", { waitUntil: "networkidle" });
{
  await page.evaluate(() => document.querySelector("details:has([data-testid=new-supplier])")?.setAttribute("open", ""));
  await page.locator("#sup-name").fill("Link Test Supplier E2E");
  await Promise.all([page.waitForURL(/\/purchasing\/suppliers\/[0-9a-f-]{36}\?/, { timeout: 20000 }), page.locator('form:has(#sup-name) button:text-is("Save")').click()]);
  const supUrl = page.url().split("?")[0];
  await page.locator("#li-codes").fill("E2E-ROPE-1\nNOPE-999");
  await Promise.all([page.waitForURL(/ok=linked|err=/, { timeout: 20000 }), page.locator('[data-testid=link-codes] button').click()]);
  const items = await page.locator("[data-testid=supplier-items]").innerText();
  if (!page.url().includes("n=1") || !/NOPE-999/.test(items) || !(await page.locator("[data-testid=supplier-items] tr[data-item]").count())) fail("supplier items", `link by codes: ${page.url()} | ${items.slice(0, 200)}`);
  else ok("supplier items: pasted codes linked (unknown code listed), the item is marked main supplier");
  await page.goto(supUrl + "?all=1#reorder", { waitUntil: "networkidle" });
  const q = page.locator("[data-testid=supplier-reorder] input[name^='q:']").first();
  if (!(await q.count())) fail("supplier items", "reorder: no rows");
  else {
    await q.fill("2");
    await Promise.all([page.waitForURL(/\/purchasing\/[0-9a-f-]{36}\?ok=1|err=/, { timeout: 20000 }), page.locator("[data-testid=reorder-create]").click()]);
    if (!/\/purchasing\/[0-9a-f-]{36}/.test(page.url()) || !/E2E-ROPE-1/.test(await page.locator("main").innerText())) fail("supplier items", `reorder → ${page.url()}`);
    else ok("supplier reorder: typed quantities become a draft purchase order for that store");
  }
  // the item's page shows its supplier
  await page.goto(ropeUrl, { waitUntil: "networkidle" });
  if (!/Link Test Supplier E2E/.test(await page.locator("[data-testid=product-suppliers]").innerText().catch(() => ""))) fail("supplier items", "item page does not list its supplier");
  else ok("item page: lists its suppliers (main one marked)");
  // item photos: upload from the phone/computer (made smaller first), then copy it to codes matching a pattern
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64");
  await page.locator("[data-testid=photo-input]").setInputFiles({ name: "rope.png", mimeType: "image/png", buffer: png });
  await page.waitForSelector("[data-testid=photos-msg]", { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=photo] img")].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20000 }).catch(() => {});
  const shown = await page.locator("[data-testid=photo] img").evaluateAll((els) => els.filter((i) => i.naturalWidth > 0).length);
  const pmsg = await page.locator("[data-testid=photos-msg]").innerText().catch(() => "");
  if (!shown || !/added/i.test(pmsg)) fail("item photos", `upload: shown=${shown} msg=${pmsg}`);
  else ok("item photos: a photo uploads (made smaller first) and shows on the item");
  await page.locator("[data-testid=photo-pattern]").fill("E2E-*");
  await Promise.all([page.waitForURL(/ok=copied|err=/, { timeout: 20000 }), page.locator("[data-testid=photo-copy-go]").click()]);
  const cmsg = await page.locator("[data-testid=photos-msg]").innerText().catch(() => "");
  if (!/ok=copied/.test(page.url()) || !/copied to \d+ items/i.test(cmsg)) fail("item photos", `copy by pattern: ${page.url()} | ${cmsg}`);
  else ok(`item photos: copied to codes matching a pattern (${cmsg.trim()})`);
  // warehouse map: build an aisle (3 bays × 2 levels, 100×50×40 cm), put an item on a place, find it
  await page.goto(BASE + "/stock/map", { waitUntil: "networkidle" });
  {
    const add = page.locator("[data-testid=map-add-aisle]");
    await add.locator("input[name=aisle]").fill("E2E");
    await add.locator("input[name=bays]").fill("3");
    await add.locator("input[name=levels]").fill("2");
    await add.locator("input[name=length_cm]").fill("100");
    await add.locator("input[name=width_cm]").fill("50");
    await add.locator("input[name=height_cm]").fill("40");
    await Promise.all([page.waitForURL(/ok=aisle|err=/, { timeout: 20000 }), add.locator("button.btn-primary").click()]);
    const tot = (await page.locator("[data-testid=map-totals]").innerText()).replace(/\s+/g, " ");
    if (!/: 6\b/.test(tot) || !/1\.2 CBM/.test(tot)) fail("warehouse map", `aisle: ${page.url()} | ${tot}`);
    else ok("warehouse map: an aisle of 3 bays × 2 levels → 6 places, 1.2 CBM");
    await page.locator('[data-place="E2E-02-1"]').click();
    await page.waitForSelector("[data-testid=map-place]", { timeout: 15000 }).catch(() => {});
    await page.locator("[data-testid=map-put] input[name=code]").fill("E2E-ROPE-1");
    await Promise.all([page.waitForURL(/ok=item_on|err=/, { timeout: 20000 }), page.locator("[data-testid=map-put] button").click()]);
    const items = await page.locator("[data-testid=map-items]").innerText().catch(() => "");
    await page.goto(BASE + "/stock/map?q=E2E-ROPE-1", { waitUntil: "networkidle" });
    const where = await page.locator("[data-testid=map-found]").innerText().catch(() => "");
    if (!/E2E-ROPE-1/.test(items) || !/E2E-02-1/.test(where)) fail("warehouse map", `item: ${items.slice(0, 120)} | ${where}`);
    else ok("warehouse map: item put on place E2E-02-1, and finding its code shows that place");
  }
}

// after saving, back to where you came from: the list with the same search and scroll position, "Saved" shown
where = "return after save";
await page.goto(BASE + "/products?q=E2E-ROPE", { waitUntil: "networkidle" });
{
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.waitForTimeout(300);
  await Promise.all([page.waitForURL(/\/products\/[0-9a-f-]{36}/, { timeout: 15000 }), page.locator('main a[href^="/products/"]').filter({ hasText: /rope/i }).first().click()]);
  await page.waitForLoadState("networkidle");
  await page.locator('button:text-is("Save changes")').click();
  await page.waitForURL((u) => u.pathname === "/products" && u.search.includes("q=E2E-ROPE"), { timeout: 20000 }).catch(() => {});
  const toast = await page.locator("[data-testid=saved-toast]").innerText({ timeout: 5000 }).catch(() => "");
  const u = new URL(page.url());
  if (u.pathname !== "/products" || u.searchParams.get("q") !== "E2E-ROPE" || !/Saved/.test(toast)) fail("return after save", `after saving the item: ${page.url()} toast=${toast}`);
  else ok("after saving an item: back on the product list with the same search, \"Saved\" shown");
}

// items list: one row per item with a search box under each column; a tap opens the item card (sections + stock per location)
where = "items list";
await page.goto(BASE + "/products", { waitUntil: "networkidle" });
{
  const cs = page.locator("[data-testid=column-search]");
  await cs.locator('input[aria-label="Code"]').fill("E2E-ROPE-1").catch(() => fail("items list", "no search box under the Code column"));
  await page.waitForFunction(() => /E2E-ROPE-1/.test(document.querySelector("[data-testid=column-search] tbody")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
  const head = await cs.locator("thead").innerText().catch(() => "");
  if (!/Stock \(all locations\)/i.test(head) || !/Cost/i.test(head)) fail("items list", `columns: ${head.replace(/\s+/g, " ")}`);
  await Promise.all([page.waitForURL(/\/products\/[0-9a-f-]{36}/, { timeout: 15000 }).catch(() => {}), cs.locator("tbody tr[data-hit]").first().click()]);
  await page.waitForLoadState("networkidle");
  const parts = await page.locator("[data-testid=card-item], [data-testid=card-storage], [data-testid=card-stock]").count();
  if (!/\/products\/[0-9a-f-]{36}/.test(page.url()) || parts !== 3) fail("items list", `item card did not open with its parts: ${page.url()} (${parts})`);
  else if (!(await page.locator("[data-testid=card-stock-chip]").count())) fail("items list", "item card: stock per location not shown");
  else ok("items list: code search → tap → item card with item, storage and stock per location");
  await page.goto(BASE + "/products?view=detail", { waitUntil: "networkidle" });
  if (!(await page.locator("tbody a[href^='/products/']").count())) fail("items list", "detailed view shows no products");
}

// leaving a page with unsaved changes asks: save, don't save, or stay
where = "unsaved changes";
{
  await page.goto(ropeUrl, { waitUntil: "networkidle" });
  const nameAr = page.locator('input[name="name_ar"]');
  const leave = () => page.evaluate(() => { const a = [...document.querySelectorAll('a[href="/customers"]')][0]; a?.click(); return !!a; });
  await nameAr.fill("حبل قفز معدّل");
  await leave();
  const shown = await page.locator("[data-testid=unsaved-dialog]").isVisible({ timeout: 5000 }).catch(() => false);
  await page.click("[data-testid=unsaved-stay]").catch(() => {});
  await page.waitForTimeout(500);
  const stayed = new URL(page.url()).pathname === new URL(ropeUrl).pathname && (await nameAr.inputValue()) === "حبل قفز معدّل";
  if (!shown || !stayed) fail("unsaved changes", `question shown=${shown}, stayed with the change=${stayed} (${page.url()})`);
  else ok("unsaved changes: leaving asks first; \"Stay\" keeps the page and what was typed");
  await leave();
  await page.click("[data-testid=unsaved-save]");
  await page.waitForURL((u) => u.pathname === "/customers", { timeout: 30000 }).catch(() => {});
  const wentOn = new URL(page.url()).pathname === "/customers";
  await page.goto(ropeUrl, { waitUntil: "networkidle" });
  const kept = await nameAr.inputValue();
  if (!wentOn || kept !== "حبل قفز معدّل") fail("unsaved changes", `save then go: at ${page.url()}, saved name=${kept}`);
  else ok("unsaved changes: \"Save\" saves the change, then opens the page you clicked");
  await nameAr.fill("شيء لن يُحفظ");
  await leave();
  await page.click("[data-testid=unsaved-discard]");
  await page.waitForURL((u) => u.pathname === "/customers", { timeout: 20000 }).catch(() => {});
  await page.goto(ropeUrl, { waitUntil: "networkidle" });
  if ((await nameAr.inputValue()) !== "حبل قفز معدّل") fail("unsaved changes", "\"Don't save\" saved anyway");
  else ok("unsaved changes: \"Don't save\" leaves without saving");
  await nameAr.fill("حبل قفز تجريبي");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 30000 }), page.click("text=Save changes")]);
}

// staff page filters: by name/username and role, with a count and a clear link
await page.goto(BASE + "/staff?q=cashier1", { waitUntil: "networkidle" });
{
  const cnt = await page.locator("[data-testid=staff-count]").innerText().catch(() => "");
  const tbl = await page.locator("table").first().innerText();
  if (!/^1 \/ \d+/.test(cnt.trim()) || !/cashier1/.test(tbl)) fail("staff", `filters: ${cnt} | ${tbl.slice(0, 120)}`);
  else ok("staff page filters: name or username → 1 of all, with a clear-filters link");
}
// attendance: usual times on the employee → daily sheet fills them in; late check-in marks Late; early leave in minutes; official holiday
where = "attendance";
await page.goto(BASE + "/staff/employees", { waitUntil: "networkidle" });
{
  const form = page.locator("form:has(input[name=start_time])").first();
  const who = (await form.locator("h2").innerText()).split("@")[0].trim();
  await form.locator("input[name=start_time]").fill("09:00");
  await form.locator("input[name=end_time]").fill("17:00");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), form.locator("button.btn-primary").click()]);
  await page.goto(BASE + "/staff/attendance/day", { waitUntil: "networkidle" });
  const row = page.locator(`[data-testid=daily-attendance] tr[data-person="${who}"]`);
  const usual = await row.locator('input[type=time]').first().inputValue().catch(() => "");
  await row.locator('input[type=time]').first().fill("09:40");
  await row.locator('input[type=time]').nth(1).fill("16:30");
  const mark = await row.locator("select").inputValue();
  const early = await row.locator("[data-testid=early-min]").innerText();
  await page.click("[data-testid=daily-save]");
  await page.waitForSelector("[data-testid=daily-attendance] [role=status]", { timeout: 20000 }).catch(() => {});
  const said = await page.locator("[data-testid=daily-attendance] [role=status]").innerText().catch(() => "");
  if (usual !== "09:00" || mark !== "late" || early.trim() !== "30" || !/Saved/i.test(said)) fail("attendance", `daily: usual=${usual} mark=${mark} early=${early} saved=${said}`);
  else ok("daily attendance: usual time filled in; 09:40 marks Late; leaving 16:30 shows 30 min early leave (amber); saved");
  await page.locator("#hol-name").fill("National Day e2e");
  await Promise.all([page.waitForURL(/ok=1|err=/, { timeout: 20000 }), page.locator("[data-testid=holiday-form] button").click()]);
  if (!/National Day e2e/.test(await page.locator("[data-testid=holiday-banner]").innerText().catch(() => ""))) fail("attendance", "official holiday not shown on its day");
  else ok("official holiday added: shown on the day (no absence counted on it)");
  await page.locator('[data-testid=holidays] button').first().click();
}
// staff sheet: upload a CSV → every change old → new, unknown names listed → save
await page.goto(BASE + "/staff/employees", { waitUntil: "networkidle" });
{
  await page.click("[data-testid=staff-sheet-open]");
  await page.locator("[data-testid=staff-sheet-file]").setInputFiles({ name: "staff.csv", mimeType: "text/csv", buffer: Buffer.from("اسم المستخدم,الحساب البنكي,رصيد الإجازات\ncashier1,SA0380000000608010167519,25\nnobody-e2e,X,1\n") });
  await page.click("[data-testid=staff-sheet-check]");
  await page.waitForSelector("[data-testid=staff-sheet-plan]", { timeout: 20000 }).catch(() => {});
  const planTxt = await page.locator("[data-testid=staff-sheet-plan]").innerText().catch(() => "");
  if (!/SA0380000000608010167519/.test(planTxt) || !/→/.test(planTxt) || !/Not found/i.test(planTxt)) fail("staff sheet", `check: ${planTxt.slice(0, 300)}`);
  else ok("staff sheet: check shows each change old → new and the names not found");
  await page.click("[data-testid=staff-sheet-save]");
  await page.waitForSelector("[data-testid=staff-sheet-msg]", { timeout: 20000 }).catch(() => {});
  const said = await page.locator("[data-testid=staff-sheet-msg]").innerText().catch(() => "");
  await page.reload({ waitUntil: "networkidle" });
  const banks = await page.locator("input[name=bank_account]").evaluateAll((els) => els.map((e) => e.value));
  if (!/Saved 1/i.test(said) || !banks.includes("SA0380000000608010167519")) fail("staff sheet", `save: ${said} | ${banks.join(",")}`);
  else ok("staff sheet: saved — the person's settings now show the new values");
}

// sales list
await page.goto(BASE + "/sales", { waitUntil: "networkidle" });
if (!(await page.locator("table").first().innerText()).includes(invoiceNo ?? "-")) fail("sales", "invoice not in the list"); else ok("Sales lists the invoice");
await page.goto(BASE + "/sales?tab=returns", { waitUntil: "networkidle" });
if (!/BR01-CN-/.test(await page.locator("table").first().innerText())) fail("sales", "credit note not in Returns"); else ok("Sales → Returns lists the credit note");

// language switch + logout + login
where = "language";
await page.goto(BASE + "/");
await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click("[data-testid=lang-ar]")]);
await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15000 }).catch(() => {});
if ((await page.locator("html").getAttribute("dir")) !== "rtl") fail("language", "switch to Arabic did not change direction");
else ok("switch to Arabic");
await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click("[data-testid=lang-en]")]);
await page.waitForFunction(() => document.documentElement.lang === "en", null, { timeout: 15000 }).catch(() => {});
if ((await page.locator("html").getAttribute("lang")) !== "en") fail("language", "switch back to English failed");
else ok("switch back to English");
where = "logout";
await Promise.all([page.waitForURL(/\/login/, { waitUntil: "commit", timeout: 30000 }), page.click("[data-testid=logout]")]);
ok("log out");
await page.fill('input[name="username"]', "owner");
await page.fill('input[name="password"]', "owner-password-123");
await Promise.all([page.waitForURL(BASE + "/", { waitUntil: "commit", timeout: 30000 }), page.click('form:has(input[name="password"]) button')]);
ok("log in again");
await page.goto(BASE + "/setup");
if (!page.url().includes("/login") && !page.url().endsWith("/")) fail("setup", "setup page still reachable after the owner exists");
else ok("setup page locks itself once the owner exists");
const state = await ctx.storageState();

// cashier sees only what a cashier may
where = "cashier";
const cctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const cp = await cctx.newPage();
watch(cp, () => where);
await cp.goto(BASE + "/login");
await cp.fill('input[name="username"]', "cashier1");
await cp.fill('input[name="password"]', "cashier-pass-1");
await Promise.all([cp.waitForURL(BASE + "/", { waitUntil: "commit", timeout: 30000 }), cp.click('form:has(input[name="password"]) button')]);
const nav = await cp.locator("[data-testid=sections]").innerText();
const navKeys = await cp.$$eval("[data-testid=sections] a[data-section]", (as) => as.map((a) => a.getAttribute("data-section")));
if (navKeys.join(",") !== "pos,stock" || (await cp.locator("[data-testid=settings]").count())) fail("cashier", `cashier menu shows: ${nav.replace(/\s+/g, " ")}`);
else ok("cashier sees only Cashier and Stores, no settings");
await cp.goto(BASE + "/permissions");
await cp.waitForURL(/\/forbidden/, { timeout: 15000 }).catch(() => {}); // the redirect arrives in the streamed page (loading screen first)
if (!cp.url().includes("/forbidden")) fail("cashier", "cashier can open /permissions");
else ok("cashier is blocked from admin pages");
// without "Edit customers" the customer page has no edit form (cashiers can still add customers at the till)
await cp.goto(customerUrl, { waitUntil: "networkidle" });
if (await cp.locator("form#edit").count()) fail("cashier", "cashier sees the customer edit form without the permission");
else ok("customer edit form only for people given \"Edit customers\"");
// every new feature has its own switch: turn "item activity" off for this cashier only → the page is closed to them
{
  await cp.goto(BASE + "/stock/item", { waitUntil: "networkidle" });
  const before = cp.url();
  await page.goto(BASE + "/permissions?tab=user", { waitUntil: "networkidle" });
  await page.locator("a", { hasText: "Test Cashier" }).click();
  await page.waitForURL(/user=/, { timeout: 15000 });
  await page.selectOption('select[name="p:stock.item_activity"]', "0");
  await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
  await cp.goto(BASE + "/stock/item");
  await cp.waitForURL(/\/forbidden/, { timeout: 15000 }).catch(() => {});
  if (before.includes("/forbidden") || !cp.url().includes("/forbidden")) fail("permissions", `switch per person: item activity ${before} → ${cp.url()}`);
  else ok("each new feature has its own switch: item activity turned off for one cashier closes it for them only");
  await page.selectOption('select[name="p:stock.item_activity"]', "");
  await Promise.all([page.waitForURL(/ok=1/, { waitUntil: "commit", timeout: 30000 }), page.click('button:text-is("Save")')]);
}
await cctx.close();

// ---------------------------------------------------------------- reports
where = "reports";
await page.goto(BASE + "/sales/reports", { waitUntil: "networkidle" });
{
  const cards = await page.$$eval("[data-testid=reports-hub] [data-report]", (as) => as.map((a) => a.getAttribute("data-report")));
  const want = ["sales", "analysis", "invoices", "treasury", "collections", "b2b", "purchases", "endOfDay", "itemHistory"];
  const missing = want.filter((w) => !cards.includes(w));
  if (missing.length) fail("reports", `hub cards missing: ${missing.join(", ")}`);
  else ok(`reports hub: ${cards.length} report cards in groups`);
  await page.click("[data-report=invoices]");
  await page.waitForURL(/\/sales\/reports\/invoices/, { timeout: 20000 });
  const inv = await page.locator("[data-testid=invoices-table]").innerText().catch(() => "");
  if (!/[A-Z0-9]{2,20}-\d{6}/.test(inv)) fail("reports", `invoices list shows no invoices: ${inv.slice(0, 120)}`);
  else ok("invoices report lists today's invoices");
  await page.goto(BASE + "/sales/reports/analysis", { waitUntil: "networkidle" });
  const an = (await page.locator("[data-testid=analysis-table]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!an.trim()) fail("reports", "sales analysis shows no items after today's sales");
  else ok("sales analysis & buy plan: items sold with stock now and pieces to buy");
  await page.goto(BASE + "/sales/reports/treasury", { waitUntil: "networkidle" });
  if (!(await page.locator("#collections").count())) fail("reports", "treasury report has no branch collections table");
  else ok("treasury report: days of the month + collections per branch vs last year");
  await page.goto(BASE + "/sales/reports/b2b", { waitUntil: "networkidle" });
  if (!/210\.50/.test(await page.locator("[data-testid=b2b-due]").innerText().catch(() => ""))) fail("reports", "B2B report: 210.50 still to collect not shown");
  else ok("B2B report: the delivered order still owes 210.50");
  await page.goto(BASE + "/sales/reports/purchases", { waitUntil: "networkidle" });
  const pr = (await page.locator("[data-testid=purchases-by-supplier]").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!/Nile Supplies E2E 96\.00 40\.00 190\.00 -134\.00/.test(pr)) fail("reports", `purchases report: ${pr.slice(0, 200)}`);
  else ok("purchases report: Nile Supplies — 96.00 received (after the price fix), 40.00 returned, 40 + 100 (from the bank account) + 50 (paid at the till) paid, −134.00 (paid ahead)");
}

// ---------------------------------------------------------------- 2. every page × desktop/phone × en/ar
for (const [device, opts] of [["desktop", { viewport: { width: 1280, height: 900 } }], ["phone", { ...devices["iPhone 13"] }]]) {
  for (const lang of ["en", "ar"]) {
    console.log(`\n== Every page: ${device}, ${lang}`);
    const c = await browser.newContext({ ...opts, storageState: state });
    const p = await c.newPage();
    let w = `${device}/${lang}`;
    watch(p, () => w);
    // set the language through the real button
    await p.goto(BASE + "/");
    const cur = await p.locator("html").getAttribute("lang");
    if (cur !== lang) {
      await Promise.all([p.waitForNavigation({ waitUntil: "load" }), p.locator(`[data-testid=lang-${lang}], [data-testid=top-lang-${lang}]`).locator("visible=true").first().click()]);
      await p.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 15000 }).catch(() => {});
    }
    if ((await p.locator("html").getAttribute("lang")) !== lang) fail(w, "could not switch language");
    const productId = await p.$eval("a[href^='/products/']", (a) => a.getAttribute("href")).catch(() => null);
    const pid = await (async () => {
      await p.goto(BASE + "/products");
      return p.$eval("tbody a[href^='/products/']", (a) => a.getAttribute("href")).catch(() => productId);
    })();
    for (const r of [...ROUTES, ...(pid ? [pid] : [])]) {
      w = `${device}/${lang} ${r}`;
      await checkPage(p, r, w);
      if (lang === "ar" && (await p.locator("html").getAttribute("dir")) !== "rtl") fail(w, "not right-to-left in Arabic");
      await p.screenshot({ path: `${OUT}/${device}-${lang}${r.replace(/[\/]/g, "_") || "_home"}.png`, fullPage: false });
    }
    // the 8 main sections: all on screen, each opens its page and is highlighted there
    w = `${device}/${lang} menu`;
    await p.goto(BASE + "/");
    if (device === "phone") {
      // phones: bar at the bottom (Home, 3 sections, More); More lists every section; each opens with its name on top
      const bar = await p.$$eval("[data-testid=bottom-nav] a", (as) => as.map((a) => a.getAttribute("data-section")));
      if (bar.join(",") !== "home,pos,stock,products,more") fail(w, `bottom bar is ${bar.join(",")}`);
      const quick = await p.locator("[data-testid=quick-actions] a").count();
      if (quick < 4) fail(w, `home quick actions: ${quick}`);
      await p.goto(BASE + "/more", { waitUntil: "networkidle" });
      const keys = await p.$$eval("[data-testid=more-sections] a", (as) => as.map((a) => a.getAttribute("data-section")));
      if (keys.join(",") !== "pos,stock,purchasing,sales,marketing,products,customers,staff") fail(w, `More lists ${keys.join(",")}`);
      for (const k of keys) {
        await p.goto(BASE + "/more", { waitUntil: "networkidle" });
        await p.click(`[data-testid=more-sections] a[data-section=${k}]`);
        await p.waitForFunction((key) => document.querySelector("[data-testid=phone-section]")?.getAttribute("data-section") === key, k, { timeout: 30000 }).catch(() => fail(w, `${k}: its name not shown on top after opening it`));
      }
      // the section's pages: one button → a list from the bottom → open another page
      await p.goto(BASE + "/stock", { waitUntil: "networkidle" });
      await p.click("[data-testid=tab-picker]");
      await p.locator("[data-testid=tab-sheet]").waitFor({ timeout: 10000 }).catch(() => fail(w, "pages list did not open"));
      await Promise.all([p.waitForURL(/\/stock\/shortages/, { timeout: 30000 }).catch(() => fail(w, "picking a page from the list did not open it")), p.click('[data-testid=tab-sheet] a[href="/stock/shortages"]')]);
      ok(`${device}/${lang}: bottom bar, More (8 sections) and the section's pages list work`);
      // floating "+ New" button: stock → a short list (receive, send, …) → opens the form; header buttons hidden
      await p.goto(BASE + "/stock", { waitUntil: "networkidle" });
      if (await p.locator('main a.btn-primary[href^="/stock/new"]').isVisible()) fail(w, "stock: big header buttons still shown on the phone");
      await p.click("[data-testid=fab] button");
      await p.locator("[data-testid=fab-menu]").waitFor({ timeout: 10000 }).catch(() => fail(w, "floating button: list did not open"));
      await Promise.all([p.waitForURL(/\/stock\/new\?kind=receipt/, { timeout: 30000 }).catch(() => fail(w, "floating button: receive did not open")), p.click('[data-testid=fab-menu] a[href*="kind=receipt"]')]);
      await p.goto(BASE + "/products", { waitUntil: "networkidle" });
      if ((await p.locator("[data-testid=fab] a[href='/products/new']").count()) !== 1) fail(w, "items: floating 'new item' button missing");
      // item page: parts folded on the phone, a tap opens one
      await p.goto(ropeUrl, { waitUntil: "networkidle" });
      const folded = await p.$$eval("details[data-fold]", (ds) => ds.map((d) => d.open));
      if (!folded.length || folded.some(Boolean)) fail(w, `item page parts should start folded: ${JSON.stringify(folded)}`);
      await p.click("[data-testid=fold-variants] summary");
      if (!(await p.locator('[data-testid=fold-variants] input[name^="sku:"]').first().isVisible())) fail(w, "item page: tapping a part did not open it");
      ok(`${device}/${lang}: floating new button and folding item page work`);
    } else {
      const keys = await p.$$eval("[data-testid=sections] a[data-section]", (as) => as.map((a) => a.getAttribute("data-section")));
      if (keys.join(",") !== "pos,stock,purchasing,sales,marketing,products,customers,staff") fail(w, `main sections are ${keys.join(",")}`);
      for (const k of keys) {
        await p.click(`[data-testid=sections] a[data-section=${k}]`);
        await p.waitForFunction((key) => document.querySelector(`[data-testid=sections] a[data-section=${key}]`)?.getAttribute("aria-current") === "page", k, { timeout: 30000 }).catch(() => fail(w, `${k} not highlighted after opening it`));
      }
      ok(`${device}/${lang}: 8 main sections open their pages`);
      // side menu: the open section shows its pages; path on top; page search (Ctrl+K); shrink to icons; page size
      await p.goto(BASE + "/stock/shortages", { waitUntil: "networkidle" });
      const crumb = await p.locator("[data-testid=breadcrumb]").innerText().catch(() => "");
      const shortLabel = (await p.locator('[data-testid=side-pages-stock] a[href="/stock/shortages"]').innerText().catch(() => "")).trim();
      if (!shortLabel || !crumb.includes(shortLabel)) fail(w, `side menu / path on top: "${shortLabel}" | "${crumb.replace(/\s+/g, " ")}"`);
      await p.goto(BASE + "/", { waitUntil: "networkidle" });
      await p.keyboard.press("Control+k");
      await p.locator("[data-testid=page-search-box]").waitFor({ timeout: 10000 }).catch(() => fail(w, "Ctrl+K did not open the page search"));
      await p.fill("[data-testid=page-search-box]", shortLabel || "x");
      await Promise.all([p.waitForURL(/\/stock\/shortages/, { timeout: 30000 }).catch(() => fail(w, "page search: Enter did not open the page")), p.keyboard.press("Enter")]);
      await p.click("[data-testid=side-toggle]");
      await p.reload({ waitUntil: "networkidle" });
      if ((await p.getAttribute("[data-testid=side]", "data-mini")) !== "1") fail(w, "side menu did not stay small after reload");
      await p.click("[data-testid=side-toggle]");
      await p.click("[data-testid=zoom-in]");
      await p.reload({ waitUntil: "networkidle" });
      const fs1 = await p.evaluate(() => document.documentElement.style.fontSize);
      await p.click("[data-testid=zoom-reset]");
      const fs2 = await p.evaluate(() => document.documentElement.style.fontSize);
      if (fs1 !== "110%" || fs2 !== "") fail(w, `page size: ${fs1} then ${fs2}`);
      ok(`${device}/${lang}: side menu, path on top, page search, small menu and page size work`);
    }
    ok(`${device}/${lang}: ${ROUTES.length + 1} pages checked`);
    await c.close();
  }
}

await browser.close();
console.log(`\n${passed.length} checks passed, ${problems.length} problems`);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ passed, problems }, null, 2));
process.exit(problems.length ? 1 : 0);
