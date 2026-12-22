import { describe, expect, it } from "vitest";
import { cartonPlan, cartonsDocument, cartonsFor, type CartonText } from "@/lib/carton-labels";

const T: CartonText = { title: "Cartons", pieces: "Pieces", carton: "Carton", of: "of", itemCarton: "Item carton", receiptCartons: "all", size: "Size", colours: "Colour", branch: "Branch", phone: "Phone", doc: "Receipt", from: "From" };
const head = { company: "Co", logo: null, docNo: "GR-00001", date: "22/12/26", branch: "Main <b>", address: "Street 1", phone: "+966500000000", from: "" };

describe("carton labels", () => {
  it("counts full cartons plus one for the rest", () => {
    expect(cartonsFor(100, 24)).toBe(5);
    expect(cartonsFor(96, 24)).toBe(4);
    expect(cartonsFor(0, 24)).toBe(0);
    expect(cartonsFor(5, 0)).toBe(5);
  });
  it("numbers every carton, last one part-full", () => {
    const p = cartonPlan([
      { name: "A", options: "Red", sku: "A1", qty: 50, perCarton: 24, cbm: 0.05 },
      { name: "B", options: "", sku: null, qty: 10, perCarton: 10, cbm: null },
    ]);
    expect(p.map((c) => c.pieces)).toEqual([24, 24, 2, 10]);
    expect(p.map((c) => `${c.itemNo}/${c.itemCount}`)).toEqual(["1/3", "2/3", "3/3", "1/1"]);
    expect(p.every((c, i) => c.no === i + 1 && c.total === 4)).toBe(true);
  });
  it("one A5 page per carton, text escaped, barcode only with a code", () => {
    const d = cartonsDocument([{ name: "A", options: "Red / L", sku: "A1", qty: 30, perCarton: 24, cbm: 0.05 }], head, T, "rtl");
    expect(d.count).toBe(2);
    expect(d.html).toContain("size:A5");
    expect((d.html.match(/class="pg"/g) ?? []).length).toBe(2);
    expect(d.html).toContain("Main &lt;b&gt;");
    expect(d.html).toContain("<svg");
    expect(d.html).toContain("Red / L");
    expect(d.html).toContain("Σ 0.1 m³");
    expect(d.html).not.toContain('class="ph"');
    const withPhoto = cartonsDocument([{ name: "A", options: "", sku: "A1", image: "https://cdn.example.com/a.jpg", qty: 1, perCarton: 1, cbm: null }], head, T, "ltr");
    expect(withPhoto.html).toContain('<img class="ph" src="https://cdn.example.com/a.jpg"');
    const bad = cartonsDocument([{ name: "A", options: "", sku: "A1", image: 'javascript:alert(1)"', qty: 1, perCarton: 1, cbm: null }], head, T, "ltr");
    expect(bad.html).not.toContain("javascript:");
  });
});
