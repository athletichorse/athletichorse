/** Branch / company accounts (cash box, bank, wallet). */
export const MONEY_KINDS = ["cash", "bank", "wallet", "other"] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];

/** A branch account: people of that branch. A company account (no branch): people of every branch. */
export function canSeeAccount(s: { locations: "all" | readonly string[] }, locationId: string | null): boolean {
  if (!locationId) return s.locations === "all";
  return s.locations === "all" || s.locations.includes(locationId);
}

export type MoneyEntry = { on_date: string; created_at: string; entry: string; amount: number | string; note: string; ref_id: string; transfer_id: string | null; supplier_id: string | null };

/** Statement lines with a running balance; the opening balance (before `from`) comes first. */
export function statement(opening: number, rows: readonly MoneyEntry[]): { rows: (MoneyEntry & { balance: number })[]; closing: number; moneyIn: number; moneyOut: number } {
  let bal = Math.round(opening * 100);
  let inn = 0, out = 0;
  const sorted = [...rows].sort((a, b) => (a.on_date === b.on_date ? a.created_at.localeCompare(b.created_at) : a.on_date.localeCompare(b.on_date)));
  const out_rows = sorted.map((r) => {
    const c = Math.round(Number(r.amount) * 100);
    bal += c;
    if (c > 0) inn += c; else out -= c;
    return { ...r, balance: bal / 100 };
  });
  return { rows: out_rows, closing: bal / 100, moneyIn: inn / 100, moneyOut: out / 100 };
}

/** The accounts a person may pay from (for the "paid from account" choice). */
export function payableAccounts<T extends { location_id: string | null; active: boolean }>(s: { locations: "all" | readonly string[] }, accs: readonly T[]): T[] {
  return accs.filter((a) => a.active && canSeeAccount(s, a.location_id));
}
