import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { docNumber } from "@/lib/doc-number";
import { viewableLocations } from "@/components/StockTabs";
import { CartonPrinter } from "@/components/CartonPrinter";
import type { CartonLine } from "@/lib/carton-labels";

export const dynamic = "force-dynamic";

/**
 * A5 carton sheets for a receipt (warehouse receipt or a container from China) or a transfer:
 * one page per carton. Pieces per carton and carton size come from the China order lines
 * (containers) or the product's logistics, and can be changed here before printing.
 */
export default async function CartonLabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePermission("stock.carton_labels");
  const { t, locale } = await getDict();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: d } = await db().from("stock_doc_list").select("*").eq("id", id).maybeSingle();
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar, address_ar, address_en, phone").order("code");
  const view = viewableLocations(locs ?? [], me).map((l) => l.id);
  if (!d || !["receipt", "transfer"].includes(d.kind) || !(view.includes(d.location_id) || (d.to_location_id && view.includes(d.to_location_id)))) notFound();

  const [{ data: lines }, { data: company }, { data: rc }] = await Promise.all([
    db().from("stock_doc_lines").select("line_no, variant_id, qty, received_qty").eq("doc_id", id).order("line_no"),
    db().from("company").select("legal_name_ar, legal_name_en, logo_url").eq("id", 1).maybeSingle(),
    db().from("purchase_receipts").select("order_id, supplier_id").eq("stock_doc_id", id).maybeSingle(),
  ]);
  const vids = [...new Set((lines ?? []).map((l) => l.variant_id))];
  const [{ data: vs }, { data: pv }, { data: china }, { data: sup }, { data: po }] = await Promise.all([
    vids.length ? db().from("variant_search").select("variant_id, sku, name_en, name_ar, option1, option2, option3, image_url").in("variant_id", vids) : Promise.resolve({ data: [] as never[] }),
    vids.length ? db().from("product_variants").select("id, product_id").in("id", vids) : Promise.resolve({ data: [] as never[] }),
    rc?.order_id ? db().from("china_order_lines").select("variant_id, per_carton, carton_cbm").eq("order_id", rc.order_id) : Promise.resolve({ data: [] as never[] }),
    rc?.supplier_id ? db().from("suppliers").select("name").eq("id", rc.supplier_id).maybeSingle() : Promise.resolve({ data: null }),
    rc?.order_id ? db().from("purchase_orders").select("po_no, title, container").eq("id", rc.order_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const pids = [...new Set((pv ?? []).map((x) => x.product_id))];
  const { data: prods } = pids.length ? await db().from("products").select("id, units_per_carton, carton_cbm").in("id", pids) : { data: [] as { id: string; units_per_carton: number | null; carton_cbm: number | null }[] };

  const rows: CartonLine[] = (lines ?? []).map((l) => {
    const v = vs?.find((x) => x.variant_id === l.variant_id);
    const p = prods?.find((x) => x.id === pv?.find((y) => y.id === l.variant_id)?.product_id);
    const c = china?.find((x) => x.variant_id === l.variant_id);
    const qty = Number(d.kind === "transfer" && l.received_qty !== null ? l.received_qty : l.qty);
    return {
      name: v ? String((locale === "ar" && v.name_ar) || v.name_en) : "—",
      options: v ? [v.option1, v.option2, v.option3].filter(Boolean).join(" / ") : "",
      sku: v?.sku ?? null,
      image: v?.image_url || null,
      qty,
      perCarton: Math.max(1, Number(c?.per_carton || p?.units_per_carton || qty || 1)),
      cbm: Number(c?.carton_cbm || p?.carton_cbm || 0) || null,
    };
  });
  const dest = locs?.find((x) => x.id === (d.kind === "transfer" ? d.to_location_id : d.location_id));
  const ar = locale === "ar";
  const poName = po ? [po.title, po.container].filter(Boolean).join(" · ") || `PO ${po.po_no}` : "";
  const L = t.stock.cartons;
  return (
    <>
      <PageHeader title={`${L.title} · ${docNumber(d.kind, d.doc_no)}`} subtitle={L.hint} t={t}>
        <Link href={`/stock/docs/${id}`} className="btn-ghost no-print">← {docNumber(d.kind, d.doc_no)}</Link>
      </PageHeader>
      <CartonPrinter
        L={L}
        dir={ar ? "rtl" : "ltr"}
        initial={rows}
        head={{
          company: String((ar ? company?.legal_name_ar : company?.legal_name_en) || company?.legal_name_ar || company?.legal_name_en || ""),
          logo: company?.logo_url || "/brand/logo.png",
          docNo: docNumber(d.kind, d.doc_no),
          date: showDate(d.created_at),
          branch: dest ? String((ar ? dest.name_ar : dest.name_en) || dest.name_ar) : "",
          address: dest ? String((ar ? dest.address_ar : dest.address_en) || dest.address_ar || dest.address_en || "") : "",
          phone: dest?.phone ?? "",
          from: [sup?.name, poName].filter(Boolean).join(" · "),
        }}
      />
    </>
  );
}
