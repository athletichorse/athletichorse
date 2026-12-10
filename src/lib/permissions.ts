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
  // Sales / المبيعات
  "sales.view",
  "sales.view_all_branches",
  "sales.website_orders",
  "sales.website_orders_edit", // ship / mark paid / cancel on the website itself
  "sales.b2b", // B2B (business) orders: create, move through the stages, payments
  // Purchasing / المشتريات
  "purchasing.view",
  "purchasing.edit", // suppliers and purchase orders
  "purchasing.receive", // receive goods into a store
  "purchasing.pay", // supplier payments
  "purchasing.expenses", // recurring expenses (rent, internet…) and paying them
  "purchasing.approve_price", // approve an order whose prices are higher than the items' current cost
  "purchasing.edit_posted", // correct the price of goods already received
  "purchasing.tab_orders", // Purchases tabs, each can be closed on its own (start open for whoever has purchasing.view)
  "purchasing.tab_china",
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
  // Customers / العملاء
  "customers.view",
  "customers.edit", // add new customers (also at the till)
  "customers.update", // change existing customers: name, mobile, discount, credit limit, active
  // Staff / الموظفين
  "staff.view",
  "staff.edit",
  "staff.salespeople", // salespeople and daily attendance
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
  sales: PERMISSION_KEYS.filter((k) => k.startsWith("sales.") || k === "reports.view"),
  stock: PERMISSION_KEYS.filter((k) => k.startsWith("stock.")),
  purchasing: PERMISSION_KEYS.filter((k) => k.startsWith("purchasing.")),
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
  ],
  approval: PERMISSION_KEYS.filter((k) => k.startsWith("approval.")),
};

const ALL = PERMISSION_KEYS;
const APPROVAL_ALL = [...APPROVAL_RULE_KEYS];
const cashierBase: PermissionKey[] = ["pos.cash_sheet_entry", "pos.collect", "pos.quick_sale", "pos.shift", "pos.return", "pos.return_no_receipt", "pos.reprint", "customers.view", "customers.edit", "products.view", "stock.view", "stock.requests"];
const deskBase: PermissionKey[] = ["pos.desk", "customers.view", "customers.edit", "products.view", "stock.view", "stock.requests"];

/** Till staff only see الكاشير and المخازن in the menu. */
export const TILL_ROLES: readonly Role[] = ["cashier", "pos", "cashier_pos"];

export const ROLE_DEFAULTS: Record<Role, readonly PermissionKey[]> = {
  owner: ALL,
  manager: ALL.filter(
    (k) => k !== "permissions.edit" && k !== "settings.edit" && k !== "staff.payroll_edit" && k !== "staff.payroll_pay" && k !== "staff.evaluation_targets" && k !== "purchasing.edit_posted" && !(APPROVAL_ALL as string[]).includes(k),
  ),
  accountant: ["sales.view", "sales.view_all_branches", "sales.website_orders", "sales.b2b", "purchasing.view", "purchasing.tab_orders", "purchasing.tab_china", "purchasing.tab_suppliers", "purchasing.pay", "purchasing.expenses", "reports.view", "products.view", "products.view_cost", "customers.view", "stock.view", "stock.log", "stock.all_locations", "audit.view", "staff.payroll", "staff.payroll_edit", "staff.payroll_pay", "pos.past_shifts", "pos.cash_sheet_month"],
  warehouse: ["purchasing.view", "purchasing.tab_orders", "purchasing.tab_china", "purchasing.tab_suppliers", "purchasing.receive", "stock.view", "stock.transfer", "stock.receive", "stock.count", "stock.log", "stock.write_off", "stock.requests", "stock.all_locations", "stock.condition", "products.view", "products.labels", "approval.stock_receive", "approval.write_off"],
  cashier: [...cashierBase, "sales.view", ...APPROVAL_ALL],
  pos: [...deskBase, ...APPROVAL_ALL],
  cashier_pos: [...new Set<PermissionKey>([...cashierBase, ...deskBase, "sales.view", ...APPROVAL_ALL])],
  marketing: ["customers.view", "products.view", "sales.view", "sales.website_orders", "reports.view", "marketing.view", "marketing.edit"],
};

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
