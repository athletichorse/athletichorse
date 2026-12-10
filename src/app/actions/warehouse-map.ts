"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canUseLocation, requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { cm, placeCode } from "@/lib/warehouse-map";

const isId = (x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);
async function staff(key: "stock.map_items" | "stock.map_edit", loc: string) {
  const s = await requireStaff();
  return s.perms.has("stock.map") && s.perms.has(key) && isId(loc) && (canUseLocation(s, loc) || s.perms.has("stock.all_locations")) ? s : null;
}
const go = (loc: string, q: string, place?: string) => redirect(`/stock/map?loc=${loc}${place ? `&place=${place}` : ""}&${q}#map`);

/** Keep the item's "place in the store" text in step with the map. */
async function syncBin(productId: string) {
  const { data } = await db().from("warehouse_place_items").select("place_id").eq("product_id", productId);
  const ids = (data ?? []).map((r) => r.place_id as string);
  const { data: ps } = ids.length ? await db().from("warehouse_places").select("aisle, bay, level").in("id", ids) : { data: [] };
  const text = (ps ?? []).map((p) => placeCode(p as { aisle: string; bay: number; level: number })).sort().join(", ").slice(0, 60);
  await db().from("products").update({ bin_location: text || null }).eq("id", productId);
}

/** Add an aisle: bays × levels, each place with the same size (can be changed one by one later). */
export async function addAisleAction(form: FormData) {
  const loc = String(form.get("location_id") ?? "");
  const s = await staff("stock.map_edit", loc);
  if (!s) return go(loc, "err=forbidden");
  const aisle = String(form.get("aisle") ?? "").trim().toUpperCase();
  const bays = Number(form.get("bays")), levels = Number(form.get("levels"));
  const L = cm(form.get("length_cm")), W = cm(form.get("width_cm")), H = cm(form.get("height_cm")), K = cm(form.get("max_kg"));
  if (!/^[A-Z0-9]{1,6}$/.test(aisle) || !Number.isInteger(bays) || bays < 1 || bays > 200 || !Number.isInteger(levels) || levels < 1 || levels > 20 || [L, W, H, K].includes("bad")) return go(loc, "err=bad");
  const { data: had } = await db().from("warehouse_places").select("id").eq("location_id", loc).eq("aisle", aisle).limit(1);
  if (had?.length) return go(loc, "err=aisle_exists");
  const rows = [];
  for (let b = 1; b <= bays; b++) for (let l = 1; l <= levels; l++) rows.push({ location_id: loc, aisle, bay: b, level: l, length_cm: L, width_cm: W, height_cm: H, max_kg: K, created_by: s.id });
  const { error } = await db().from("warehouse_places").insert(rows);
  if (error) return go(loc, "err=bad");
  await audit(s.id, "warehouse.aisle_add", "location", loc, { aisle, bays, levels });
  revalidatePath("/stock/map");
  return go(loc, "ok=aisle");
}

/** One place: change its size, or remove it (only when empty). */
export async function placeAction(form: FormData) {
  const loc = String(form.get("location_id") ?? ""), id = String(form.get("place_id") ?? "");
  const s = await staff("stock.map_edit", loc);
  if (!s || !isId(id)) return go(loc, "err=forbidden");
  if (form.get("do") === "remove") {
    const { count } = await db().from("warehouse_place_items").select("place_id", { count: "exact", head: true }).eq("place_id", id);
    if (count) return go(loc, "err=not_empty", id);
    await db().from("warehouse_places").delete().eq("id", id).eq("location_id", loc);
    await audit(s.id, "warehouse.place_remove", "location", loc, { place: id });
    revalidatePath("/stock/map");
    return go(loc, "ok=removed");
  }
  const L = cm(form.get("length_cm")), W = cm(form.get("width_cm")), H = cm(form.get("height_cm")), K = cm(form.get("max_kg"));
  if ([L, W, H, K].includes("bad")) return go(loc, "err=bad", id);
  await db().from("warehouse_places").update({ length_cm: L, width_cm: W, height_cm: H, max_kg: K }).eq("id", id).eq("location_id", loc);
  await audit(s.id, "warehouse.place_size", "location", loc, { place: id });
  revalidatePath("/stock/map");
  return go(loc, "ok=saved", id);
}

/** Draw a store's aisles across (rows) or down (columns). */
export async function mapDirectionAction(form: FormData) {
  const loc = String(form.get("location_id") ?? "");
  const s = await staff("stock.map_edit", loc);
  if (!s) return go(loc, "err=forbidden");
  const dir = form.get("dir") === "down" ? "down" : "across";
  await db().from("warehouse_map_settings").upsert({ location_id: loc, aisles_dir: dir, updated_at: new Date().toISOString() }, { onConflict: "location_id" });
  revalidatePath("/stock/map");
  return go(loc, "ok=saved");
}

/** Put an item on a place (by its code) or take it off. */
export async function placeItemAction(form: FormData) {
  const loc = String(form.get("location_id") ?? ""), id = String(form.get("place_id") ?? "");
  const s = await staff("stock.map_items", loc);
  if (!s || !isId(id)) return go(loc, "err=forbidden");
  const { data: place } = await db().from("warehouse_places").select("id").eq("id", id).eq("location_id", loc).maybeSingle();
  if (!place) return go(loc, "err=forbidden");
  if (form.get("do") === "remove") {
    const pid = String(form.get("product_id") ?? "");
    if (!isId(pid)) return go(loc, "err=bad", id);
    await db().from("warehouse_place_items").delete().eq("place_id", id).eq("product_id", pid);
    await syncBin(pid);
    await audit(s.id, "warehouse.item_off", "product", pid, { place: id });
    revalidatePath("/stock/map");
    return go(loc, "ok=item_off", id);
  }
  const code = String(form.get("code") ?? "").trim();
  if (!code || code.length > 60) return go(loc, "err=no_item", id);
  const [{ data: v }, { data: c }] = await Promise.all([
    db().from("product_variants").select("product_id").ilike("sku", code.replace(/[%_\\]/g, (x) => `\\${x}`)).limit(1).maybeSingle(),
    db().from("product_codes").select("variant_id").eq("code", code).limit(1).maybeSingle(),
  ]);
  let pid = v?.product_id as string | undefined;
  if (!pid && c?.variant_id) pid = (await db().from("product_variants").select("product_id").eq("id", c.variant_id).maybeSingle()).data?.product_id as string | undefined;
  if (!pid) return go(loc, `err=no_item&code=${encodeURIComponent(code)}`, id);
  await db().from("warehouse_place_items").upsert({ place_id: id, product_id: pid, added_by: s.id }, { onConflict: "place_id,product_id", ignoreDuplicates: true });
  await syncBin(pid);
  await audit(s.id, "warehouse.item_on", "product", pid, { place: id });
  revalidatePath("/stock/map");
  return go(loc, "ok=item_on", id);
}
