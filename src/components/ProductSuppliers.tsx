import Link from "next/link";
import { Fold } from "./Fold";
import type { Dict } from "@/i18n";
import type { Staff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { itemSupplierAction } from "@/app/actions/item-suppliers";

/** Item page: the suppliers this item comes from (main one marked); add, make main, remove. */
export async function ProductSuppliers({ t, me, productId }: { t: Dict; me: Staff; productId: string }) {
  if (!me.perms.has("purchasing.view")) return null;
  const L = t.supplierItems;
  const canLink = me.perms.has("purchasing.item_links");
  const [{ data: links }, { data: sups }] = await Promise.all([
    db().from("item_suppliers").select("supplier_id, is_main").eq("product_id", productId),
    db().from("suppliers").select("id, name, active").order("name"),
  ]);
  const name = (id: string) => sups?.find((s) => s.id === id)?.name ?? "—";
  const linked = new Set((links ?? []).map((l) => l.supplier_id));
  const hidden = (sid: string, what: string) => (<><input type="hidden" name="supplier_id" value={sid} /><input type="hidden" name="product_id" value={productId} /><input type="hidden" name="do" value={what} /><input type="hidden" name="from" value="product" /></>);
  return (
    <Fold testId="product-suppliers" className="no-print mt-6" title={L.product}>
      <div className="px-5 pb-5">
      {(links ?? []).length === 0 ? <p className="text-sm text-gray-500">{L.none}</p> : (
        <ul className="space-y-2 text-sm">
          {(links ?? []).map((l) => (
            <li key={l.supplier_id} className="flex flex-wrap items-center gap-2">
              <Link href={`/purchasing/suppliers/${l.supplier_id}`} className="font-medium hover:text-[var(--brand)]">{name(l.supplier_id)}</Link>
              {l.is_main ? <span className="badge-green">{L.main}</span> : canLink && <form action={itemSupplierAction}>{hidden(l.supplier_id, "main")}<button className="text-xs text-[var(--brand)] underline">{L.makeMain}</button></form>}
              {canLink && <form action={itemSupplierAction}>{hidden(l.supplier_id, "remove")}<button className="text-xs text-red-600 underline">{L.remove}</button></form>}
            </li>
          ))}
        </ul>
      )}
      {canLink && (
        <form action={itemSupplierAction} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="product_id" value={productId} /><input type="hidden" name="do" value="add" /><input type="hidden" name="from" value="product" />
          <div className="min-w-48 flex-1"><label className="label" htmlFor="ps-sup">{L.addSupplier}</label>
            <select id="ps-sup" name="supplier_id" className="input" required defaultValue="">
              <option value="" disabled>{L.choose}</option>
              {(sups ?? []).filter((s) => s.active && !linked.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
          <button className="btn-ghost">{L.addSupplier}</button>
        </form>
      )}
    </div>
    </Fold>
  );
}
