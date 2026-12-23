import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { ReceivePurchase } from "@/components/ReceivePurchase";
import { ReturnPurchase } from "@/components/ReturnPurchase";
import { approvePricesAction, fixPurchasePriceAction, setPurchaseStatusAction } from "@/app/actions/purchasing";
import { higherPrices } from "@/lib/purchase-price";
import type { PoStatus } from "@/lib/purchasing";
import { cartons, fill } from "@/lib/logistics";
import { showDate } from "@/lib/time";

export const dynamic = "force-dynamic";

/** One purchase order: items (ordered / received / left), receiving, and what was received so far. */
export default async function PurchasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const me = await requirePermission("purchasing.view");
  await requirePermission("purchasing.tab_orders");
  const { t, locale } = await getDict();
  const P = t.purchasing;
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: o } = await db().from("purchase_orders").select("*").eq("id", id).maybeSingle();
  if (!o) notFound();
  const [{ data: ls }, { data: sup }, { data: loc }, { data: rcs }, { data: rets }] = await Promise.all([
    db().from("purchase_order_lines").select("line_no, variant_id, qty, unit_cost, gross_unit_cost, landed_unit_sar, received_qty").eq("order_id", id).order("line_no"),
    db().from("suppliers").select("id, name, factory").eq("id", o.supplier_id).maybeSingle(),
    db().from("locations").select("name_en, name_ar").eq("id", o.location_id).maybeSingle(),
    db().from("purchase_receipts").select("id, bill_no, received_on, amount, amount_sar, stock_doc_id, created_at").eq("order_id", id).order("created_at"),
    db().from("purchase_returns").select("id, return_no, returned_on, reason, amount, amount_sar, stock_doc_id").eq("order_id", id).order("created_at"),
  ]);
  const ids = (ls ?? []).map((l) => l.variant_id);
  const docIds = [...(rcs ?? []), ...(rets ?? [])].map((r) => r.stock_doc_id).filter(Boolean) as string[];
  const [{ data: vs }, { data: docs }] = await Promise.all([
    ids.length ? db().from("variant_search").select("variant_id, product_id, sku, option1, option2, option3, name_en, name_ar").in("variant_id", ids) : Promise.resolve({ data: [] as { variant_id: string; product_id: string; sku: string | null; option1: string | null; option2: string | null; option3: string | null; name_en: string; name_ar: string }[] }),
    docIds.length ? db().from("stock_docs").select("id, doc_no").in("id", docIds) : Promise.resolve({ data: [] as { id: string; doc_no: number }[] }),
  ]);
  const v = (vid: string) => vs?.find((x) => x.variant_id === vid);
  const pids = [...new Set((vs ?? []).map((x) => x.product_id))];
  const { data: packs } = pids.length ? await db().from("products").select("id, units_per_carton, carton_cbm, bin_location").in("id", pids) : { data: [] as { id: string; units_per_carton: number | null; carton_cbm: number | null; bin_location: string | null }[] };
  const packOf = (vid: string) => packs?.find((x) => x.id === v(vid)?.product_id);
  const lineCbm = (ls ?? []).map((l) => cartons(Number(l.qty), packOf(l.variant_id)));
  const totCartons = lineCbm.reduce((a, x) => a + (x.cartons ?? 0), 0);
  const totCbm = Math.round(lineCbm.reduce((a, x) => a + (x.cbm ?? 0), 0) * 1000) / 1000;
  const nameOf = (vid: string) => { const x = v(vid); return `${String((locale === "ar" && x?.name_ar) || x?.name_en || "")}${[x?.option1, x?.option2, x?.option3].filter(Boolean).length ? " · " + [x?.option1, x?.option2, x?.option3].filter(Boolean).join(" / ") : ""}`; };
  const status = o.status as PoStatus;
  const hasReceipts = (rcs ?? []).length > 0;
  const china = o.kind === "china";
  const canEdit = me.perms.has("purchasing.edit") && ["draft", "ordered"].includes(status) && !hasReceipts && !china;
  const canReceive = me.perms.has("purchasing.receive") && ["draft", "ordered", "shipped", "partial"].includes(status) && (me.locations === "all" || me.locations.includes(o.location_id)) && !o.converted_to;
  const left = (ls ?? []).map((l) => ({ lineNo: l.line_no, name: nameOf(l.variant_id), sku: v(l.variant_id)?.sku ?? null, left: Number(l.qty) - Number(l.received_qty) })).filter((l) => l.left > 0);
  const hi = canReceive || me.perms.has("purchasing.approve_price") ? await higherPrices(o.id) : [];
  const needsOk = hi.length > 0 && !o.price_ok_at;
  const canFix = me.perms.has("purchasing.edit_posted") && !china;
  const retIds = (rets ?? []).map((r) => r.id);
  const { data: retLines } = retIds.length ? await db().from("purchase_return_lines").select("line_no, qty").in("return_id", retIds) : { data: [] as { line_no: number; qty: number }[] };
  const backQty = (lineNo: number) => (retLines ?? []).filter((x) => x.line_no === lineNo).reduce((a, x) => a + Number(x.qty), 0);
  const canReturn = me.perms.has("purchasing.return") && (me.locations === "all" || me.locations.includes(o.location_id));
  const returnable = (ls ?? []).map((l) => ({ lineNo: l.line_no, name: nameOf(l.variant_id), sku: v(l.variant_id)?.sku ?? null, can: Number(l.received_qty) - backQty(l.line_no) })).filter((l) => l.can > 0);
  const err = sp.err ? (P.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-[var(--line)] py-1.5 text-sm last:border-0"><span className="text-gray-500">{label}</span><span className="text-end font-medium">{value}</span></div>
  );
  return (
    <>
      <PageHeader title={`${P.order} PO-${o.po_no}${o.title ? ` · ${o.title}` : ""}`} subtitle={`${sup?.name ?? ""} · ${P.statuses[status]}`} t={t} filename={`po-${o.po_no}`}>
        <div className="no-print flex flex-wrap gap-2">
          <Link href="/purchasing" className="btn-ghost">← {P.back}</Link>
          {china && <Link href={`/purchasing/china/${o.id}`} className="btn-ghost" data-testid="po-open-china">{t.cn.title}{o.title ? ` · ${o.title}` : ""}</Link>}
          {canEdit && <Link href={`/purchasing/new?id=${o.id}`} className="btn-ghost">{P.edit}</Link>}
          {canEdit && status === "draft" && (
            <form action={setPurchaseStatusAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="ordered" /><PendingButton label={P.markOrdered} pendingLabel={P.saving} /></form>
          )}
          {canEdit && (
            <form action={setPurchaseStatusAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="cancelled" />
              <details className="relative"><summary className="btn-ghost cursor-pointer list-none text-red-700">{P.cancelOrder}</summary>
                <div className="absolute end-0 z-10 mt-1 w-64 rounded-lg border border-[var(--line)] bg-white p-3 shadow-lg"><p className="mb-2 text-sm">{P.cancelSure}</p><PendingButton label={t.yes} pendingLabel={P.saving} className="btn-primary !bg-red-700" /></div>
              </details>
            </form>
          )}
        </div>
      </PageHeader>
      {err && <p className="alert-err mb-4">{err}</p>}
      {sp.ok && <p className="alert-ok mb-4" data-testid={sp.ok === "converted" ? "po-converted" : undefined}>{sp.ok === "converted" ? t.cn.convert.done : t.saved}</p>}
      {o.source_id && <p className="mb-4 text-sm" data-testid="po-from-china"><Link className="underline" href={`/purchasing/china/${o.source_id}`}>{t.cn.convert.from}</Link></p>}
      {o.converted_to && <p className="alert-ok mb-4" data-testid="po-is-converted"><Link className="underline" href={`/purchasing/${o.converted_to}`}>{t.cn.convert.converted}</Link></p>}
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <section className="card">
          {row(P.supplier, sup ? <Link href={`/purchasing/suppliers/${sup.id}`} className="underline">{sup.name}</Link> : "—")}
          {sup?.factory && row(P.factory, sup.factory)}
          {row(P.store, (locale === "ar" && loc?.name_ar) || loc?.name_en || "—")}
          {row(P.status, P.statuses[status])}
        </section>
        <section className="card">
          {row(P.currency, `${o.currency}${o.currency !== "SAR" ? ` · 1 = ${Number(o.rate)} SAR` : ""}`)}
          {row(P.total, <span dir="ltr">{Number(o.total).toFixed(2)} {o.currency}</span>)}
          {Number(o.discount ?? 0) > 0 && row(P.extras.discount, <span dir="ltr" className="text-red-700" data-testid="po-discount">− {Number(o.discount).toFixed(2)} {o.currency}</span>)}
          {o.currency !== "SAR" && row(P.totalSar, <span dir="ltr">{(Number(o.total) * Number(o.rate)).toFixed(2)} SAR</span>)}
          {Number(o.extra_cost ?? 0) > 0 && row(P.extras.extraCost, <span data-testid="po-extra-cost"><span dir="ltr">+ {Number(o.extra_cost).toFixed(2)} SAR</span>{o.extra_note ? ` · ${o.extra_note}` : ""}</span>)}
          {row(P.expected, showDate(o.expected_on))}
          {o.supplier_ref && row(P.supplierRef, <span dir="ltr">{o.supplier_ref}</span>)}
          {o.notes && row(P.notes, o.notes)}
        </section>
      </div>
      <section className="card mb-4 overflow-hidden p-0">
        <h2 className="card-title px-5 pt-5">{P.items} ({(ls ?? []).length})</h2>
        <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="po-lines">
          <thead><tr><th>{P.item}</th><th>SKU</th><th>{P.qty}</th><th>{P.received}</th><th>{P.unitCost}</th><th>{P.lineTotal}</th><th>{P.cartonsTotal}</th><th>CBM</th></tr></thead>
          <tbody>
            {(ls ?? []).map((l) => (
              <tr key={l.line_no}>
                <td className="cell-title">{v(l.variant_id)?.product_id ? <Link href={`/products/${v(l.variant_id)?.product_id}`} className="hover:text-[var(--brand)]">{nameOf(l.variant_id)}</Link> : nameOf(l.variant_id)}</td>
                <td data-label="SKU" dir="ltr" className="font-mono text-xs">{v(l.variant_id)?.sku ?? "—"}</td>
                <td data-label={P.qty} dir="ltr">{Number(l.qty)}</td>
                <td data-label={P.received} dir="ltr">{Number(l.received_qty)}</td>
                <td data-label={P.unitCost} dir="ltr">{Number(l.unit_cost).toFixed(2)}
                  {l.gross_unit_cost !== null && Number(l.gross_unit_cost) !== Number(l.unit_cost) && <div className="text-xs text-gray-400 line-through">{Number(l.gross_unit_cost).toFixed(2)}</div>}
                  {l.landed_unit_sar !== null && Number(o.extra_cost ?? 0) > 0 && <div className="text-xs text-gray-500" data-testid="po-piece-cost">{P.extras.pieceCost}: {Number(l.landed_unit_sar).toFixed(2)} SAR</div>}
                  {canFix && Number(l.received_qty) > 0 && (
                    <details className="no-print" data-testid="fix-price"><summary className="cursor-pointer text-xs text-[var(--brand)]">{P.price.fix}</summary>
                      <form action={fixPurchasePriceAction} className="mt-1 flex gap-1">
                        <input type="hidden" name="id" value={o.id} /><input type="hidden" name="line_no" value={l.line_no} />
                        <input name="unit_cost" defaultValue={Number(l.unit_cost)} className="input w-24 py-1" dir="ltr" inputMode="decimal" aria-label={`${P.price.fix} ${v(l.variant_id)?.sku ?? ""}`} />
                        <button className="btn-ghost py-1">{P.save}</button>
                      </form>
                    </details>
                  )}
                </td>
                <td data-label={P.lineTotal} dir="ltr" className="font-semibold">{(Number(l.qty) * Number(l.unit_cost)).toFixed(2)}</td>
                <td data-label={P.cartonsTotal} dir="ltr">{lineCbm[(ls ?? []).indexOf(l)].cartons ?? "—"}</td>
                <td data-label="CBM" dir="ltr">{lineCbm[(ls ?? []).indexOf(l)].cbm ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <p className="mb-4 text-sm" data-testid="po-cbm-total">{P.cartonsTotal}: <b dir="ltr">{totCartons}</b> · {P.cbmTotal}: <b dir="ltr">{totCbm} CBM</b>{totCbm > 0 && <> · {fill(totCbm).map((c) => `${P.containers[c.key]} ${c.pct}%`).join(" · ")}</>}</p>
      {needsOk && (
        <section className="alert-err no-print mb-4" data-testid="price-approval">
          <p className="font-semibold">{P.price.title}</p>
          <ul className="my-2 list-disc ps-5 text-sm">{hi.map((x) => <li key={x.lineNo}>{nameOf(x.variantId)}: <span dir="ltr">{x.costSar.toFixed(2)} → {x.newSar.toFixed(2)} SAR</span></li>)}</ul>
          {me.perms.has("purchasing.approve_price")
            ? <form action={approvePricesAction}><input type="hidden" name="id" value={o.id} /><PendingButton label={P.price.approve} pendingLabel={P.saving} /></form>
            : <p className="text-sm">{P.price.wait}</p>}
        </section>
      )}
      {hi.length > 0 && o.price_ok_at && <p className="alert-ok no-print mb-4 text-sm" data-testid="price-approved">{P.price.approved}</p>}
      {canReceive && left.length > 0 && <div className="no-print mb-4"><ReceivePurchase t={t} orderId={o.id} lines={left} /></div>}
      {canReturn && returnable.length > 0 && <div className="no-print mb-4"><ReturnPurchase t={t} orderId={o.id} lines={returnable} /></div>}
      {(rets ?? []).length > 0 && (
        <section className="card mb-4 overflow-hidden p-0">
          <h2 className="card-title px-5 pt-5">{P.ret.list}</h2>
          <div className="overflow-x-auto"><table className="table table-compact" data-testid="po-returns">
            <thead><tr><th>#</th><th>{P.ret.on}</th><th>{P.ret.reason}</th><th>{P.stockDoc}</th><th>{P.amount}</th><th>{P.amountSar}</th></tr></thead>
            <tbody>
              {(rets ?? []).map((r) => {
                const d = docs?.find((x) => x.id === r.stock_doc_id);
                return (
                  <tr key={r.id}>
                    <td className="cell-title" dir="ltr">R-{r.return_no}</td>
                    <td data-label={P.ret.on}>{showDate(r.returned_on)}</td>
                    <td data-label={P.ret.reason}>{r.reason || "—"}</td>
                    <td data-label={P.stockDoc}>{d ? <><Link href={`/stock/docs/${d.id}`} className="underline" dir="ltr">{d.doc_no}</Link>{me.perms.has("stock.carton_labels") && <> · <Link href={`/stock/docs/${d.id}/cartons`} className="underline" data-testid="po-cartons">{t.stock.cartons.title}</Link></>}</> : "—"}</td>
                    <td data-label={P.amount} dir="ltr">{Number(r.amount).toFixed(2)} {o.currency}</td>
                    <td data-label={P.amountSar} dir="ltr">{Number(r.amount_sar).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </section>
      )}
      <section className="card overflow-hidden p-0">
        <h2 className="card-title px-5 pt-5">{P.receipts}</h2>
        {!hasReceipts ? <p className="px-5 pb-5 text-sm text-gray-500">{P.noReceipts}</p> : (
          <div className="overflow-x-auto"><table className="table table-compact" data-testid="po-receipts">
            <thead><tr><th>{P.receivedOn}</th><th>{P.billNo}</th><th>{P.stockDoc}</th><th>{P.amount}</th><th>{P.amountSar}</th></tr></thead>
            <tbody>
              {(rcs ?? []).map((r) => {
                const d = docs?.find((x) => x.id === r.stock_doc_id);
                return (
                  <tr key={r.id}>
                    <td className="cell-title">{showDate(r.received_on)}</td>
                    <td data-label={P.billNo} dir="ltr">{r.bill_no || "—"}</td>
                    <td data-label={P.stockDoc}>{d ? <><Link href={`/stock/docs/${d.id}`} className="underline" dir="ltr">{d.doc_no}</Link>{me.perms.has("stock.carton_labels") && <> · <Link href={`/stock/docs/${d.id}/cartons`} className="underline" data-testid="po-cartons">{t.stock.cartons.title}</Link></>}</> : "—"}</td>
                    <td data-label={P.amount} dir="ltr">{Number(r.amount).toFixed(2)} {o.currency}</td>
                    <td data-label={P.amountSar} dir="ltr">{Number(r.amount_sar).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
