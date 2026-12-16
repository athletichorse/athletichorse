import { describe, expect, it } from "vitest";
import { numLoose } from "@/lib/purchasing";

describe("numbers from a supplier's sheet", () => {
  it("rounds extra decimals instead of refusing", () => {
    expect(numLoose("0.062725", 4, true)).toBe("0.0627");
    expect(numLoose("1.23456", 4, true)).toBe("1.2346");
    expect(numLoose("12.0", 0)).toBe("12");
  });
  it("drops currency signs, words, commas and Arabic digits", () => {
    expect(numLoose("$1.20", 4, true)).toBe("1.2");
    expect(numLoose("¥ 3", 4, true)).toBe("3");
    expect(numLoose("1,250 SAR", 2, true)).toBe("1250");
    expect(numLoose("١٢٫٥", 2, true)).toBe("12.5");
  });
  it("refuses what is not a number", () => {
    expect(numLoose("abc", 2, true)).toBeNull();
    expect(numLoose("1.2.3", 2, true)).toBeNull();
    expect(numLoose("0", 0)).toBeNull();
    expect(numLoose("0", 2, true)).toBe("0");
  });
});

import { formatDateTime, showDate } from "@/lib/time";
describe("dates as DD/MM/YY", () => {
  it("shows a day, a timestamp (Riyadh day) and nothing", () => {
    expect(showDate("2026-12-16")).toBe("16/12/26");
    expect(showDate("2026-12-15T22:30:00Z")).toBe("16/12/26");
    expect(showDate(null)).toBe("—");
    expect(formatDateTime(new Date("2026-12-16T12:05:00Z"), "en")).toMatch(/^16\/12\/26 3:05/);
  });
});
