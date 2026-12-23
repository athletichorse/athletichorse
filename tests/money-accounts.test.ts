import { describe, expect, it } from "vitest";
import { canSeeAccount, payableAccounts, statement, type MoneyEntry } from "@/lib/money-accounts";

const e = (on: string, at: string, amount: number, entry = "in"): MoneyEntry => ({ on_date: on, created_at: at, entry, amount, note: "", ref_id: at, transfer_id: null, supplier_id: null });

describe("branch accounts", () => {
  it("statement: running balance in date order from the opening balance", () => {
    const st = statement(1000, [e("2026-12-03", "b", -50, "out"), e("2026-12-01", "a", 300, "transfer"), e("2026-12-03", "a", -100.1, "supplier")]);
    expect(st.rows.map((r) => r.balance)).toEqual([1300, 1199.9, 1149.9]);
    expect(st.closing).toBe(1149.9);
    expect(st.moneyIn).toBe(300);
    expect(st.moneyOut).toBe(150.1);
  });
  it("who sees which account", () => {
    expect(canSeeAccount({ locations: "all" }, null)).toBe(true);
    expect(canSeeAccount({ locations: ["a"] }, null)).toBe(false);
    expect(canSeeAccount({ locations: ["a"] }, "a")).toBe(true);
    expect(canSeeAccount({ locations: ["a"] }, "b")).toBe(false);
    expect(payableAccounts({ locations: ["a"] }, [{ location_id: "a", active: false }, { location_id: "a", active: true }, { location_id: null, active: true }])).toHaveLength(1);
  });
});
