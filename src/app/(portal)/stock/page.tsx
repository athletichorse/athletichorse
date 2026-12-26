import { ItemFinderButton } from "@/components/ItemFinderButton";
import { ScanIntoForm } from "@/components/ScanIntoForm";
import Link from "next/link";
import { Fab } from "@/components/Fab";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { viewableLocations } from "@/components/StockTabs";

const one0 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function StockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requirePermission("stock.view");
  const { t, locale } = await getDict();
  const sp = await searchParams;
  const { data: allLocs } = await db().from("locations").select("id, code, name_en, name_ar, kind").eq("active", true).order("code");
  const own = (allLocs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const mine = viewableLocations(allLocs ?? [], me); // look at: own, or all with "stock of all branches"
  const seeAll = (me.locations === "all" || me.perms.has("stock.all_locations")) && me.perms.has("stock.grid");
  const loc = mine.find((l) => l.id === one0(sp.loc)) ? one0(sp.loc) : seeAll ? "all" : mine[0]?.id ?? "none";
  const { count: incoming } = await db().from("stock_docs").select("id", { count: "exact", head: true }).eq("status", "in_transit")
    .in("to_location_id", own.map((l) => l.id).concat(["00000000-0000-0000-0000-000000000000"]));
  const q = (one0(sp.q)).trim().toLowerCase().slice(0, 60);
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
  const storeOpts = [...(seeAll ? [{ id: "all", label: t.stock.allLocations }] : []), ...mine.map((l) => ({ id: l.id, label: locale === "ar" ? l.name_ar : l.name_en || l.name_ar }))];
  // one row per item, one column per store (all stores, or the one chosen), a search box under every column
  const cols = loc === "all" ? mine : mine.filter((l) => l.id === loc);
  const lbl = (l: { name_ar: string; name_en: string }) => (locale === "ar" ? l.name_ar : l.name_en || l.name_ar);
  const canCost = me.perms.has("products.view_cost");
  const showCost = canCost && one0(sp.cost) === "1";
  const countCol = one0(sp.count) === "1";
  const zero = one0(sp.zero) === "1";
  const showAll = one0(sp.all) === "1";
  const G = t.stock.grid;
  type Key = "code" | "name" | "price" | "cost" | "total" | string;
  const TEXT = ["starts", "ends", "contains", "eq"] as const, NUM = ["eq", "gt", "gte", "lt", "lte"] as const;
  const SYM: Record<string, string> = { starts: "a*", ends: "*a", contains: "*a*", eq: "=", gt: ">", gte: "≥", lt: "<", lte: "≤" };
  const one = (k: string) => one0(sp[k]);
  const keys: Key[] = ["code", "name", "price", ...(showCost ? ["cost"] : []), ...cols.map((l) => l.id), "total"];
  const filters = keys.map((k) => {
    const isText = k === "code" || k === "name";
    const op = one(`o_${k}`);
    return { k, v: one(`f_${k}`).trim().slice(0, 80), op: (isText ? (TEXT as readonly string[]) : (NUM as readonly string[])).includes(op) ? op : isText ? (k === "code" ? "starts" : "contains") : "eq", isText };
  });
  const { data: grid } = await db().rpc("stock_grid", {
    p: {
      locations: cols.map((l) => l.id), locale, show_no_stock: zero, limit: showAll ? 20000 : 100, q,
      filters: filters.filter((f) => f.v).map((f) => ({ col: f.k === "code" || f.k === "name" || f.k === "price" || f.k === "cost" || f.k === "total" ? f.k : `loc:${f.k}`, op: f.op, v: f.v })),
    },
  });
  type GRow = { variant_id: string; product_id: string; sku: string | null; name_en: string; name_ar: string; options: string; price: string; cost: string | null; by: Record<string, number>; bad: Record<string, [number, number]> };
  const res = (grid ?? { total: 0, rows: [], sums: {} }) as { total: number; rows: GRow[]; sums: Record<string, number> };
  const n = (x: number | string | null | undefined) => Number(x ?? 0).toLocaleString("en-US");
  const keep = (extra: Record<string, string>) => {
    const u = new URLSearchParams();
    u.set("loc", loc);
    if (q) u.set("q", q);
    if (zero) u.set("zero", "1");
    if (showCost) u.set("cost", "1");
    if (countCol) u.set("count", "1");
    for (const f of filters) if (f.v) { u.set(`f_${f.k}`, f.v); u.set(`o_${f.k}`, f.op); }
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    return `/stock?${u}`;
  };
  const anyFilter = filters.some((f) => f.v) || Boolean(q);
  const head = (k: Key) => (k === "code" ? G.code : k === "name" ? G.name : k === "price" ? G.price : k === "cost" ? G.cost : k === "total" ? G.total : lbl(cols.find((l) => l.id === k)!));
  return (
    <>
      <PageHeader title={t.stock.flow.tabs.stock} subtitle={t.stock.subtitle} t={t} filename="stock">
        {actions.map(([k], i) => (
          <Link key={k} href={actHref(k)} className={`${i === 0 ? "btn-primary" : "btn-ghost"} no-print hidden sm:inline-flex`}>{actLabel(k)}</Link>
        ))}
      </PageHeader>
      {fab}
      {(incoming ?? 0) > 0 && (
        <Link href="/stock/docs?status=in_transit" className="alert-ok no-print block font-medium">🚚 {incoming} {t.stock.flow.incoming} →</Link>
      )}
      <form id="sg" className="no-print mb-3 flex flex-wrap items-center gap-2" action="/stock" data-testid="stock-grid-form">
        <input name="q" defaultValue={q} placeholder={t.stock.search} aria-label={t.stock.search} className="input min-w-0 flex-1 sm:hidden" />
        <select name="loc" defaultValue={loc} className="input !w-56" aria-label={t.stock.location} data-testid="store-select">
          {storeOpts.map((o) => <option key={o.id} value={o.id}>{o.id === "all" ? G.allStores : o.label}</option>)}
        </select>
        {me.perms.has("pos.camera_scan") && <ScanIntoForm label={t.pos.extra.camera} unsupported={t.pos.extra.cameraUnsupported} />}
        <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" name="zero" value="1" defaultChecked={zero} className="h-4 w-4" data-testid="grid-zero" />{G.zero}</label>
        {canCost && <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" name="cost" value="1" defaultChecked={showCost} className="h-4 w-4" data-testid="grid-cost" />{G.showCost}</label>}
        <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" name="count" value="1" defaultChecked={countCol} className="h-4 w-4" data-testid="grid-count" />{G.countCol}</label>
        <button className="btn-primary">{G.apply}</button>
        <Link href={keep({ all: "1" })} className="btn-ghost" data-testid="stock-grid-all">{G.showAll}</Link>
        <ItemFinderButton t={t} locale={locale} locationId={loc === "all" ? null : loc} browse />
      </form>
      <div className="no-print mb-3 flex flex-wrap items-center gap-3 text-sm text-gray-600" data-testid="grid-hint">
        {!showAll && res.total > res.rows.length && <span>{G.first.replace("{n}", String(res.rows.length)).replace("{total}", res.total.toLocaleString("en-US"))}</span>}
        {(showAll || res.total <= res.rows.length) && <span>{res.total.toLocaleString("en-US")} {t.stock.item}</span>}
        {(anyFilter || showAll) && <Link href={`/stock?loc=${loc}`} className="font-semibold text-[var(--brand)]">{G.clear}</Link>}
      </div>
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="table table-compact" data-export data-testid="stock-grid">
            <thead>
              <tr>{keys.map((k) => <th key={k} className={k === "total" ? "bg-[var(--brand-soft,#fdf3ee)]" : k === "name" ? "min-w-48" : undefined}>{head(k)}</th>)}{countCol && <th>{G.count}</th>}</tr>
              <tr className="no-print" data-testid="grid-filters">
                {filters.map((f) => (
                  <th key={f.k} className="!p-1 font-normal">
                    <div className={`flex ${f.isText ? "min-w-[7rem]" : "min-w-[4.25rem]"}`}>
                      <select name={`o_${f.k}`} form="sg" defaultValue={f.op} aria-label={`${G.filter} ${head(f.k)}`} className="w-7 shrink-0 appearance-none rounded-s-md border border-e-0 border-[var(--line)] bg-gray-50 px-0 text-center text-xs text-gray-600">
                        {(f.isText ? TEXT : NUM).map((o) => <option key={o} value={o}>{SYM[o]}</option>)}
                      </select>
                      <input name={`f_${f.k}`} form="sg" defaultValue={f.v} aria-label={head(f.k)} dir={f.isText ? undefined : "ltr"} inputMode={f.isText ? undefined : "decimal"} className="input min-w-0 rounded-s-none px-1.5 py-1 text-xs" />
                    </div>
                  </th>
                ))}
                {countCol && <th></th>}
              </tr>
            </thead>
            <tbody>
              {res.rows.length === 0 && <tr><td colSpan={keys.length + (countCol ? 1 : 0)} className="py-10 text-center text-gray-500">{t.stock.noStock}</td></tr>}
              {res.rows.map((g) => {
                const total = cols.reduce((a, l) => a + Number(g.by[l.id] ?? 0), 0);
                return (
                  <tr key={g.variant_id}>
                    <td data-label={G.code} className="font-mono text-xs" dir="ltr">{g.sku && me.perms.has("stock.item_activity") ? <Link href={`/stock/item?sku=${encodeURIComponent(g.sku)}`} className="hover:underline">{g.sku}</Link> : g.sku ?? "—"}</td>
                    <td className="cell-title">
                      <Link href={`/products/${g.product_id}`} className="font-medium text-gray-900 hover:text-[var(--brand)]">{locale === "ar" && g.name_ar ? g.name_ar : g.name_en}</Link>
                      {g.options && <div className="text-xs text-gray-500">{g.options}</div>}
                    </td>
                    <td data-label={G.price} dir="ltr">{n(g.price)}</td>
                    {showCost && <td data-label={G.cost} dir="ltr">{g.cost == null ? "—" : n(g.cost)}</td>}
                    {cols.map((l) => {
                      const v = Number(g.by[l.id] ?? 0), [dmg, par] = g.bad[l.id] ?? [0, 0], b = Number(dmg) + Number(par);
                      return (
                        <td key={l.id} data-label={lbl(l)} className={v < 0 || b > 0 ? "font-semibold text-red-600" : v ? "" : "text-gray-300"} data-bad={b > 0 ? "1" : undefined}>
                          <span dir="ltr">{n(v)}</span>
                          {b > 0 && <Link href={`/stock/condition?loc=${l.id}&v=${g.variant_id}`} className="block text-xs font-normal text-red-600 underline">{Number(dmg) > 0 && `${t.cond.damaged} ${Number(dmg)}`}{Number(dmg) > 0 && Number(par) > 0 && " · "}{Number(par) > 0 && `${t.cond.partial} ${Number(par)}`}</Link>}
                        </td>
                      );
                    })}
                    <td data-label={G.total} dir="ltr" className="cell-big bg-[var(--brand-soft,#fdf3ee)] font-semibold">{n(total)}</td>
                    {countCol && <td data-label={G.count} className="min-w-20"></td>}
                  </tr>
                );
              })}
            </tbody>
            {res.rows.length > 0 && (
              <tfoot><tr className="bg-gray-50 font-semibold">
                <td></td><td className="cell-title">{G.total}</td><td></td>{showCost && <td></td>}
                {cols.map((l) => <td key={l.id} dir="ltr" data-label={lbl(l)}>{n(res.sums[l.id])}</td>)}
                <td dir="ltr" data-label={G.total}>{n(cols.reduce((a, l) => a + Number(res.sums[l.id] ?? 0), 0))}</td>{countCol && <td></td>}
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>
    </>
  );
}
