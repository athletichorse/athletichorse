/** Warehouse map helpers (pure). */
export type Place = { id: string; aisle: string; bay: number; level: number; length_cm: number | null; width_cm: number | null; height_cm: number | null; max_kg: number | null };

/** "A-03-2" = aisle A, bay 3, level 2. */
export const placeCode = (p: Pick<Place, "aisle" | "bay" | "level">) => `${p.aisle}-${String(p.bay).padStart(2, "0")}-${p.level}`;

/** Space of a place in CBM (cm³ → m³), or 0 when its size is not set. */
export function placeCbm(p: Pick<Place, "length_cm" | "width_cm" | "height_cm">): number {
  if (!p.length_cm || !p.width_cm || !p.height_cm) return 0;
  return Math.round((Number(p.length_cm) * Number(p.width_cm) * Number(p.height_cm)) / 1_000) / 1_000;
}

/** Group places: aisle → bay → levels (top level first, as seen standing in front of the shelf). */
export function layout(places: Place[]): { aisle: string; bays: { bay: number; levels: Place[] }[] }[] {
  const aisles = new Map<string, Map<number, Place[]>>();
  for (const p of places) {
    const a = aisles.get(p.aisle) ?? new Map<number, Place[]>();
    a.set(p.bay, [...(a.get(p.bay) ?? []), p]);
    aisles.set(p.aisle, a);
  }
  return [...aisles.entries()].sort(([x], [y]) => x.localeCompare(y, "en", { numeric: true })).map(([aisle, bays]) => ({
    aisle,
    bays: [...bays.entries()].sort(([x], [y]) => x - y).map(([bay, levels]) => ({ bay, levels: levels.sort((x, y) => y.level - x.level) })),
  }));
}

/** Size field in cm: empty → null, a positive number up to 99999 → number, otherwise "bad". */
export function cm(raw: unknown): number | null | "bad" {
  const v = String(raw ?? "").trim().replace(",", ".");
  if (!v) return null;
  return /^\d{1,5}(\.\d)?$/.test(v) && Number(v) > 0 ? Number(v) : "bad";
}
