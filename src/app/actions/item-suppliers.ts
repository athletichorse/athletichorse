"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { canUseLocation, requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { readRates } from "@/lib/fx";

const isId = (x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);
async function staff(key: "purchasing.item_links" | "purchasing.reorder") {
  const s = await requireStaff();
  return s.perms.has("purchasing.view") && s.perms.has(key) ? s : null;
}

/** Link items to a supplier: pasted codes (one per line or separated by spaces/commas) and/or ticked items. */
export async function linkItemsAction(form: FormData) {
  const supplierId = String(form.get("supplier_id") ?? "");
  const back = (q: string) => redirect(`/purchasing/suppliers/${supplierId}?${q}#items`);
  const s = await staff("purchasing.item_links");
  if (!s || !isId(supplierId)) return back("err=forbidden");
  const codes = [...new Set(String(form.get("codes") ?? "").split(/[\s,،;]+/).map((c) => c.trim()).filter(Boolean))].slice(0, 500);
  const ids = new Set(form.getAll("product").map(String).filter(isId));
  const missing: string[] = [];
  if (codes.length) {
    const found = new Map<string, string>();
    for (let i = 0; i < codes.length; i += 200) {
      const chunk = codes.slice(i, i + 200);
      const [{ data: v }, { data: c }] = await Promise.all([
        db().from("product_variants").select("sku, product_id").in("sku", chunk),
        db().from("product_codes").select("code, variant_id").in("code", chunk),
      ]);
      for (const r of v ?? []) if (r.sku) found.set(String(r.sku), r.product_id);
      const vids = (c ?? []).map((r) => r.variant_id);
      if (vids.length) {
        const { data: pv } = await db().from("product_variants").select("id, product_id").in("id", vids);
        for (const r of c ?? []) { const p = pv?.find((x) => x.id === r.variant_id); if (p) found.set(String(r.code), p.product_id); }
      }
    }
    for (const c of codes) { const p = found.get(c); if (p) ids.add(p); else missing.push(c); }
  }
  if (!ids.size) return back(`err=no_items${missing.length ? `&missing=${encodeURIComponent(missing.slice(0, 50).join(" "))}` : ""}`);
  const { data: have } = await db().from("item_suppliers").select("product_id").eq("supplier_id", supplierId).in("product_id", [...ids]);
  const fresh = [...ids].filter((p) => !(have ?? []).some((h) => h.product_id === p));
  if (fresh.length) {
    const { data: mains } = await db().from("item_suppliers").select("product_id").eq("is_main", true).in("product_id", fresh);
    const hasMain = new Set((mains ?? []).map((m) => m.product_id));
    const { error } = await db().from("item_suppliers").insert(fresh.map((p) => ({ product_id: p, supplier_id: supplierId, is_main: !hasMain.has(p), created_by: s.id })));
    if (error) return back(`err=${encodeURIComponent(error.message)}`);
  }
  await audit(s.id, "supplier.items_link", "supplier", supplierId, { linked: fresh.length, not_found: missing.length });
  revalidatePath(`/purchasing/suppliers/${supplierId}`);
  back(`ok=linked&n=${fresh.length}${missing.length ? `&missing=${encodeURIComponent(missing.slice(0, 50).join(" "))}` : ""}`);
}

/** Remove a link, or make this supplier the item's main one. From the supplier's page or the item's page. */
export async function itemSupplierAction(form: FormData) {
  const supplierId = String(form.get("supplier_id") ?? ""), productId = String(form.get("product_id") ?? "");
  const from = form.get("from") === "product" ? `/products/${productId}?` : `/purchasing/suppliers/${supplierId}?`;
  const back = (q: string) => redirect(`${from}${q}`);
  const s = await staff("purchasing.item_links");
  if (!s || !isId(supplierId) || !isId(productId)) return back("err=forbidden");
  const what = String(form.get("do") ?? "");
  if (what === "remove") {
    await db().from("item_suppliers").delete().eq("product_id", productId).eq("supplier_id", supplierId);
  } else if (what === "main") {
    await db().from("item_suppliers").update({ is_main: false }).eq("product_id", productId).eq("is_main", true);
    await db().from("item_suppliers").update({ is_main: true }).eq("product_id", productId).eq("supplier_id", supplierId);
  } else if (what === "add") {
    const { data: mains } = await db().from("item_suppliers").select("product_id").eq("product_id", productId).eq("is_main", true);
    const { error } = await db().from("item_suppliers").upsert({ product_id: productId, supplier_id: supplierId, is_main: !(mains ?? []).length, created_by: s.id }, { onConflict: "product_id,supplier_id" });
    if (error) return back(`err=${encodeURIComponent(error.message)}`);
  } else return back("err=bad_request");
  await audit(s.id, "supplier.item_link", "product", productId, { supplier_id: supplierId, do: what });
  revalidatePath(from.split("?")[0]);
  back("ok=1");
}

