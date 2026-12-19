import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { convertChinaOrderAction } from "@/app/actions/purchasing";
import { readRates } from "@/lib/fx";

export const dynamic = "force-dynamic";

/**
 * Check before turning a China order into a purchase invoice in SAR: each line with our code, qty
 * (cartons × pieces), cost per piece (price ¥ × landed rate at the order's rate) and total. No pictures.
 */
export default async function ConvertChinaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  await requirePermission("purchasing.view");
  await requirePermission("purchasing.tab_china");
  await requirePermission("purchasing.china_convert");
  const { t, locale } = await getDict();
  const C = t.cn, K = t.cn.convert;
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: o } = await db().from("purchase_orders").select("*").eq("id", id).eq("kind", "china").maybeSingle();
  if (!o) notFound();
  const [{ data: ls }, { data: sups }, { data: fx }, { count }] = await Promise.all([
    db().from("china_order_lines").select("line_no, supplier_code, description, variant_id, cartons, per_carton, unit_price").eq("order_id", id).order("line_no"),
    db().from("suppliers").select("id, name").eq("active", true).order("name"),
    db().from("settings").select("value").eq("key", "fx_rates").maybeSingle(),
    db().from("purchase_receipts").select("id", { count: "exact", head: true }).eq("order_id", id),
  ]);
  const vids = (ls ?? []).map((l) => l.variant_id).filter(Boolean) as string[];
  const { data: vs } = vids.length ? await db().from("variant_search").select("variant_id, sku, name_en, name_ar, option1, option2").in("variant_id", vids) : { data: [] };
  const v = (vid: string | null) => vs?.find((x) => x.variant_id === vid);
  // same sums as the database (convert_china_order): the landed rate at the order's rate
  const rate = Number(o.rate);
  const usd = readRates(fx?.value).USD ?? 3.75;
  const goodsCny = (ls ?? []).reduce((a, l) => a + Number(l.cartons) * Number(l.per_carton) * Number(l.unit_price), 0);
  const feesSar = Number(o.fee_shipping) + Number(o.fee_customs) + Number(o.fee_other);
  const feesCny = feesSar * (o.fee_currency === "CNY" ? 1 : o.fee_currency === "USD" ? usd / rate : 1 / rate);
  const factor = goodsCny > 0 ? ((goodsCny + feesCny) / goodsCny) * rate : rate;
  const rows = (ls ?? []).map((l) => {
    const qty = Number(l.cartons) * Number(l.per_carton);
    const cost = Math.round(Number(l.unit_price) * factor * 100) / 100;
    return { ...l, qty, cost, total: Math.round(qty * cost * 100) / 100, item: v(l.variant_id) };
  }).filter((r) => r.qty > 0);
  const linked = rows.filter((r) => r.variant_id);
  const unlinked = rows.length - linked.length;
  const grand = linked.reduce((a, r) => a + r.total, 0);
  const m = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const blocked = Boolean(o.converted_to) || (count ?? 0) > 0 || !["draft", "ordered", "shipped"].includes(o.status);
  const err = sp.err ? (K.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  return (
    <>
      <PageHeader title={`${K.title} · ${o.title || `PO-${o.po_no}`}`} subtitle={K.hint} t={t} filename={`china-${o.po_no}-invoice`}>
        <Link href={`/purchasing/china/${o.id}`} className="btn-ghost no-print">← {C.title} PO-{o.po_no}</Link>
      </PageHeader>
      {err && <p className="alert-err mb-4">{err}</p>}
      {o.converted_to && <p className="alert-ok mb-4">{K.converted}: <Link className="underline" href={`/purchasing/${o.converted_to}`}>{K.title}</Link></p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="convert-totals">
        <div className="card"><div className="text-xs text-gray-500">{K.rate}</div><div className="text-xl font-semibold" dir="ltr">{rate}</div></div>
        <div className="card"><div className="text-xs text-gray-500">{K.factor}</div><div className="text-xl font-semibold" dir="ltr" data-testid="convert-factor">{factor.toFixed(4)}</div></div>
        <div className="card"><div className="text-xs text-gray-500">{K.goods} / {K.fees}</div><div className="text-sm font-semibold" dir="ltr">{m(goodsCny * rate)} + {m(goodsCny * (factor - rate))}</div></div>
        <div className="card"><div className="text-xs text-gray-500">{K.grand}</div><div className="text-2xl font-bold text-[var(--brand)]" dir="ltr" data-testid="convert-grand">{m(grand)} SAR</div></div>
      </div>
      <section className="card mb-4 overflow-hidden p-0">
        <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="convert-lines">
          <thead><tr><th>#</th><th>{C.where.line}</th><th>{K.ourCode}</th><th>{K.item}</th><th>{K.qty}</th><th>{K.cost}</th><th>{K.total}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line_no} className={r.variant_id ? "" : "bg-red-50"} data-linked={r.variant_id ? "1" : "0"}>
                <td className="cell-title" dir="ltr">{r.line_no}</td>
                <td data-label={C.where.line} dir="ltr">{r.supplier_code ?? "—"}</td>
                <td data-label={K.ourCode} dir="ltr">{r.item?.sku ?? "—"}</td>
                <td data-label={K.item}>{r.item ? `${(locale === "ar" && r.item.name_ar) || r.item.name_en}${[r.item.option1, r.item.option2].filter(Boolean).length ? " · " + [r.item.option1, r.item.option2].filter(Boolean).join(" / ") : ""}` : <span className="text-red-700">{r.description || "—"} · {K.unlinked}</span>}</td>
                <td data-label={K.qty} dir="ltr">{r.qty}</td>
                <td data-label={K.cost} dir="ltr">{m(r.cost)}</td>
                <td data-label={K.total} dir="ltr" className="font-semibold">{r.variant_id ? m(r.total) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
      <p className="hint mb-4">{K.rounding}</p>
      {!blocked && (
        <form action={convertChinaOrderAction} className="card no-print flex flex-wrap items-end gap-3" data-testid="convert-form">
          <input type="hidden" name="order_id" value={o.id} />
          <input type="hidden" name="client_id" value={crypto.randomUUID()} />
          {!o.supplier_id && (
            <div><label className="label" htmlFor="cv-sup">{K.supplier}</label>
              <select id="cv-sup" name="supplier_id" className="input" required defaultValue=""><option value="">{K.pickSupplier}</option>{(sups ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          )}
          {unlinked > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="skip_unlinked" value="1" /> {K.skip} ({unlinked})</label>}
          <PendingButton label={K.go} pendingLabel="…" />
        </form>
      )}
    </>
  );
}
