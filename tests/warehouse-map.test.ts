import { describe, expect, it } from "vitest";
import { cm, layout, placeCbm, placeCode } from "@/lib/warehouse-map";
import { ROLE_DEFAULTS } from "@/lib/permissions";

const P = (aisle: string, bay: number, level: number) => ({ id: `${aisle}${bay}${level}`, aisle, bay, level, length_cm: 100, width_cm: 50, height_cm: 40, max_kg: null });

describe("warehouse map", () => {
  it("codes and space", () => {
    expect(placeCode(P("A", 3, 2))).toBe("A-03-2");
    expect(placeCbm(P("A", 1, 1))).toBe(0.2);
    expect(placeCbm({ length_cm: null, width_cm: 1, height_cm: 1 })).toBe(0);
  });
  it("groups aisle → bay → levels (top first)", () => {
    const g = layout([P("B", 1, 1), P("A", 2, 1), P("A", 1, 1), P("A", 1, 2), P("A10", 1, 1), P("A2", 1, 1)]);
    expect(g.map((a) => a.aisle)).toEqual(["A", "A2", "A10", "B"]);
    expect(g[0].bays.map((b) => b.bay)).toEqual([1, 2]);
    expect(g[0].bays[0].levels.map((l) => l.level)).toEqual([2, 1]);
  });
  it("size fields", () => {
    expect(cm("")).toBe(null);
    expect(cm("120.5")).toBe(120.5);
    expect(cm("0")).toBe("bad");
    expect(cm("abc")).toBe("bad");
  });
  it("permissions: warehouse sees the map and puts items; only the owner builds it", () => {
    expect(ROLE_DEFAULTS.warehouse).toContain("stock.map");
    expect(ROLE_DEFAULTS.warehouse).toContain("stock.map_items");
    expect(ROLE_DEFAULTS.warehouse).not.toContain("stock.map_edit");
    expect(ROLE_DEFAULTS.manager).not.toContain("stock.map_edit");
    expect(ROLE_DEFAULTS.owner).toContain("stock.map_edit");
    expect(ROLE_DEFAULTS.cashier).not.toContain("stock.map");
    expect(ROLE_DEFAULTS.manager).toContain("products.photos");
    expect(ROLE_DEFAULTS.accountant).toContain("staff.sheet_upload");
  });
});

import { fillMessage, waLink, waPhone } from "@/lib/whatsapp";
describe("whatsapp links", () => {
  it("phones", () => {
    expect(waPhone("0551234567")).toBe("966551234567");
    expect(waPhone("+966 55 123 4567")).toBe("966551234567");
    expect(waPhone("01012345678")).toBe("201012345678");
    expect(waPhone("٠٥٥١٢٣٤٥٦٧")).toBe("966551234567");
    expect(waPhone("123")).toBe(null);
  });
  it("link and message", () => {
    expect(waLink("0551234567", "a b")).toBe("https://wa.me/966551234567?text=a%20b");
    expect(fillMessage("Hi {name}, order {order}", { name: "Sara", order: "#12" })).toBe("Hi Sara, order #12");
  });
});
