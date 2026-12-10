import { TableColumnFilter } from "@/components/TableColumnFilter";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { viewableLocations } from "@/components/StockTabs";
import { RULES, applyRule, type Rule } from "@/lib/stock-rules";

export const dynamic = "force-dynamic";
type SortKey = "name" | "sku" | "qty" | "reorder" | "price";

/** Branch shortages: items whose stock matches a rule (=, ≠, >, ≥, <, ≤) against a number or each item's reorder level. */
export default async function ShortagesPage({ searchParams }: { searchParams: Promise<{ loc?: string; rule?: string; value?: string; reorder?: string; sort?: string; dir?: string; q?: string; page?: string }> }) {
  const me = await requirePermission("stock.view");
  const { t, locale } = await getDict();
  const F = t.stock.flow;
  const sp = await searchParams;
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("active", true).order("code");
  const view = viewableLocations(locs ?? [], me);
  const loc = view.find((l) => l.id === sp.loc)?.id ?? view[0]?.id;
  const rule = (RULES as readonly string[]).includes(sp.rule ?? "") ? (sp.rule as Rule) : "<=";
  const useReorder = sp.reorder === "1";
  const value = Number.isFinite(Number(sp.value)) && sp.value !== undefined && sp.value !== "" ? Number(sp.value) : 0;
  const sort = (["name", "sku", "qty", "reorder", "price"] as const).includes(sp.sort as SortKey) ? (sp.sort as SortKey) : "qty";
  const dir = sp.dir === "desc" ? -1 : 1;
  const q = (sp.q ?? "").trim().toLowerCase().replace(/[%_\\]/g, "").slice(0, 60);
  type R = { variant_id: string; product_id: string; sku: string | null; name_en: string; name_ar: string; option1: string | null; option2: string | null; option3: string | null; price: string; qty: string; reorder_level: string | null };
  const rows: R[] = [];
  if (loc) {
    for (let from = 0; from < 50_000; from += 1000) {
      let query = db().from("stock_shortage_list").select("variant_id, product_id, sku, name_en, name_ar, option1, option2, option3, price, qty, reorder_level").eq("location_id", loc).order("variant_id").range(from, from + 999);
      if (q) query = query.ilike("search", `%${q}%`);
      const { data } = await query;
      rows.push(...((data ?? []) as R[]));
      if (!data || data.length < 1000) break;
    }
  }
  const hits = rows.filter((r) => {
    if (useReorder) return r.reorder_level !== null && applyRule(Number(r.qty), rule, Number(r.reorder_level));
    return applyRule(Number(r.qty), rule, value);
  });
  const name = (r: R) => `${(locale === "ar" && r.name_ar) || r.name_en}${[r.option1, r.option2, r.option3].filter(Boolean).length ? ` · ${[r.option1, r.option2, r.option3].filter(Boolean).join(" / ")}` : ""}`;
  const key = (r: R): string | number => sort === "name" ? name(r) : sort === "sku" ? r.sku ?? "" : sort === "qty" ? Number(r.qty) : sort === "reorder" ? Number(r.reorder_level ?? -1) : Number(r.price);
  hits.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  // where else it is: every other store that has the item, so they know where to ask for a transfer
  const PER = 100; // a page at a time: light on phones
  const pages = Math.max(1, Math.ceil(hits.length / PER));
  const pg = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const shown = hits.slice((pg - 1) * PER, pg * PER);
  const lname = new Map((locs ?? []).map((l) => [l.id, (locale === "ar" ? l.name_ar : l.name_en) || l.name_ar || l.name_en]));
  const elsewhere = new Map<string, { name: string; qty: number }[]>();
  const showElsewhere = me.perms.has("stock.shortages_elsewhere");
  for (let k = 0; showElsewhere && k < shown.length; k += 200) {
    const { data } = await db().from("stock_levels").select("variant_id, location_id, qty").in("variant_id", shown.slice(k, k + 200).map((r) => r.variant_id)).neq("location_id", loc ?? "").gt("qty", 0);
    for (const x of data ?? []) if (lname.has(x.location_id)) (elsewhere.get(x.variant_id) ?? elsewhere.set(x.variant_id, []).get(x.variant_id)!).push({ name: lname.get(x.location_id)!, qty: Number(x.qty) });
  }
  const base = { loc: loc ?? "", rule, value: String(value), reorder: useReorder ? "1" : "", q: sp.q ?? "" };
  const sortHref = (k: SortKey) => `/stock/shortages?${new URLSearchParams({ ...base, sort: k, dir: sort === k && dir === 1 ? "desc" : "asc" })}`;
  const pageHref = (n: number) => `/stock/shortages?${new URLSearchParams({ ...base, sort, dir: dir === 1 ? "asc" : "desc", page: String(n) })}`;
  const th = (k: SortKey, label: string) => <th><Link href={sortHref(k)} className="hover:text-gray-900">{label}{sort === k ? (dir === 1 ? " ▲" : " ▼") : ""}</Link></th>;
  return (
    <>
      <PageHeader title={F.tabs.shortages} t={t} filename="shortages" />
      <form className="card no-print mb-4 flex flex-wrap items-end gap-3" action="/stock/shortages">
        <div><label className="label">{t.stock.location}</label><select name="loc" defaultValue={loc} className="input w-auto">{view.map((l) => <option key={l.id} value={l.id}>{locale === "ar" ? l.name_ar : l.name_en || l.name_ar}</option>)}</select></div>
        <div><label className="label">{F.rule}</label><select name="rule" defaultValue={rule} className="input w-auto" dir="ltr">{RULES.map((r) => <option key={r} value={r}>{r === "!=" ? "≠" : r === ">=" ? "≥" : r === "<=" ? "≤" : r}</option>)}</select></div>
        <div><label className="label">{F.compareValue}</label><input name="value" defaultValue={String(value)} className="input w-24" dir="ltr" inputMode="decimal" /></div>
        <label className="flex items-center gap-2 pb-2.5 text-sm"><input type="checkbox" name="reorder" value="1" defaultChecked={useReorder} className="h-4 w-4 accent-[var(--brand)]" /> {F.useReorder}</label>
        <div className="min-w-48 flex-1"><label className="label">{F.filter}</label><input name="q" defaultValue={sp.q ?? ""} className="input" /></div>
        <button className="btn-primary">{F.show}</button>
      </form>
      <TableColumnFilter t={t}>
      <div className="card overflow-hidden p-0"><div className="overflow-x-auto">
        <table className="table" data-export>
          <thead><tr>{th("name", t.stock.item)}{th("sku", "SKU")}{th("price", F.price)}{th("qty", t.stock.onHand)}{th("reorder", t.products.extras.reorder)}{showElsewhere && <th>{F.elsewhere}</th>}</tr></thead>
          <tbody>
            {hits.length === 0 && <tr><td colSpan={showElsewhere ? 6 : 5} className="py-10 text-center text-gray-500">{F.none}</td></tr>}
            {shown.map((r) => (
              <tr key={r.variant_id}>
                <td className="cell-title"><Link href={`/products/${r.product_id}`} className="hover:text-[var(--brand)]">{name(r)}</Link></td>
                <td data-label="SKU" className="font-mono text-xs" dir="ltr">{r.sku ?? "—"}</td>
                <td data-label={F.price} dir="ltr">{Number(r.price).toFixed(2)}</td>
                <td data-label={t.stock.onHand} className={`font-semibold ${Number(r.qty) < 0 ? "text-red-600" : ""}`}>{Number(r.qty)}</td>
                <td data-label={t.products.extras.reorder}>{r.reorder_level === null ? "—" : Number(r.reorder_level)}</td>
                {showElsewhere && <td data-label={F.elsewhere} className="text-xs" data-testid="shortage-elsewhere">{(elsewhere.get(r.variant_id) ?? []).sort((a, b) => b.qty - a.qty).map((x) => `${x.name}: ${x.qty}`).join(" · ") || "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div></div>
      </TableColumnFilter>
      <div className="no-print mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
        <span className="text-xs text-gray-500">{hits.length} / {rows.length}</span>
        {pages > 1 && (
          <span className="flex items-center gap-2" data-testid="shortage-pages">
            {pg > 1 && <Link href={pageHref(pg - 1)} className="btn-ghost">{t.products.prev}</Link>}
            <span>{pg} {t.products.of} {pages}</span>
            {pg < pages && <Link href={pageHref(pg + 1)} className="btn-ghost">{t.products.next}</Link>}
          </span>
        )}
      </div>
    </>
  );
}
