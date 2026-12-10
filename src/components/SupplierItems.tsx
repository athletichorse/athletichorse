import Link from "next/link";
import type { Dict, Locale } from "@/i18n";
import type { Staff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { itemSupplierAction, linkItemsAction, supplierReorderAction } from "@/app/actions/item-suppliers";

type SP = { loc?: string; iq?: string; all?: string; missing?: string; n?: string; ok?: string };

/** Supplier page: its items (link by code or by ticking search results), and a reorder built from what a store is short of. */
export async function SupplierItems({ t, locale, me, supplierId, sp }: { t: Dict; locale: Locale; me: Staff; supplierId: string; sp: SP }) {
  const L = t.supplierItems;
  const canLink = me.perms.has("purchasing.item_links"), canReorder = me.perms.has("purchasing.reorder") && me.perms.has("purchasing.edit");
  const { data: links } = await db().from("item_suppliers").select("product_id, is_main").eq("supplier_id", supplierId);
  const pids = (links ?? []).map((l) => l.product_id);
  const { data: prods } = pids.length ? await db().from("products").select("id, name_en, name_ar").in("id", pids.slice(0, 1000)) : { data: [] };
  const pname = (p: { name_en: string; name_ar: string }) => (locale === "ar" && p.name_ar) || p.name_en;
  const linked = (links ?? []).map((l) => ({ ...l, name: pname(prods?.find((p) => p.id === l.product_id) ?? { name_en: "—", name_ar: "" }) })).sort((a, b) => a.name.localeCompare(b.name));
  const iq = (sp.iq ?? "").trim().toLowerCase().replace(/[%_\\,()]/g, "").slice(0, 60);
  const { data: found } = canLink && iq ? await db().from("product_list").select("id, name_en, name_ar").ilike("search", `%${iq}%`).order("name_en").limit(50) : { data: [] };
  const linkedSet = new Set(pids);

  // reorder: every colour/size of the linked items at one store
  const { data: locs } = canReorder ? await db().from("locations").select("id, name_en, name_ar").eq("active", true).order("code") : { data: [] };
  const mine = (locs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const loc = mine.find((l) => l.id === sp.loc)?.id ?? mine[0]?.id;
  type V = { id: string; product_id: string; sku: string | null; option1: string | null; option2: string | null; reorder_level: string | null };
  const vars: V[] = [];
  if (canReorder && loc && pids.length) {
    for (let i = 0; i < pids.length; i += 200) {
      const { data } = await db().from("product_variants").select("id, product_id, sku, option1, option2, reorder_level").eq("active", true).in("product_id", pids.slice(i, i + 200));
      vars.push(...((data ?? []) as V[]));
    }
  }
  const qty = new Map<string, number>();
  for (let i = 0; i < vars.length; i += 200) {
    const { data } = await db().from("stock_levels").select("variant_id, qty").eq("location_id", loc ?? "").in("variant_id", vars.slice(i, i + 200).map((v) => v.id));
    for (const r of data ?? []) qty.set(r.variant_id, Number(r.qty));
  }
  const need = (v: V) => {
    const q = qty.get(v.id) ?? 0;
    if (v.reorder_level !== null) { const r = Number(v.reorder_level); return q <= r ? Math.max(1, r * 2 - q) : 0; }
    return q <= 0 ? 1 : 0;
  };
  const rows = vars.map((v) => ({ ...v, have: qty.get(v.id) ?? 0, need: need(v), name: linked.find((l) => l.product_id === v.product_id)?.name ?? "—" }))
    .filter((r) => sp.all === "1" || r.need > 0).sort((a, b) => a.name.localeCompare(b.name) || String(a.sku).localeCompare(String(b.sku))).slice(0, 300);
  const lname = (l: { name_en: string; name_ar: string }) => (locale === "ar" ? l.name_ar : l.name_en) || l.name_ar;

  return (
    <>
      <section id="items" className="card mb-4 overflow-hidden p-0" data-testid="supplier-items">
        <h2 className="card-title px-5 pt-5">{L.title} ({linked.length})</h2>
        {sp.ok === "linked" && <p className="alert-ok mx-5">{L.linked.replace("{n}", String(Number(sp.n) || 0))}</p>}
        {sp.missing && <p className="alert-err mx-5" data-testid="link-missing">{L.missing}: <span dir="ltr">{sp.missing}</span></p>}
        <div className="overflow-x-auto"><table className="table table-compact">
          <thead><tr><th>{L.item}</th><th>{L.main}</th>{canLink && <th className="no-print"></th>}</tr></thead>
          <tbody>
            {linked.length === 0 && <tr><td colSpan={3} className="text-gray-500">{L.none}</td></tr>}
            {linked.map((l) => (
              <tr key={l.product_id} data-item={l.name}>
                <td className="cell-title"><Link href={`/products/${l.product_id}`} className="hover:text-[var(--brand)]">{l.name}</Link></td>
                <td data-label={L.main}>{l.is_main ? <span className="badge-green">{L.main}</span> : canLink ? (
                  <form action={itemSupplierAction}><input type="hidden" name="supplier_id" value={supplierId} /><input type="hidden" name="product_id" value={l.product_id} /><input type="hidden" name="do" value="main" /><button className="text-xs text-[var(--brand)] underline">{L.makeMain}</button></form>
                ) : "—"}</td>
                {canLink && <td className="no-print"><form action={itemSupplierAction}><input type="hidden" name="supplier_id" value={supplierId} /><input type="hidden" name="product_id" value={l.product_id} /><input type="hidden" name="do" value="remove" /><button className="text-xs text-red-600 underline">{L.remove}</button></form></td>}
              </tr>
            ))}
          </tbody>
        </table></div>
        {canLink && (
          <div className="no-print grid gap-4 border-t border-[var(--line)] p-5 lg:grid-cols-2">
            <form action={linkItemsAction} className="space-y-2" data-testid="link-codes">
              <input type="hidden" name="supplier_id" value={supplierId} />
              <label className="label" htmlFor="li-codes">{L.pasteCodes}</label>
              <textarea id="li-codes" name="codes" rows={3} className="input" dir="ltr" placeholder="100100 100101 …" required />
              <button className="btn-primary">{L.link}</button>
            </form>
            <div className="space-y-2">
              <form action={`/purchasing/suppliers/${supplierId}#items`} className="flex gap-2">
                <input name="iq" defaultValue={sp.iq ?? ""} aria-label={L.search} placeholder={L.search} className="input min-w-0 flex-1" />
                <button className="btn-ghost">{L.find}</button>
              </form>
              {iq && (
                <form action={linkItemsAction} data-testid="link-found">
                  <input type="hidden" name="supplier_id" value={supplierId} />
                  {(found ?? []).length === 0 ? <p className="text-sm text-gray-500">{L.noneFound}</p> : (
                    <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
                      {(found ?? []).map((p) => (
                        <li key={p.id}><label className="flex items-center gap-2">
                          <input type="checkbox" name="product" value={p.id} defaultChecked={linkedSet.has(p.id)} disabled={linkedSet.has(p.id)} className="h-4 w-4 accent-[var(--brand)]" />
                          {pname(p)}{linkedSet.has(p.id) && <span className="badge-gray">{L.added}</span>}
                        </label></li>
                      ))}
                    </ul>
                  )}
                  {(found ?? []).length > 0 && <button className="btn-primary mt-2">{L.linkTicked}</button>}
                </form>
              )}
            </div>
          </div>
        )}
      </section>

      {canReorder && linked.length > 0 && (
        <section id="reorder" className="card mb-4 overflow-hidden p-0" data-testid="supplier-reorder">
          <h2 className="card-title px-5 pt-5">{L.reorder}</h2>
          <p className="hint px-5">{L.reorderHint}</p>
          <div className="no-print flex flex-wrap gap-2 px-5 py-3">
            {mine.map((l) => <Link key={l.id} href={`/purchasing/suppliers/${supplierId}?loc=${l.id}${sp.all === "1" ? "&all=1" : ""}#reorder`} className={l.id === loc ? "btn-primary" : "btn-ghost"}>{lname(l)}</Link>)}
            <Link href={`/purchasing/suppliers/${supplierId}?loc=${loc}${sp.all === "1" ? "" : "&all=1"}#reorder`} className="btn-ghost ms-auto">{sp.all === "1" ? L.onlyShort : L.showAll}</Link>
          </div>
          <form action={supplierReorderAction}>
            <input type="hidden" name="supplier_id" value={supplierId} /><input type="hidden" name="loc" value={loc ?? ""} />
            <div className="overflow-x-auto"><table className="table table-compact">
              <thead><tr><th>{L.item}</th><th>SKU</th><th>{L.have}</th><th>{L.reorderLevel}</th><th>{L.order}</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="text-gray-500">{L.nothingShort}</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-title">{r.name}{[r.option1, r.option2].filter(Boolean).length ? ` · ${[r.option1, r.option2].filter(Boolean).join(" / ")}` : ""}</td>
                    <td data-label="SKU" className="font-mono text-xs" dir="ltr">{r.sku ?? "—"}</td>
                    <td data-label={L.have} className={r.have <= 0 ? "font-semibold text-red-600" : ""}>{r.have}</td>
                    <td data-label={L.reorderLevel}>{r.reorder_level === null ? "—" : Number(r.reorder_level)}</td>
                    <td data-label={L.order}><input name={`q:${r.id}`} defaultValue={r.need || ""} aria-label={`${L.order} ${r.sku ?? r.name}`} className="input w-20" dir="ltr" inputMode="decimal" /></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {rows.length > 0 && <div className="flex justify-end p-4"><button className="btn-primary" data-testid="reorder-create">{L.createPo}</button></div>}
          </form>
        </section>
      )}
    </>
  );
}
