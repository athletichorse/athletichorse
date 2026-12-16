import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate, showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { addWebHoldsAction, endWebHoldAction } from "@/app/actions/web-offers";
import { MIN_WEBSITE_PRICE } from "@/lib/shopify-admin";

export const dynamic = "force-dynamic";

/** Website-only offers: items whose website price the portal leaves alone until a day. */
export default async function WebOffersPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; missing?: string }> }) {
  await requirePermission("products.web_offers");
  const { t, locale } = await getDict();
  const W = t.webOffers;
  const sp = await searchParams;
  const today = riyadhDate(new Date());
  const { data: holds } = await db().from("website_price_holds").select("variant_id, until, note, created_at").order("until");
  const ids = (holds ?? []).map((h) => h.variant_id);
  const { data: vs } = ids.length ? await db().from("variant_search").select("variant_id, sku, name_en, name_ar, option1, option2, price").in("variant_id", ids) : { data: [] as { variant_id: string; sku: string | null; name_en: string; name_ar: string; option1: string | null; option2: string | null; price: number }[] };
  const v = (id: string) => vs?.find((x) => x.variant_id === id);
  const err = sp.err ? (W.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  return (
    <>
      <PageHeader title={W.title} subtitle={W.hint} t={t} filename="website-offers" />
      {err && <p className="alert-err mb-4" role="alert">{err}</p>}
      {sp.ok && <p className="alert-ok mb-4" role="status">{sp.ok === "ended" ? W.ended : `${W.added} ${sp.ok}`}{sp.missing ? ` · ${W.missing}: ${sp.missing}` : ""}</p>}
      <form action={addWebHoldsAction} className="card no-print mb-4 grid gap-3 sm:grid-cols-2" data-testid="web-hold-form">
        <div className="sm:col-span-2"><label className="label" htmlFor="wh-codes">{W.codes}</label><textarea id="wh-codes" name="codes" rows={3} className="input" dir="ltr" required /></div>
        <div><label className="label" htmlFor="wh-until">{W.until}</label><input id="wh-until" type="date" name="until" min={today} className="input" dir="ltr" required /></div>
        <div><label className="label" htmlFor="wh-note">{W.note}</label><input id="wh-note" name="note" className="input" maxLength={200} /></div>
        <div className="sm:col-span-2"><PendingButton label={W.add} pendingLabel={W.saving} /></div>
      </form>
      <section className="card overflow-hidden p-0"><div className="overflow-x-auto">
        <table className="table table-compact" data-export data-testid="web-holds">
          <thead><tr><th>{t.stock.item}</th><th>SKU</th><th>{W.portalPrice}</th><th>{W.until}</th><th>{W.note}</th><th className="no-print"></th></tr></thead>
          <tbody>
            {(holds ?? []).length === 0 && <tr><td colSpan={6} className="py-8 text-center text-gray-500">{W.none}</td></tr>}
            {(holds ?? []).map((h) => {
              const x = v(h.variant_id);
              const over = h.until < today;
              return (
                <tr key={h.variant_id} className={over ? "opacity-60" : ""}>
                  <td className="cell-title">{(locale === "ar" && x?.name_ar) || x?.name_en || "—"}{x?.option1 ? ` · ${[x.option1, x.option2].filter(Boolean).join(" / ")}` : ""}</td>
                  <td data-label="SKU" dir="ltr" className="font-mono text-xs">{x?.sku ?? "—"}</td>
                  <td data-label={W.portalPrice} dir="ltr">{x ? Number(x.price).toFixed(2) : "—"}</td>
                  <td data-label={W.until} dir="ltr">{showDate(h.until)}{over && <span className="badge-gray ms-1">{W.over}</span>}</td>
                  <td data-label={W.note}>{h.note}</td>
                  <td className="no-print"><form action={endWebHoldAction}><input type="hidden" name="variant_id" value={h.variant_id} /><button className="text-sm text-red-600 underline">{W.end}</button></form></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div></section>
      <p className="mt-3 text-xs text-gray-500">{W.minPrice.replace("{n}", String(MIN_WEBSITE_PRICE))}</p>
    </>
  );
}
