/**
 * THE single source of truth for roles and permissions.
 *
 * Effective permission for a person =
 *   user_permissions override  →  role_permissions override  →  ROLE_DEFAULTS below.
 * The owner always has every permission (cannot be locked out).
 *
 * Keys under "approval.*" are RULES, not abilities: when true for a person, that
 * action needs a manager's username + PIN (someone who has "approval.approve").
 */

export const ROLES = [
  "owner",
  "manager",
  "accountant",
  "warehouse",
  "cashier",
  "pos",
  "cashier_pos",
  "marketing",
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSION_KEYS = [
  // POS / الكاشير
  "pos.desk", // quotation at the desk
  "pos.collect", // collect payment at the cashier
  "pos.quick_sale",
  "pos.shift",
  "pos.return",
  "pos.discount",
  "pos.price_change",
  "pos.cash_out",
  "pos.reprint",
  "pos.return_no_receipt", // returns without a receipt
  "pos.skip_customer", // sell without the customer's mobile + name
  "pos.past_shifts", // closed shifts and their reports
  "pos.see_base_price", // the normal price under a customer's special / discounted price
  "pos.cash_sheet_entry", // daily cash sheet: type the day's cash, card, wallets, transfers (blind)
  "pos.cash_sheet_month", // daily cash sheet: the whole month with what the till expected, and the branch PINs
  "pos.hold", // hold a sale and come back to it
  "pos.stock_elsewhere", // at the till: the item's stock in every store
  "pos.past_receipts", // returns: search old receipts by number, name or mobile
  "pos.camera_scan", // scan barcodes with the camera (till, stores, products)
  "pos.finder_multi", // item finder: tick several items and add them together
  "pos.branch_stock", // at the till: each line shows this branch's stock (green / yellow / red)
  "pos.pick_size", // at the till: tap an item to switch it to another size / colour
  "pos.merge_quotes", // collect several open quotations of one customer on one receipt
  "pos.price_ex_vat", // item search on the till: switch the sale price between with VAT and without VAT
  // Sales / المبيعات
  "sales.view",
  "sales.view_all_branches",
  "sales.website_orders",
  "sales.website_orders_edit", // ship / mark paid / cancel on the website itself
  "sales.whatsapp", // WhatsApp buttons on a website order: confirm the order, send the tracking number
  "sales.b2b", // B2B (business) orders: create, move through the stages, payments
  "reports.branch_compare", // sales report: branches compared item by item
  // Purchasing / المشتريات
  "purchasing.view",
  "purchasing.edit", // suppliers and purchase orders
  "purchasing.receive", // receive goods into a store
  "purchasing.pay", // supplier payments
  "purchasing.expenses", // recurring expenses (rent, internet…) and paying them
  "purchasing.expense_budget", // set the yearly budget of each expense group
  "purchasing.expense_staff", // add every employee's salary as a monthly recurring expense, by name
  "purchasing.approve_price", // approve an order whose prices are higher than the items' current cost
  "purchasing.edit_posted", // correct the price of goods already received
  "purchasing.discount_extras", // purchase invoice: a discount off the bill and extra costs (shipping…) spread over the items' cost
  "money.view", // branch / company accounts (cash, bank, wallets): balances and statements
  "money.edit", // add accounts, put money in / take it out, move it between accounts, pay from an account
  "purchasing.return", // return received goods to the supplier
  "purchasing.item_links", // link items to their suppliers (main supplier)
  "purchasing.reorder", // supplier reorder: a draft purchase order from what is short
  "purchasing.tab_orders", // Purchases tabs, each can be closed on its own (start open for whoever has purchasing.view)
  "purchasing.tab_china",
  "purchasing.china_convert", // turn a China order into a purchase invoice in SAR
  "purchasing.tab_suppliers",
  // Stock / المخازن
  "stock.view",
  "stock.transfer",
  "stock.receive",
  "stock.write_off",
  "stock.count",
  "stock.log",
  "stock.requests", // restock requests → transfers
  "stock.all_locations", // see every location's stock (off: own branch)
  "stock.condition", // mark pieces sound / damaged / partly faulty
  "stock.defects", // decide for faulty pieces: return to supplier, repair, scrap (owner gets the alert)
  "stock.map", // see the warehouse map (aisles, bays, shelves) and where each item is
  "stock.map_items", // put items on places in the warehouse map / take them off
  "stock.map_edit", // build the warehouse map: add aisles, change place sizes, remove places
  "stock.grid", // every store side by side in one table
  "stock.item_activity", // one item's movements with opening and running balance
  "stock.shortages_elsewhere", // shortages: which other stores have the item
  "stock.carton_labels", // print A5 carton sheets for a receipt / container / transfer
  // Marketing / التسويق
  "marketing.view",
  "marketing.edit", // budget, campaigns, Meta sync
  // Products / المنتجات
  "products.view",
  "products.edit",
  "products.view_cost",
  "products.add", // new items with colours and sizes
  "products.sale_prices", // sale price for a period
  "products.labels", // print barcode stickers
  "products.web_offers", // website price holds (offers set on the website)
  "products.level_percent", // work out a price level by % of sale price or cost
  "products.finder", // search items by columns on the Products page
  "products.photos", // add / remove item photos from the phone or computer
  "products.photo_copy", // copy one item's photo to all codes matching a pattern
  // Customers / العملاء
  "customers.view",
  "customers.edit", // add new customers (also at the till)
  "customers.update", // change existing customers: name, mobile, discount, credit limit, active
  "customers.statement", // customer statement for any period
  // Staff / الموظفين
  "staff.view",
  "staff.edit",
  "staff.salespeople", // salespeople and daily attendance
  "staff.attendance_day", // daily attendance with times, half days, sick days
  "staff.holidays", // add and remove official holidays
  "staff.breaks", // start and end staff breaks
  "staff.break_settings", // how many on a break at once, and for how long
  "staff.sheet_upload", // upload a staff sheet (Excel/CSV) to update pay and work times for many people
  "staff.payroll",
  "staff.payroll_edit", // change, approve and reopen salaries
  "staff.evaluations", // rate staff of their branches each month
  "staff.evaluation_targets", // set each person's monthly sales target
  "staff.payroll_pay", // pay salaries and commission; add, change and remove advances, bonuses and deductions
  // Admin
  "permissions.edit",
  "locations.edit",
  "settings.edit",
  "upload.import",
  "audit.view",
  "reports.view",
  "login.remember_me", // may stay signed in after closing the browser
  "tables.sort_resize", // sort any list by pressing a column name; drag a column edge to widen it
  "local.devices", // register shop computers that keep a copy of the program (works without internet), or cancel them
  "local.settings", // on a shop computer: when its data is updated, update now, backups
  // Manager approval (username + PIN)
  "approval.approve", // may approve others with own PIN
  "approval.discount", // discounts & price changes need approval
  "approval.return",
  "approval.cash_out",
  "approval.stock_receive",
  "approval.write_off",
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const APPROVAL_RULE_KEYS = [
  "approval.discount",
  "approval.return",
  "approval.cash_out",
  "approval.stock_receive",
  "approval.write_off",
] as const satisfies readonly PermissionKey[];

/** Permission groups, for displaying the صلاحيات page. */
export const PERMISSION_GROUPS: Record<string, readonly PermissionKey[]> = {
  pos: PERMISSION_KEYS.filter((k) => k.startsWith("pos.")),
  sales: PERMISSION_KEYS.filter((k) => k.startsWith("sales.") || k.startsWith("reports.")),
  stock: PERMISSION_KEYS.filter((k) => k.startsWith("stock.")),
  purchasing: PERMISSION_KEYS.filter((k) => k.startsWith("purchasing.")),
  money: PERMISSION_KEYS.filter((k) => k.startsWith("money.")),
  marketing: PERMISSION_KEYS.filter((k) => k.startsWith("marketing.")),
  products: PERMISSION_KEYS.filter((k) => k.startsWith("products.")),
  customers: PERMISSION_KEYS.filter((k) => k.startsWith("customers.")),
  staff: PERMISSION_KEYS.filter((k) => k.startsWith("staff.")),
  admin: [
    "permissions.edit",
    "locations.edit",
    "settings.edit",
    "upload.import",
    "audit.view",
    "login.remember_me",
    "tables.sort_resize",
    "local.devices",
    "local.settings",
  ],
  approval: PERMISSION_KEYS.filter((k) => k.startsWith("approval.")),
};

const ALL = PERMISSION_KEYS;
const APPROVAL_ALL = [...APPROVAL_RULE_KEYS];
const cashierBase: PermissionKey[] = ["pos.cash_sheet_entry", "pos.collect", "pos.quick_sale", "pos.shift", "pos.return", "pos.return_no_receipt", "pos.reprint", "customers.view", "customers.edit", "products.view", "stock.view", "stock.requests"];
const deskBase: PermissionKey[] = ["pos.desk", "customers.view", "customers.edit", "products.view", "stock.view", "stock.requests"];

/** Till staff only see الكاشير and المخازن in the menu. */
export const TILL_ROLES: readonly Role[] = ["cashier", "pos", "cashier_pos"];

/**
 * Newer switches start ON for every role that has any of the listed permissions, so adding a switch never takes
 * anything away; the owner can then turn it off for a group or a person.
 */
const FOLLOWS: Partial<Record<PermissionKey, readonly PermissionKey[]>> = {
  "pos.hold": ["pos.quick_sale"],
  "pos.stock_elsewhere": ["pos.quick_sale", "pos.desk"],
  "pos.past_receipts": ["pos.return"],
  "pos.camera_scan": ["pos.quick_sale", "pos.desk", "pos.return", "stock.view", "products.view"],
  "pos.finder_multi": ["pos.quick_sale", "pos.desk"],
  "pos.branch_stock": ["pos.quick_sale", "pos.desk"],
  "pos.pick_size": ["pos.quick_sale", "pos.desk"],
  "pos.merge_quotes": ["pos.collect"],
  "pos.price_ex_vat": ["pos.desk", "pos.collect", "pos.quick_sale"],
  "reports.branch_compare": ["reports.view"],
  "purchasing.return": ["purchasing.receive"],
  "purchasing.item_links": ["purchasing.edit"],
  "purchasing.reorder": ["purchasing.edit"],
  "purchasing.china_convert": ["purchasing.edit"],
  "purchasing.discount_extras": ["purchasing.edit"],
  "local.devices": ["settings.edit"],
  "local.settings": ["settings.edit"],
  "stock.grid": ["stock.all_locations"],
  "stock.item_activity": ["stock.view"],
  "stock.map": ["stock.receive"],
  "sales.whatsapp": ["sales.website_orders"],
  "stock.map_items": ["stock.receive"],
  "stock.shortages_elsewhere": ["stock.view"],
  "stock.carton_labels": ["stock.receive", "purchasing.receive"],
  "products.web_offers": ["products.edit"],
  "products.level_percent": ["products.edit"],
  "products.finder": ["products.view"],
  "products.photos": ["products.edit"],
  "products.photo_copy": ["products.edit"],
  "customers.statement": ["customers.view"],
  "staff.attendance_day": ["staff.salespeople"],
  "staff.holidays": ["staff.payroll_edit"],
  "staff.breaks": ["staff.salespeople"],
  "staff.break_settings": ["staff.payroll_edit"],
  "staff.sheet_upload": ["staff.payroll_edit"],
  "purchasing.expense_staff": ["purchasing.expenses"],
  "purchasing.expense_budget": ["purchasing.expenses"],
  "login.remember_me": [...PERMISSION_KEYS],
  "tables.sort_resize": [...PERMISSION_KEYS],
};
const withFollowers = (keys: readonly PermissionKey[]): PermissionKey[] => {
  const set = new Set(keys);
  for (const [k, parents] of Object.entries(FOLLOWS) as [PermissionKey, readonly PermissionKey[]][]) if (parents.some((x) => set.has(x))) set.add(k);
  return [...set];
};

const BASE_DEFAULTS: Record<Role, readonly PermissionKey[]> = {
  owner: ALL,
  manager: ALL.filter(
    (k) => k !== "permissions.edit" && k !== "settings.edit" && k !== "staff.payroll_edit" && k !== "staff.payroll_pay" && k !== "staff.evaluation_targets" && k !== "purchasing.edit_posted" && k !== "stock.map_edit" && !(k in FOLLOWS) && !(APPROVAL_ALL as string[]).includes(k),
  ),
  accountant: ["money.view", "money.edit", "sales.view", "sales.view_all_branches", "sales.website_orders", "sales.b2b", "purchasing.view", "purchasing.tab_orders", "purchasing.tab_china", "purchasing.tab_suppliers", "purchasing.pay", "purchasing.expenses", "reports.view", "products.view", "products.view_cost", "customers.view", "stock.view", "stock.log", "stock.all_locations", "audit.view", "staff.payroll", "staff.payroll_edit", "staff.payroll_pay", "pos.past_shifts", "pos.cash_sheet_month"],
  warehouse: ["purchasing.view", "purchasing.tab_orders", "purchasing.tab_china", "purchasing.tab_suppliers", "purchasing.receive", "stock.view", "stock.transfer", "stock.receive", "stock.count", "stock.log", "stock.write_off", "stock.requests", "stock.all_locations", "stock.condition", "products.view", "products.labels", "approval.stock_receive", "approval.write_off"],
  cashier: [...cashierBase, "sales.view", ...APPROVAL_ALL],
  pos: [...deskBase, ...APPROVAL_ALL],
  cashier_pos: [...new Set<PermissionKey>([...cashierBase, ...deskBase, "sales.view", ...APPROVAL_ALL])],
  marketing: ["customers.view", "products.view", "sales.view", "sales.website_orders", "reports.view", "marketing.view", "marketing.edit"],
};

export const ROLE_DEFAULTS: Record<Role, readonly PermissionKey[]> = Object.fromEntries(
  ROLES.map((r) => [r, r === "owner" ? ALL : withFollowers(BASE_DEFAULTS[r])]),
) as unknown as Record<Role, readonly PermissionKey[]>;

export type Override = { permission: string; allowed: boolean };

export function isRole(x: unknown): x is Role {
  return typeof x === "string" && (ROLES as readonly string[]).includes(x);
}
export function isPermissionKey(x: unknown): x is PermissionKey {
  return typeof x === "string" && (PERMISSION_KEYS as readonly string[]).includes(x);
}

/** Compute the effective permission set for one person. Pure (tested). */
export function resolvePermissions(
  role: Role,
  roleOverrides: readonly Override[],
  userOverrides: readonly Override[],
): Set<PermissionKey> {
  if (role === "owner") return new Set(PERMISSION_KEYS);
  const result = new Set<PermissionKey>(ROLE_DEFAULTS[role]);
  for (const layer of [roleOverrides, userOverrides]) {
    for (const o of layer) {
      if (!isPermissionKey(o.permission)) continue;
      if (o.allowed) result.add(o.permission);
      else result.delete(o.permission);
    }
  }
  return result;
}

export function can(perms: ReadonlySet<PermissionKey>, key: PermissionKey): boolean {
  return perms.has(key);
}

/** True when this action needs a manager's username + PIN for this person. */
export function needsApproval(
  perms: ReadonlySet<PermissionKey>,
  rule: (typeof APPROVAL_RULE_KEYS)[number],
): boolean {
  return perms.has(rule) && !perms.has("approval.approve");
}
