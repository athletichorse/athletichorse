import { ItemFinderButton } from "@/components/ItemFinderButton";
import { ScanIntoForm } from "@/components/ScanIntoForm";
import Link from "next/link";
import { LinkSelect } from "@/components/LinkSelect";
import { Fab } from "@/components/Fab";
import { PhoneDetails } from "@/components/Fold";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { viewableLocations } from "@/components/StockTabs";

const PER_PAGE = 50;
type Row = { location_id: string; variant_id: string; qty: string; updated_at: string; product_id: string; name_en: string; name_ar: string; sku: string | null; option1: string | null; option2: string | null; option3: string | null };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ loc?: string; q?: string; page?: string; stores?: string; s?: string | string[]; all?: string }> }) {
  const me = await requirePermission("stock.view");
  const { t, locale } = await getDict();
  const sp = await searchParams;
  const { data: allLocs } = await db().from("locations").select("id, code, name_en, name_ar, kind").eq("active", true).order("code");
  const own = (allLocs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const mine = viewableLocations(allLocs ?? [], me); // look at: own, or all with "stock of all branches"
  const seeAll = (me.locations === "all" || me.perms.has("stock.all_locations")) && me.perms.has("stock.grid");
  const loc = mine.find((l) => l.id === sp.loc) ? sp.loc! : seeAll ? "all" : mine[0]?.id ?? "none";
  const { count: incoming } = await db().from("stock_docs").select("id", { count: "exact", head: true }).eq("status", "in_transit")
    .in("to_location_id", own.map((l) => l.id).concat(["00000000-0000-0000-0000-000000000000"]));
  const page = Math.max(1, Number(sp.page) || 1);
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 60);
  const lname = (id: string) => {
    const l = allLocs?.find((x) => x.id === id);
    return l ? (locale === "ar" ? l.name_ar : l.name_en || l.name_ar) : "—";
  };

  const href = (o: { loc?: string; page?: number; q?: string }) => {
    const u = new URLSearchParams();
    const m = { loc, page, q: sp.q ?? "", ...o };
    if (m.loc) u.set("loc", m.loc);
    if (m.q) u.set("q", m.q);
    if (m.page && m.page > 1) u.set("page", String(m.page));
    return `/stock?${u}`;
  };
  const docLoc = own.find((l) => l.id === loc)?.id ?? own[0]?.id ?? "";
  const actions = ([
    ["receipt", "stock.receive"],
    ["transfer", "stock.transfer"],
    ["write_off", "stock.write_off"],
    ["count", "stock.count"],
  ] as const).filter(([, p]) => me.perms.has(p));
  const actHref = (k: string) => (k === "count" ? `/stock/count?loc=${docLoc}` : `/stock/new?kind=${k}&loc=${docLoc}`);
  const actLabel = (k: (typeof actions)[number][0]) => (k === "count" ? t.stock.flow.countSheet : k === "transfer" ? t.stock.flow.send : t.stock[k]);
  const fab = <Fab label={t.nav.new} actions={actions.map(([k]) => ({ href: actHref(k), label: actLabel(k) }))} />;
  const tab = (id: string, label: string) => (
    <Link key={id} href={href({ loc: id, page: 1 })} className={`rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap ${loc === id ? "bg-[var(--brand)] text-white" : "border border-[var(--line)] bg-white text-gray-700 hover:bg-gray-50"}`}>{label}</Link>
  );
  const storeOpts = [...(seeAll ? [{ id: "all", label: t.stock.allLocations }] : []), ...mine.map((l) => ({ id: l.id, label: locale === "ar" ? l.name_ar : l.name_en || l.name_ar }))];
  const storePicker = (
    <div className="no-print mb-3">
      <LinkSelect label={t.stock.location} value={href({ loc: loc ?? "", page: 1 })} testId="store-select" options={storeOpts.map((o) => ({ href: href({ loc: o.id, page: 1 }), label: o.label }))} />
      <div className="hidden flex-wrap gap-2 pb-1 sm:flex">{storeOpts.map((o) => tab(o.id, o.label))}</div>
    </div>
  );

  // all stores: one row per item, one column per store (tick which stores to show and total)
  if (loc === "all") {
    const ticked = Array.isArray(sp.s) ? sp.s : sp.s ? [sp.s] : (sp.stores ?? "").split(",");
    const picked = ticked.filter((id) => mine.some((l) => l.id === id));
    const cols = picked.length ? mine.filter((l) => picked.includes(l.id)) : mine;
    const showAll = sp.all === "1";
    type G = { variant_id: string; product_id: string; name_en: string; name_ar: string; sku: string | null; opts: string; by: Record<string, number>; total: number };
    const groups = new Map<string, G>();
    for (let from = 0; from < 100_000; from += 1000) {
      let gq = db().from("stock_list").select("location_id, variant_id, qty, product_id, name_en, name_ar, sku, option1, option2, option3").neq("qty", 0).in("location_id", cols.map((l) => l.id).concat(["00000000-0000-0000-0000-000000000000"]));
      if (q) gq = gq.ilike("search", `%${q.replace(/[%_\\]/g, "")}%`);
      const { data: part } = await gq.order("variant_id").order("location_id").range(from, from + 999);
      for (const r of part ?? []) {
        const g: G = groups.get(r.variant_id) ?? { variant_id: r.variant_id, product_id: r.product_id, name_en: r.name_en, name_ar: r.name_ar, sku: r.sku, opts: [r.option1, r.option2, r.option3].filter(Boolean).join(" / "), by: {}, total: 0 };
        g.by[r.location_id] = Number(r.qty); g.total += Number(r.qty);
        groups.set(r.variant_id, g);
      }
      if (!part || part.length < 1000) break;
    }
    const list = [...groups.values()].sort((a, b) => a.name_en.localeCompare(b.name_en) || String(a.sku).localeCompare(String(b.sku)));
    const gpages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const shown = showAll ? list : list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    const { data: gconds } = shown.length ? await db().from("stock_condition").select("location_id, variant_id, damaged, partial").in("variant_id", shown.map((g) => g.variant_id)) : { data: [] };
    const cond = (vid: string, lid: string) => { const c = gconds?.find((x) => x.variant_id === vid && x.location_id === lid); return { dmg: Number(c?.damaged ?? 0), par: Number(c?.partial ?? 0) }; };
    const sum = (id: string) => list.reduce((a, g) => a + (g.by[id] ?? 0), 0);
    const ghref = (o: { page?: number; all?: string }) => {
      const u = new URLSearchParams({ loc: "all" });
      if (sp.q) u.set("q", sp.q);
      if (picked.length) u.set("stores", picked.join(","));
      if (o.all) u.set("all", o.all); else if (o.page && o.page > 1) u.set("page", String(o.page));
      return `/stock?${u}`;
    };
    return (
      <>
        <PageHeader title={t.stock.title} subtitle={t.stock.subtitle} t={t} filename="stock-all-stores">
          {actions.map(([k], i) => (
            <Link key={k} href={actHref(k)} className={`${i === 0 ? "btn-primary" : "btn-ghost"} no-print hidden sm:inline-flex`}>{actLabel(k)}</Link>
          ))}
        </PageHeader>
        {fab}
        {storePicker}
        <form className="card no-print mb-4" action="/stock" data-testid="stock-grid-form">
          <input type="hidden" name="loc" value="all" />
          <div className="mb-3 flex flex-wrap gap-2">
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t.stock.search} className="input min-w-0 flex-1" aria-label={t.stock.search} />
            {me.perms.has("pos.camera_scan") && <ScanIntoForm label={t.pos.extra.camera} unsupported={t.pos.extra.cameraUnsupported} />}
            <ItemFinderButton t={t} locale={locale} locationId={null} browse />
          </div>
          <PhoneDetails summary={t.stock.grid.pick}>
          <div className="flex flex-wrap gap-x-4 gap-y-2" data-testid="stock-grid-stores">
            {mine.map((l) => (
              <label key={l.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="s" value={l.id} defaultChecked={cols.some((c) => c.id === l.id)} className="h-4 w-4" />{locale === "ar" ? l.name_ar : l.name_en || l.name_ar}</label>
            ))}
          </div>
          </PhoneDetails>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary">{t.stock.grid.apply}</button>
            <Link href={ghref({ all: "1" })} className="btn-ghost" data-testid="stock-grid-all">{t.stock.grid.showAll} ({list.length})</Link>
          </div>
        </form>
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="table table-compact" data-export data-testid="stock-grid">
              <thead><tr><th>{t.stock.item}</th><th>SKU</th>{cols.map((l) => <th key={l.id} className="whitespace-nowrap">{locale === "ar" ? l.name_ar : l.name_en || l.name_ar}</th>)}<th>{t.stock.grid.total}</th></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={cols.length + 3} className="py-10 text-center text-gray-500">{t.stock.noStock}</td></tr>}
                {shown.map((g) => (
                  <tr key={g.variant_id}>
                    <td className="cell-title">
                      <Link href={`/products/${g.product_id}`} className="font-medium text-gray-900 hover:text-[var(--brand)]">{locale === "ar" && g.name_ar ? g.name_ar : g.name_en}</Link>
                      {g.opts && <div className="text-xs text-gray-500">{g.opts}</div>}
                    </td>
                    <td data-label="SKU" className="font-mono text-xs" dir="ltr">{g.sku && me.perms.has("stock.item_activity") ? <Link href={`/stock/item?sku=${encodeURIComponent(g.sku)}`} className="hover:underline">{g.sku}</Link> : g.sku ?? "—"}</td>
                    {cols.map((l) => {
                      const v = g.by[l.id] ?? 0, { dmg, par } = cond(g.variant_id, l.id), b = dmg + par;
                      return (
                        <td key={l.id} data-label={locale === "ar" ? l.name_ar : l.name_en || l.name_ar} className={v < 0 || b > 0 ? "font-semibold text-red-600" : v ? "" : "text-gray-300"} data-bad={b > 0 ? "1" : undefined}>
                          <span dir="ltr">{v ? v.toLocaleString("en-US") : "0"}</span>
                          {b > 0 && <Link href={`/stock/condition?loc=${l.id}&v=${g.variant_id}`} className="block text-xs font-normal text-red-600 underline">{dmg > 0 && `${t.cond.damaged} ${dmg}`}{dmg > 0 && par > 0 && " · "}{par > 0 && `${t.cond.partial} ${par}`}</Link>}
                        </td>
                      );
                    })}
                    <td data-label={t.stock.grid.total} dir="ltr" className="cell-big font-semibold">{g.total.toLocaleString("en-US")}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && <tfoot><tr className="bg-gray-50 font-semibold"><td className="cell-title">{t.stock.grid.total}</td><td></td>{cols.map((l) => <td key={l.id} dir="ltr" data-label={locale === "ar" ? l.name_ar : l.name_en || l.name_ar}>{sum(l.id).toLocaleString("en-US")}</td>)}<td dir="ltr" data-label={t.stock.grid.total}>{list.reduce((a, g) => a + g.total, 0).toLocaleString("en-US")}</td></tr></tfoot>}
            </table>
          </div>
        </div>
        {!showAll && (
          <div className="no-print mt-4 flex items-center justify-end gap-2 text-sm text-gray-600">
            {page > 1 && <Link href={ghref({ page: page - 1 })} className="btn-ghost">{t.products.prev}</Link>}
            <span>{page} {t.products.of} {gpages}</span>
            {page < gpages && <Link href={ghref({ page: page + 1 })} className="btn-ghost">{t.products.next}</Link>}
          </div>
        )}
      </>
    );
  }

  let query = db().from("stock_list").select("location_id, variant_id, qty, updated_at, product_id, name_en, name_ar, sku, option1, option2, option3", { count: "exact" }).neq("qty", 0);
  if (loc === "all") {
    if (!seeAll) query = query.in("location_id", mine.map((l) => l.id));
  } else query = query.eq("location_id", loc);
  if (q) query = query.ilike("search", `%${q.replace(/[%_\\]/g, "")}%`);
  const { data, count } = await query.order("name_en").range((page - 1) * PER_PAGE, page * PER_PAGE - 1);
  const rows = (data ?? []) as Row[];
  // pieces not sound (damaged / partial defect) → the balance shows in red
  const { data: conds } = rows.length ? await db().from("stock_condition").select("location_id, variant_id, damaged, partial").in("variant_id", [...new Set(rows.map((r) => r.variant_id))]) : { data: [] };
  const condOf = (r: Row) => conds?.find((c) => c.variant_id === r.variant_id && c.location_id === r.location_id);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PER_PAGE));
  return (
    <>
      <PageHeader title={t.stock.title} subtitle={t.stock.subtitle} t={t} filename="stock">
        {actions.map(([k], i) => (
          <Link key={k} href={actHref(k)} className={`${i === 0 ? "btn-primary" : "btn-ghost"} no-print hidden sm:inline-flex`}>{actLabel(k)}</Link>
        ))}
      </PageHeader>
      {fab}
      {(incoming ?? 0) > 0 && (
        <Link href="/stock/docs?status=in_transit" className="alert-ok no-print block font-medium">🚚 {incoming} {t.stock.flow.incoming} →</Link>
      )}

      {storePicker}
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <form className="flex min-w-0 flex-1 gap-2" action="/stock">
          <input type="hidden" name="loc" value={loc} />
          <input name="q" defaultValue={sp.q ?? ""} placeholder={t.stock.search} className="input min-w-0 flex-1" />
          {me.perms.has("pos.camera_scan") && <ScanIntoForm label={t.pos.extra.camera} unsupported={t.pos.extra.cameraUnsupported} />}
        </form>
        {/* search every item by columns, with its stock at this store */}
        <ItemFinderButton t={t} locale={locale} locationId={loc ?? null} browse />
      </div>

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="table" data-export>
            <thead><tr><th>{t.stock.item}</th><th>SKU</th>{loc === "all" && <th>{t.stock.location}</th>}<th>{t.stock.onHand}</th><th>{t.stock.lastUpdated}</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-gray-500">{t.stock.noStock}</td></tr>}
              {rows.map((r) => (
                <tr key={`${r.location_id}-${r.variant_id}`}>
                  <td className="cell-title">
                    <Link href={`/products/${r.product_id}`} className="font-medium text-gray-900 hover:text-[var(--brand)]">{locale === "ar" && r.name_ar ? r.name_ar : r.name_en}</Link>
                    {[r.option1, r.option2, r.option3].filter(Boolean).length > 0 && <div className="text-xs text-gray-500">{[r.option1, r.option2, r.option3].filter(Boolean).join(" / ")}</div>}
                  </td>
                  <td data-label="SKU" className="font-mono text-xs" dir="ltr">{r.sku && me.perms.has("stock.item_activity") ? <Link href={`/stock/item?sku=${encodeURIComponent(r.sku)}`} className="hover:underline">{r.sku}</Link> : r.sku ?? "—"}</td>
                  {loc === "all" && <td data-label={t.stock.location}>{lname(r.location_id)}</td>}
                  {(() => {
                    const c = condOf(r), dmg = Number(c?.damaged ?? 0), par = Number(c?.partial ?? 0);
                    return (
                      <td data-label={t.stock.onHand} className={`cell-big font-semibold ${Number(r.qty) < 0 || dmg + par > 0 ? "text-red-600" : "text-gray-900"}`} data-bad={dmg + par > 0 ? "1" : undefined}>
                        {Number(r.qty).toLocaleString("en-US")}
                        {dmg + par > 0 && <Link href={`/stock/condition?loc=${r.location_id}&v=${r.variant_id}`} className="block text-xs font-normal text-red-600 underline">{dmg > 0 && `${t.cond.damaged} ${dmg}`}{dmg > 0 && par > 0 && " · "}{par > 0 && `${t.cond.partial} ${par}`}</Link>}
                      </td>
                    );
                  })()}
                  <td data-label={t.stock.lastUpdated} className="text-xs text-gray-500">{formatDateTime(new Date(r.updated_at), locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="no-print mt-4 flex items-center justify-end gap-2 text-sm text-gray-600">
        {page > 1 && <Link href={href({ page: page - 1 })} className="btn-ghost">{t.products.prev}</Link>}
        <span>{page} {t.products.of} {pages}</span>
        {page < pages && <Link href={href({ page: page + 1 })} className="btn-ghost">{t.products.next}</Link>}
      </div>
    </>
  );
}
