"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { assertPermission } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { pushPrices } from "@/lib/website-push";

const back = (q: string) => redirect(`/products/web-offers?${q}`);

/** Keep these items' website price (a website-only offer) until the day given. Codes (SKU = barcode): one per line or comma-separated. */
export async function addWebHoldsAction(form: FormData) {
  const s = await assertPermission("products.web_offers");
  const until = String(form.get("until") ?? "");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < today) return back("err=until");
  const codes = [...new Set(String(form.get("codes") ?? "").split(/[\s,،]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 500);
  if (!codes.length) return back("err=codes");
  const { data: vs } = await db().from("product_variants").select("id, sku").in("sku", codes);
  const found = vs ?? [];
  if (!found.length) return back("err=none");
  const note = String(form.get("note") ?? "").slice(0, 200);
  const { error } = await db().from("website_price_holds").upsert(found.map((v) => ({ variant_id: v.id, until, note, created_by: s.id })));
  if (error) return back(`err=${encodeURIComponent(error.message.slice(0, 80))}`);
  const missing = codes.filter((c) => !found.some((v) => v.sku === c));
  await audit(s.id, "website.price_hold", "product_variant", null, { items: found.length, until, note });
  revalidatePath("/products/web-offers");
  back(`ok=${found.length}${missing.length ? `&missing=${encodeURIComponent(missing.slice(0, 20).join(", "))}` : ""}`);
}

/** End a hold now: the portal's price goes back to the website. */
export async function endWebHoldAction(form: FormData) {
  const s = await assertPermission("products.web_offers");
  const id = String(form.get("variant_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return back("err=codes");
  await db().from("website_price_holds").delete().eq("variant_id", id);
  await audit(s.id, "website.price_hold_end", "product_variant", id, {});
  after(() => pushPrices([id]));
  revalidatePath("/products/web-offers");
  back("ok=ended");
}
