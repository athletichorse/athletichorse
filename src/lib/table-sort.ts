/** Sorting values shown in table cells (TableTools). Pure, tested. */
const LATIN = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫]/g, ".").replace(/[٬]/g, ",");
/** A cell's value for sorting: a number, a date (DD/MM/YY[YY]) as a number, or text. Empty → null. */
export function sortValue(raw: string): number | string | null {
  const s = LATIN(raw).replace(/\s+/g, " ").trim();
  if (!s || s === "—" || s === "-") return null;
  const d = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\D|$)/);
  if (d) { const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]); return y * 10000 + Number(d[2]) * 100 + Number(d[1]); }
  const n = s.replace(/SAR|ر\.س|﷼|%|,|\s/gi, "");
  if (/^[-−]?\d+(\.\d+)?$/.test(n)) return Number(n.replace("−", "-"));
  return s.toLowerCase();
}
export function compareValues(a: number | string | null, b: number | string | null): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1; // empty always last
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "ar", { numeric: true });
}