/** Supplier reorder: the typed quantities become a draft purchase order for that store, at the last price paid to this supplier. */
export async function supplierReorderAction(form: FormData) {
  const supplierId = String(form.get("supplier_id") ?? ""), loc = String(form.get("loc") ?? "");
  const back = (q: string) => redirect(`/purchasing/suppliers/${supplierId}?loc=${loc}&${q}#reorder`);
  const s = await staff("purchasing.reorder");
  if (!s || !s.perms.has("purchasing.edit") || !isId(supplierId) || !isId(loc) || !canUseLocation(s, loc)) return back("err=forbidden");
  const wanted: { variant_id: string; qty: number }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("q:")) continue;
    const id = k.slice(2), qty = Number(String(v).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
    if (isId(id) && Number.isFinite(qty) && qty > 0) wanted.push({ variant_id: id, qty: Math.round(qty * 1000) / 1000 });
  }
  if (!wanted.length) return back("err=no_lines");
  const { data: sup } = await db().from("suppliers").select("currency").eq("id", supplierId).maybeSingle();
  if (!sup) return back("err=bad_supplier");
  // last price paid to this supplier for each item (else the item's cost)
  const { data: pos } = await db().from("purchase_orders").select("id, rate").eq("supplier_id", supplierId).neq("status", "cancelled").order("po_no", { ascending: false }).limit(200);
  const ids = wanted.map((w) => w.variant_id);
  const { data: past } = (pos ?? []).length ? await db().from("purchase_order_lines").select("order_id, variant_id, unit_cost").in("order_id", (pos ?? []).map((p) => p.id)).in("variant_id", ids) : { data: [] };
  const order = new Map((pos ?? []).map((p, i) => [p.id, i]));
  const last = new Map<string, number>();
  for (const l of [...(past ?? [])].sort((a, b) => (order.get(a.order_id) ?? 0) - (order.get(b.order_id) ?? 0))) if (!last.has(l.variant_id)) last.set(l.variant_id, Number(l.unit_cost));
  const { data: vs } = await db().from("product_variants").select("id, cost").in("id", ids);
  const { data: fx } = await db().from("settings").select("value").eq("key", "fx_rates").maybeSingle();
  const rate = sup.currency === "SAR" ? 1 : readRates(fx?.value)[sup.currency] || 1;
  const lines = wanted.map((w) => ({ variant_id: w.variant_id, qty: String(w.qty), unit_cost: (last.get(w.variant_id) ?? Math.round((Number(vs?.find((v) => v.id === w.variant_id)?.cost ?? 0) / rate) * 10000) / 10000).toFixed(4) }));
  const { data, error } = await db().rpc("save_purchase_order", {
    p: { id: null, client_id: randomUUID(), supplier_id: supplierId, location_id: loc, currency: sup.currency, rate: String(rate), expected_on: null, supplier_ref: "", notes: "Supplier reorder", status: "draft", user_id: s.id, lines },
  });
  if (error || !data) return back(`err=${encodeURIComponent(error?.message ?? "error")}`);
  const r = data as { id: string; po_no: number };
  await audit(s.id, "purchase.reorder", "purchase_order", r.id, { po_no: r.po_no, lines: lines.length });
  revalidatePath("/purchasing");
  redirect(`/purchasing/${r.id}?ok=1`);
}
