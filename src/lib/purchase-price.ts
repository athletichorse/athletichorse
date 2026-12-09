import "server-only";
import { db } from "@/lib/supabase/admin";

/** Lines priced above the item's current cost (in SAR), not yet received: these need approval. */
export async function higherPrices(orderId: string): Promise<{ lineNo: number; variantId: string; newSar: number; costSar: number }[]> {
  const { data: o } = await db().from("purchase_orders").select("rate, kind").eq("id", orderId).maybeSingle();
  if (!o || o.kind === "china") return [];
  const { data: ls } = await db().from("purchase_order_lines").select("line_no, variant_id, unit_cost, qty, received_qty").eq("order_id", orderId);
  const open = (ls ?? []).filter((l) => Number(l.received_qty) < Number(l.qty));
  if (!open.length) return [];
  const { data: vs } = await db().from("product_variants").select("id, cost").in("id", open.map((l) => l.variant_id));
  return open.map((l) => ({ lineNo: l.line_no, variantId: l.variant_id, newSar: Math.round(Number(l.unit_cost) * Number(o.rate) * 100) / 100, costSar: Number(vs?.find((v) => v.id === l.variant_id)?.cost ?? 0) }))
    .filter((x) => x.costSar > 0 && x.newSar > x.costSar + 0.004);
}
