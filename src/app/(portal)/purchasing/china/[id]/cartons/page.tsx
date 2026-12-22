import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { CartonPrinter } from "@/components/CartonPrinter";
import type { CartonLine } from "@/lib/carton-labels";

export const dynamic = "force-dynamic";

/** A5 carton sheets for a China order (container): cartons, pieces per carton and CBM as on the order. */
export default async function ChinaCartonsPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("purchasing.tab_china");
  await requirePermission("stock.carton_labels");
  const { t, locale } = await getDict();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: o } = await db().from("purchase_orders").select("id, po_no, title, container, location_id, supplier_id, created_at").eq("id", id).eq("kind", "china").maybeSingle();
  if (!o) notFound();
  const [{ data: ls }, { data: loc }, { data: company }, { data: sup }] = await Promise.all([
    db().from("china_order_lines").select("line_no, description, supplier_code, variant_id, cartons, per_carton, carton_cbm, image_url").eq("order_id", id).order("line_no"),
    db().from("locations").select("name_ar, name_en, address_ar, address_en, phone").eq("id", o.location_id).maybeSingle(),
    db().from("company").select("legal_name_ar, legal_name_en, logo_url").eq("id", 1).maybeSingle(),
    o.supplier_id ? db().from("suppliers").select("name").eq("id", o.supplier_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const vids = (ls ?? []).map((l) => l.variant_id).filter(Boolean) as string[];
  const { data: vs } = vids.length ? await db().from("variant_search").select("variant_id, sku, name_en, name_ar, option1, option2, option3, image_url").in("variant_id", vids) : { data: [] as never[] };
  const ar = locale === "ar";
  const rows: CartonLine[] = (ls ?? []).map((l) => {
    const v = vs?.find((x) => x.variant_id === l.variant_id);
    const per = Math.max(1, Number(l.per_carton) || 1);
    return {
      name: v ? String((ar && v.name_ar) || v.name_en) : l.description || l.supplier_code || "—",
      options: v ? [v.option1, v.option2, v.option3].filter(Boolean).join(" / ") : "",
      sku: v?.sku ?? null,
      image: v?.image_url || l.image_url || null,
      qty: Math.round(Number(l.cartons) * per),
      perCarton: per,
      cbm: Number(l.carton_cbm) > 0 ? Number(l.carton_cbm) : null,
    };
  });
  const L = t.stock.cartons;
  const name = [o.title, o.container].filter(Boolean).join(" · ") || `PO-${o.po_no}`;
  return (
    <>
      <PageHeader title={`${L.title} · ${name}`} subtitle={L.hint} t={t}>
        <Link href={`/purchasing/china/${id}`} className="btn-ghost no-print">← {name}</Link>
      </PageHeader>
      <CartonPrinter
        L={L}
        dir={ar ? "rtl" : "ltr"}
        initial={rows}
        head={{
          company: String((ar ? company?.legal_name_ar : company?.legal_name_en) || company?.legal_name_ar || company?.legal_name_en || ""),
          logo: company?.logo_url || "/brand/logo.png",
          docNo: `PO-${o.po_no}`,
          date: showDate(o.created_at),
          branch: loc ? String((ar ? loc.name_ar : loc.name_en) || loc.name_ar) : "",
          address: loc ? String((ar ? loc.address_ar : loc.address_en) || loc.address_ar || loc.address_en || "") : "",
          phone: loc?.phone ?? "",
          from: [sup?.name, name].filter(Boolean).join(" · "),
        }}
      />
    </>
  );
}
