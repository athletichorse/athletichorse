"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertPermission } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

const back = (q: string) => redirect(`/products/levels?${q}`);
const names = (form: FormData) => ({
  name_en: String(form.get("name_en") ?? "").trim().slice(0, 60),
  name_ar: String(form.get("name_ar") ?? "").trim().slice(0, 60),
  sort: Math.max(0, Math.min(999, Math.floor(Number(form.get("sort")) || 0))),
});

/** New price level (e.g. VIP). Its code comes from the English name. */
export async function createLevelAction(form: FormData) {
  const staff = await assertPermission("products.edit");
  const n = names(form);
  if (!n.name_en && !n.name_ar) return back("err=name");
  const base = (n.name_en || "level").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "level";
  const code = base === "wholesale" ? `wholesale_${Date.now().toString(36).slice(-4)}` : `${base}_${Date.now().toString(36).slice(-4)}`;
  const [{ data: sameEn }, { data: sameAr }] = await Promise.all([
    n.name_en ? db().from("price_levels").select("id").ilike("name_en", n.name_en.replace(/[%_\\]/g, "")).limit(1) : Promise.resolve({ data: [] }),
    n.name_ar ? db().from("price_levels").select("id").eq("name_ar", n.name_ar).limit(1) : Promise.resolve({ data: [] }),
  ]);
  if (sameEn?.length || sameAr?.length) return back("err=duplicate");
  const { data, error } = await db().from("price_levels").insert({ code, name_en: n.name_en || n.name_ar, name_ar: n.name_ar, sort: n.sort }).select("id").single();
  if (error || !data) return back(`err=${encodeURIComponent(error?.message ?? "error")}`);
  await audit(staff.id, "price_level.create", "price_level", data.id, { name: n.name_en || n.name_ar });
  revalidatePath("/products/levels");
  back("ok=1");
}

/** Rename, reorder, turn a level on or off. */
export async function saveLevelAction(form: FormData) {
  const staff = await assertPermission("products.edit");
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return back("err=bad_request");
  const n = names(form);
  if (!n.name_en && !n.name_ar) return back("err=name");
  const { error } = await db().from("price_levels").update({ name_en: n.name_en || n.name_ar, name_ar: n.name_ar, sort: n.sort, active: form.get("active") === "on" }).eq("id", id);
  if (error) return back(`err=${encodeURIComponent(error.message)}`);
  await audit(staff.id, "price_level.update", "price_level", id, { name: n.name_en || n.name_ar, active: form.get("active") === "on" });
  revalidatePath("/products/levels");
  back("ok=1");
}

/** Work out a level's prices from a %: off the sale price, or on top of the cost. Empty prices only, unless "replace" is ticked. */
export async function fillLevelByPercentAction(form: FormData) {
  await assertPermission("products.edit");
  const staff = await assertPermission("products.level_percent");
  const id = String(form.get("id") ?? "");
  const basis = form.get("basis") === "cost" ? "cost" : "sale";
  if (basis === "cost" && !staff.perms.has("products.view_cost")) return back("err=bad_request");
  const pct = Number(String(form.get("percent") ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace("٫", "."));
  if (!/^[0-9a-f-]{36}$/i.test(id) || !Number.isFinite(pct) || pct < 0 || (basis === "sale" ? pct >= 100 : pct > 1000)) return back("err=percent");
  const replace = form.get("replace") === "on";
  const { data: level } = await db().from("price_levels").select("id, code").eq("id", id).maybeSingle();
  if (!level) return back("err=bad_request");
  const vars: { id: string; price: number | string | null; cost: number | string | null; wholesale_price: number | string | null }[] = [];
  for (let from = 0; from < 200_000; from += 1000) {
    const { data } = await db().from("product_variants").select("id, price, cost, wholesale_price").order("id").range(from, from + 999);
    vars.push(...((data ?? []) as typeof vars));
    if (!data || data.length < 1000) break;
  }
  const have = new Set<string>();
  if (level.code !== "wholesale" && !replace) {
    for (let from = 0; from < 200_000; from += 1000) {
      const { data } = await db().from("variant_level_prices").select("variant_id").eq("level_id", id).range(from, from + 999);
      for (const r of data ?? []) have.add(r.variant_id);
      if (!data || data.length < 1000) break;
    }
  }
  const out: { variant_id: string; price: number }[] = [];
  for (const v of vars) {
    const base = Number(basis === "cost" ? v.cost : v.price);
    if (!Number.isFinite(base) || base <= 0) continue;
    if (!replace && (level.code === "wholesale" ? v.wholesale_price !== null : have.has(v.id))) continue;
    out.push({ variant_id: v.id, price: levelPrice(base, basis, pct) });
  }
  if (level.code === "wholesale") {
    for (const r of out) await db().from("product_variants").update({ wholesale_price: r.price }).eq("id", r.variant_id);
  } else {
    for (let i = 0; i < out.length; i += 500) {
      const { error } = await db().from("variant_level_prices").upsert(out.slice(i, i + 500).map((r) => ({ ...r, level_id: id, updated_at: new Date().toISOString() })));
      if (error) return back(`err=${encodeURIComponent(error.message)}`);
    }
  }
  await audit(staff.id, "price_level.fill", "price_level", id, { basis, percent: pct, replace, items: out.length });
  revalidatePath("/products/levels");
  back(`ok=1&filled=${out.length}`);
}

/** Level price from a %: sale × (1 − %) or cost × (1 + %), rounded to 2 decimals. */
function levelPrice(base: number, basis: "sale" | "cost", pct: number): number {
  const p = basis === "sale" ? base * (1 - pct / 100) : base * (1 + pct / 100);
  return Math.round(p * 100) / 100;
}
