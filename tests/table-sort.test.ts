import { describe, expect, it } from "vitest";
import { compareValues, sortValue } from "@/lib/table-sort";

describe("table sort values", () => {
  it("reads numbers with money signs, commas and Arabic digits", () => {
    expect(sortValue("1,250.50 SAR")).toBe(1250.5);
    expect(sortValue("٣٤٥ ر.س")).toBe(345);
    expect(sortValue("-12")).toBe(-12);
    expect(sortValue("15%")).toBe(15);
  });
  it("reads DD/MM/YY dates in date order", () => {
    expect((sortValue("02/01/27") as number) > (sortValue("31/12/26") as number)).toBe(true);
    expect(sortValue("05/03/2026 10:30")).toBe(20260305);
  });
  it("puts empty cells last and sorts text", () => {
    const vals = ["b", "—", "a", ""].map(sortValue).sort(compareValues);
    expect(vals).toEqual(["a", "b", null, null]);
    expect([10, 9, 100].map(String).map(sortValue).sort(compareValues)).toEqual([9, 10, 100]);
  });
});
