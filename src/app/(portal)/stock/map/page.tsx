import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { viewableLocations } from "@/components/StockTabs";
import { layout, placeCbm, placeCode, type Place } from "@/lib/warehouse-map";
import { addAisleAction, mapDirectionAction, placeAction, placeItemAction } from "@/app/actions/warehouse-map";

export const dynamic = "force-dynamic";

/** Warehouse map: aisles → bays → levels per store; tap a place to see / put its items. */
export default async function WarehouseMapPage({ searchParams }: { searchParams: Promise<{ loc?: string; place?: string; q?: string; ok?: string; err?: string; code?: string }> }) {
  const me = await requirePermission("stock.map");
  const { t, locale } = await getDict();
  const M = t.wmap;
  const sp = await searchParams;
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("active", true).order("code");
  const view = viewableLocations(locs ?? [], me);
  const loc = view.find((l) => l.id === sp.loc)?.id ?? view[0]?.id;
  const canEdit = me.perms.has("stock.map_edit"), canItems = me.perms.has("stock.map_items");
  const nm = (l: { name_en: string; name_ar: string }) => (locale === "ar" ? l.name_ar : l.name_en || l.name_ar);

  const [{ data: pData }, { data: set }] = loc
    ? await Promise.all([
        db().from("warehouse_places").select("id, aisle, bay, level, length_cm, width_cm, height_cm, max_kg").eq("location_id", loc).limit(5000),
        db().from("warehouse_map_settings").select("aisles_dir").eq("location_id", loc).maybeSingle(),
      ])
    : [{ data: [] }, { data: null }];
  const places = (pData ?? []).map((p) => ({ ...p, bay: Number(p.bay), level: Number(p.level) })) as Place[];
  const ids = places.map((p) => p.id);
  const links: { place_id: string; product_id: string }[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await db().from("warehouse_place_items").select("place_id, product_id").in("place_id", ids.slice(i, i + 300));
    links.push(...((data ?? []) as typeof links));
  }
  const count = new Map<string, number>();
  for (const l of links) count.set(l.place_id, (count.get(l.place_id) ?? 0) + 1);

  // find an item: which places hold it
  const q = (sp.q ?? "").trim().slice(0, 60);
  let found: Set<string> | null = null;
  if (q) {
    const clean = q.replace(/[%_\\]/g, (c) => `\\${c}`);
    const [{ data: v }, { data: c }] = await Promise.all([
      db().from("product_variants").select("product_id").ilike("sku", clean).limit(20),
      db().from("product_codes").select("variant_id").eq("code", q).limit(20),
    ]);
    const viaCode = c?.length ? (await db().from("product_variants").select("product_id").in("id", c.map((r) => r.variant_id))).data ?? [] : [];
    const pids = new Set([...(v ?? []), ...viaCode].map((r) => r.product_id as string));
    found = new Set(links.filter((l) => pids.has(l.product_id)).map((l) => l.place_id));
  }

  const sel = places.find((p) => p.id === sp.place) ?? null;
  const selItems = sel ? links.filter((l) => l.place_id === sel.id).map((l) => l.product_id) : [];
  const { data: prods } = selItems.length ? await db().from("products").select("id, name_en, name_ar").in("id", selItems) : { data: [] };
  const { data: skus } = selItems.length ? await db().from("product_variants").select("product_id, sku").in("product_id", selItems).not("sku", "is", null).limit(500) : { data: [] };

  const dir = set?.aisles_dir === "down" ? "down" : "across";
  const grid = layout(places);
  const totalCbm = Math.round(places.reduce((a, p) => a + placeCbm(p), 0) * 1000) / 1000;
  const used = places.filter((p) => count.get(p.id)).length;
  const href = (extra: Record<string, string>) => `/stock/map?${new URLSearchParams({ loc: loc ?? "", ...(q ? { q } : {}), ...extra })}#map`;
  const okText = sp.ok ? (M.ok as Record<string, string>)[sp.ok] : null;
  const errText = sp.err ? `${(M.errors as Record<string, string>)[sp.err] ?? sp.err}${sp.code ? ` (${sp.code})` : ""}` : null;
  const hidden = <input type="hidden" name="location_id" value={loc ?? ""} />;

  const cell = (p: Place) => {
    const n = count.get(p.id) ?? 0, hit = found?.has(p.id), on = sel?.id === p.id;
    return (
      <Link key={p.id} href={href({ place: p.id })} data-place={placeCode(p)} title={placeCode(p)}
        className={`block min-w-12 rounded border px-1.5 py-1 text-center text-[11px] leading-tight ${on ? "border-[var(--brand)] ring-2 ring-[var(--brand)]" : "border-[var(--line)]"} ${hit ? "bg-amber-200" : n ? "bg-emerald-100" : "bg-white"}`}>
        <span className="block font-medium" dir="ltr">{M.level} {p.level}</span>
        <span className="block text-[var(--muted)]">{n || "·"}</span>
      </Link>
    );
  };

  return (
    <>
      <PageHeader title={M.tab} t={t} filename="warehouse-map" />
      {okText && <p className="alert-ok">{okText}</p>}
      {errText && <p className="alert-err">{errText}</p>}
      {!view.length ? <p className="card">{M.noStores}</p> : (
        <>
          <form className="card no-print mb-4 flex flex-wrap items-end gap-3" action="/stock/map">
            <div><label className="label">{M.store}</label><select name="loc" defaultValue={loc} className="input w-auto">{view.map((l) => <option key={l.id} value={l.id}>{nm(l)}</option>)}</select></div>
            <div className="min-w-40 flex-1"><label className="label">{M.find}</label><input name="q" defaultValue={q} placeholder={M.findHint} className="input" dir="ltr" data-testid="map-find" /></div>
            <button className="btn-primary">{t.stock.flow.show}</button>
          </form>

          <section className="card mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="map-totals">
            <span>{M.places}: <b>{places.length}</b></span>
            <span>{M.used}: <b>{used}</b></span>
            <span>{M.space}: <b dir="ltr">{totalCbm} {M.cbm}</b></span>
            {q && <span data-testid="map-found">{found?.size ? `${M.where}: ${places.filter((p) => found!.has(p.id)).map(placeCode).join(", ")}` : M.nowhere}</span>}
          </section>

          {sel && (
            <section className="card mb-4 space-y-3" data-testid="map-place">
              <div className="flex items-center justify-between gap-2">
                <h2 className="card-title" dir="ltr">{M.place} {placeCode(sel)}</h2>
                <Link href={href({})} className="btn-ghost px-3 py-1 text-xs">{M.close}</Link>
              </div>
              <p className="text-sm text-[var(--muted)]">{M.size}: <span dir="ltr">{sel.length_cm ?? "—"} × {sel.width_cm ?? "—"} × {sel.height_cm ?? "—"} cm · {placeCbm(sel)} {M.cbm}{sel.max_kg ? ` · ${sel.max_kg} kg` : ""}</span></p>
              <h3 className="font-semibold">{M.items}</h3>
              {!prods?.length ? <p className="text-sm text-[var(--muted)]">{M.noItems}</p> : (
                <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] text-sm" data-testid="map-items">
                  {prods.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <Link href={`/products/${p.id}`} className="min-w-0 truncate hover:underline">{locale === "ar" ? p.name_ar || p.name_en : p.name_en || p.name_ar} <span className="text-xs text-[var(--muted)]" dir="ltr">{(skus ?? []).filter((s) => s.product_id === p.id).slice(0, 3).map((s) => s.sku).join(", ")}</span></Link>
                      {canItems && (
                        <form action={placeItemAction}>{hidden}<input type="hidden" name="place_id" value={sel.id} /><input type="hidden" name="product_id" value={p.id} /><input type="hidden" name="do" value="remove" />
                          <button className="btn-ghost px-2 py-1 text-xs text-red-700">{M.takeOff}</button></form>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canItems && (
                <form action={placeItemAction} className="flex flex-wrap items-end gap-2" data-testid="map-put">
                  {hidden}<input type="hidden" name="place_id" value={sel.id} />
                  <label className="min-w-0 flex-1"><span className="label">{M.putItem}</span><input name="code" required maxLength={60} className="input w-full" dir="ltr" /></label>
                  <button className="btn-primary">{M.put}</button>
                </form>
              )}
              {canEdit && (
                <div className="space-y-2 border-t border-[var(--line)] pt-3">
                  <form action={placeAction} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-5">
                    {hidden}<input type="hidden" name="place_id" value={sel.id} />
                    <label><span className="label">{M.length}</span><input name="length_cm" defaultValue={sel.length_cm ?? ""} className="input" dir="ltr" inputMode="decimal" /></label>
                    <label><span className="label">{M.width}</span><input name="width_cm" defaultValue={sel.width_cm ?? ""} className="input" dir="ltr" inputMode="decimal" /></label>
                    <label><span className="label">{M.height}</span><input name="height_cm" defaultValue={sel.height_cm ?? ""} className="input" dir="ltr" inputMode="decimal" /></label>
                    <label><span className="label">{M.maxKg}</span><input name="max_kg" defaultValue={sel.max_kg ?? ""} className="input" dir="ltr" inputMode="decimal" /></label>
                    <button className="btn-ghost">{M.saveSize}</button>
                  </form>
                  <form action={placeAction}>{hidden}<input type="hidden" name="place_id" value={sel.id} /><input type="hidden" name="do" value="remove" />
                    <button className="btn-ghost text-xs text-red-700">{M.removePlace}</button></form>
                </div>
              )}
            </section>
          )}

          <section id="map" className="card mb-4 space-y-3" data-testid="warehouse-map">
            {!grid.length ? <div><p>{M.empty}</p>{!canEdit && <p className="text-sm text-[var(--muted)]">{M.emptyHint}</p>}</div> : (
              <div className="overflow-x-auto">
                <div className={dir === "down" ? "flex items-start gap-4" : "space-y-3"}>
                  {grid.map((a) => (
                    <div key={a.aisle} data-aisle={a.aisle} className={dir === "down" ? "space-y-1" : "flex items-start gap-1"}>
                      <div className="shrink-0 px-1 py-1 text-sm font-bold" dir="ltr">{M.aisle} {a.aisle}</div>
                      <div className={dir === "down" ? "space-y-1" : "flex gap-1"}>
                        {a.bays.map((b) => (
                          <div key={b.bay} className="rounded-md border border-dashed border-[var(--line)] p-1">
                            <div className="mb-0.5 text-center text-[10px] text-[var(--muted)]" dir="ltr">{M.bay} {b.bay}</div>
                            <div className={dir === "down" ? "flex gap-1" : "space-y-1"}>{b.levels.map(cell)}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {canEdit && loc && (
            <section className="card no-print space-y-4">
              <form action={mapDirectionAction} className="flex flex-wrap items-end gap-2">
                {hidden}
                <label><span className="label">{M.direction}</span>
                  <select name="dir" defaultValue={dir} className="input w-auto"><option value="across">{M.across}</option><option value="down">{M.down}</option></select></label>
                <button className="btn-ghost">{M.saveDir}</button>
              </form>
              <form action={addAisleAction} className="space-y-2 border-t border-[var(--line)] pt-4" data-testid="map-add-aisle">
                <h2 className="card-title">{M.addAisle}</h2>
                {hidden}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  <label><span className="label">{M.aisle}</span><input name="aisle" required maxLength={6} className="input" dir="ltr" placeholder="A" /></label>
                  <label><span className="label">{M.bays}</span><input name="bays" required type="number" min={1} max={200} className="input" dir="ltr" /></label>
                  <label><span className="label">{M.levels}</span><input name="levels" required type="number" min={1} max={20} className="input" dir="ltr" /></label>
                  <label><span className="label">{M.length}</span><input name="length_cm" className="input" dir="ltr" inputMode="decimal" /></label>
                  <label><span className="label">{M.width}</span><input name="width_cm" className="input" dir="ltr" inputMode="decimal" /></label>
                  <label><span className="label">{M.height}</span><input name="height_cm" className="input" dir="ltr" inputMode="decimal" /></label>
                  <label><span className="label">{M.maxKg}</span><input name="max_kg" className="input" dir="ltr" inputMode="decimal" /></label>
                </div>
                <button className="btn-primary">{M.add}</button>
              </form>
            </section>
          )}
        </>
      )}
    </>
  );
}
