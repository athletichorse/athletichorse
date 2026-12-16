import Link from "next/link";
import { ScanIntoForm } from "@/components/ScanIntoForm";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { formatDateTime, showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { viewableLocations } from "@/components/StockTabs";
import { docNumber } from "@/lib/doc-number";

export const dynamic = "force-dynamic";
const NONE = "00000000-0000-0000-0000-000000000000";

/** Item activity (حركة صنف): balance at the start of the period, every stock change in order with the running balance, balance at the end. */
export default async function ItemActivityPage({ searchParams }: { searchParams: Promise<{ sku?: string; from?: string; to?: string; loc?: string }> }) {
  await requirePermission("stock.view");
  const me = await requirePermission("stock.item_activity");
  const { t, locale } = await getDict();
  const A = t.itemActivity;
  const sp = await searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  const isDay = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const from = isDay(sp.from) ? sp.from! : `${today.slice(0, 7)}-01`, to = isDay(sp.to) ? sp.to! : today;
  const { data: allLocs } = await db().from("locations").select("id, code, name_en, name_ar").eq("active", true).order("code");
  const view = viewableLocations(allLocs ?? [], me);
  const loc = view.find((l) => l.id === sp.loc)?.id ?? "";
  const ids = loc ? [loc] : view.map((l) => l.id);
  const lname = (id: string) => { const l = allLocs?.find((x) => x.id === id); return l ? (locale === "ar" ? l.name_ar : l.name_en || l.name_ar) : "—"; };
  const sku = (sp.sku ?? "").trim().slice(0, 60);
  let item: { variant_id: string; product_id: string; name: string; options: string } | null = null;
  let opening = 0, closing = 0;
  let rows: { id: number; at: string; kind: string; qty: number; bal: number; where: string; doc: string; href?: string; by: string }[] = [];
  if (sku) {
    let { data: v } = await db().from("variant_search").select("variant_id, product_id, name_en, name_ar, option1, option2, option3").eq("sku", sku).maybeSingle();
    if (!v) {
      const { data: c } = await db().from("product_codes").select("variant_id").eq("code", sku).limit(1);
      if (c?.length) ({ data: v } = await db().from("variant_search").select("variant_id, product_id, name_en, name_ar, option1, option2, option3").eq("variant_id", c[0].variant_id).maybeSingle());
    }
    if (v) {
      item = { variant_id: v.variant_id, product_id: v.product_id, name: String((locale === "ar" && v.name_ar) || v.name_en), options: [v.option1, v.option2, v.option3].filter(Boolean).join(" / ") };
      const startIso = new Date(`${from}T00:00:00+03:00`).toISOString(), endIso = new Date(`${to}T23:59:59.999+03:00`).toISOString();
      // balance at the start: the last movement before the period, per store
      const starts = await Promise.all(ids.map((id) => db().from("stock_movements").select("qty_after").eq("variant_id", v.variant_id).eq("location_id", id).lt("created_at", startIso).order("id", { ascending: false }).limit(1)));
      opening = starts.reduce((a, r) => a + Number(r.data?.[0]?.qty_after ?? 0), 0);
      const { data: mv } = await db().from("stock_movement_list").select("id, created_at, kind, qty_change, location_id, ref_type, ref_id, doc_no, user_name")
        .eq("variant_id", v.variant_id).in("location_id", ids.length ? ids : [NONE]).gte("created_at", startIso).lte("created_at", endIso).order("id").limit(5000);
      const running = (mv ?? []).map((m) => Number(m.qty_change)).reduce<number[]>((acc, q) => [...acc, (acc.at(-1) ?? opening) + q], []);
      rows = (mv ?? []).map((m, i) => {
        const k = String(m.kind);
        return {
          id: Number(m.id), at: String(m.created_at), kind: (t.stock.kinds as Record<string, string>)[k] ?? k, qty: Number(m.qty_change), bal: Math.round(running[i] * 1000) / 1000, where: lname(String(m.location_id)),
          doc: m.doc_no ? docNumber(k === "transfer_out" || k === "transfer_in" ? "transfer" : k, m.doc_no) : String(m.ref_type ?? ""),
          href: m.ref_type === "invoice" || m.ref_type === "credit_note" ? `/sales/${m.ref_id}` : undefined, by: String(m.user_name ?? "—"),
        };
      });
      closing = rows.at(-1)?.bal ?? opening;
    }
  }
  const qIn = rows.reduce((a, r) => a + Math.max(0, r.qty), 0), qOut = rows.reduce((a, r) => a + Math.max(0, -r.qty), 0);
  const stat = (label: string, value: number, tone = "") => <div className="card p-4"><div className="text-sm text-gray-500">{label}</div><div className={`text-2xl font-semibold ${tone}`} dir="ltr">{value.toLocaleString("en-US")}</div></div>;
  return (
    <>
      <PageHeader title={A.title} subtitle={A.subtitle} t={t} filename={`item-activity-${sku || "item"}`} />
      <form className="card no-print mb-4 flex flex-wrap items-end gap-3" action="/stock/item" data-testid="item-activity-form">
        <div className="min-w-40 flex-1"><label className="label" htmlFor="ia-sku">{A.item}</label><div className="flex gap-2"><input id="ia-sku" name="sku" defaultValue={sku} placeholder="SKU / barcode" className="input min-w-0 flex-1" dir="ltr" required />{me.perms.has("pos.camera_scan") && <ScanIntoForm name="sku" label={t.pos.extra.camera} unsupported={t.pos.extra.cameraUnsupported} />}</div></div>
        <div><label className="label" htmlFor="ia-from">{A.from}</label><input id="ia-from" type="date" name="from" defaultValue={from} className="input" dir="ltr" /></div>
        <div><label className="label" htmlFor="ia-to">{A.to}</label><input id="ia-to" type="date" name="to" defaultValue={to} className="input" dir="ltr" /></div>
        <div><label className="label" htmlFor="ia-loc">{A.store}</label><select id="ia-loc" name="loc" defaultValue={loc} className="input"><option value="">{t.stock.allLocations}</option>{view.map((l) => <option key={l.id} value={l.id}>{lname(l.id)}</option>)}</select></div>
        <button className="btn-primary">{A.show}</button>
      </form>
      {sku && !item && <p className="alert-err">{A.notFound}</p>}
      {item && (
        <>
          <h2 className="mb-3 text-lg font-semibold"><Link href={`/products/${item.product_id}`} className="hover:text-[var(--brand)]">{item.name}</Link> {item.options && <span className="text-sm font-normal text-gray-500">{item.options}</span>} <span className="font-mono text-sm text-gray-500" dir="ltr">{sku}</span></h2>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="item-activity-totals">
            {stat(A.opening, opening)}{stat(A.in, qIn, "text-emerald-700")}{stat(A.out, qOut, "text-red-600")}{stat(A.closing, closing)}
          </div>
          <section className="card overflow-hidden p-0">
            <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="item-activity">
              <thead><tr><th>{A.when}</th><th>{A.type}</th><th>{A.store}</th><th>{A.in}</th><th>{A.out}</th><th>{A.balance}</th><th>{A.doc}</th><th>{A.by}</th></tr></thead>
              <tbody>
                <tr><td className="cell-title text-xs" dir="ltr">{showDate(from)}</td><td data-label={A.type} className="font-medium">{A.opening}</td><td data-label={A.store}>{loc ? lname(loc) : t.stock.allLocations}</td><td data-label={A.in}></td><td data-label={A.out}></td><td data-label={A.balance} dir="ltr" className="font-semibold">{opening}</td><td data-label={A.doc}></td><td data-label={A.by}></td></tr>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-title text-xs">{formatDateTime(new Date(r.at), locale)}</td>
                    <td data-label={A.type}><span className="badge-gray">{r.kind}</span></td>
                    <td data-label={A.store}>{r.where}</td>
                    <td data-label={A.in} dir="ltr" className="text-emerald-700">{r.qty > 0 ? r.qty : ""}</td>
                    <td data-label={A.out} dir="ltr" className="text-red-600">{r.qty < 0 ? -r.qty : ""}</td>
                    <td data-label={A.balance} dir="ltr" className="font-semibold">{r.bal}</td>
                    <td data-label={A.doc} dir="ltr">{r.href ? <Link href={r.href} className="underline">{r.doc}</Link> : r.doc}</td>
                    <td data-label={A.by} className="text-sm">{r.by}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-gray-500">{A.none}</td></tr>}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </>
  );
}
