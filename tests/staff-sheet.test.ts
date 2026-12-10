import { describe, expect, it } from "vitest";
import { cleanStaffValue, guessStaffColumns, mapStaffSheet } from "@/lib/staff-sheet";

describe("staff sheet", () => {
  it("guesses Arabic and English headers", () => {
    expect(guessStaffColumns(["اسم المستخدم", "الاسم", "الراتب", "العمولة", "بداية الدوام", "نهاية الدوام", "يوم الراحة", "رصيد الإجازات", "الحساب البنكي", "ملاحظات"]))
      .toEqual(["username", "name", "salary", "commission", "start", "end", "rest_day", "leave", "bank", ""]);
    expect(guessStaffColumns(["Username", "Salary", "Daily hours", "Food allowance"])).toEqual(["username", "salary", "hours", "food"]);
  });
  it("keeps rows with a username or name only", () => {
    expect(mapStaffSheet([["a", "100"], ["", "5"]], ["username", "salary"])).toEqual([{ username: "a", salary: "100" }]);
  });
  it("cleans values", () => {
    expect(cleanStaffValue("salary", "٤٬٥٠٠")).toBe("4500");
    expect(cleanStaffValue("salary", "4,500")).toBe("4500");
    expect(cleanStaffValue("salary", "٤٥٠٠")).toBe("4500");
    expect(cleanStaffValue("commission", "6/1000")).toBe(0.006);
    expect(cleanStaffValue("commission", "0.6%")).toBe(0.006);
    expect(cleanStaffValue("start", "9:05")).toBe("09:05");
    expect(cleanStaffValue("start", "0.375")).toBe("09:00");
    expect(cleanStaffValue("rest_day", "الجمعة")).toBe(5);
    expect(cleanStaffValue("rest_day", "Fri")).toBe(5);
    expect(cleanStaffValue("hours", "0")).toBe(null);
    expect(cleanStaffValue("bank", "")).toBe(undefined);
  });
});
