"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Dict, Locale } from "@/i18n";
import { finderAction, type ColumnHit, type FinderCol, type FinderFilter, type FinderOp, type VariantHit } from "@/app/actions/stock";
import type { OfflineTill } from "./useOfflineTill";
import { formatDecimal, rateToBp, splitInclusive, toHalalas } from "@/lib/money";

const TEXT_OPS: FinderOp[] = ["starts", "ends", "contains", "eq"];
const NUM_OPS: FinderOp[] = ["eq", "gt", "gte", "lt", "lte"];
const SYMBOL: Record<FinderOp, string> = { starts: "a*", ends: "*a", contains: "*a*", eq: "=", gt: ">", gte: "≥", lt: "<", lte: "≤" };
const NUMERIC: FinderCol[] = ["price", "cost", "stock"];
// device settings read the same way on the server and the first browser render (no hydration mismatch)
const WIDE_Q = "(min-width: 640px)";
const subWide = (f: () => void) => { const mq = window.matchMedia(WIDE_Q); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); };
const EX_KEY = "finder-ex-vat";
const subEx = (f: () => void) => { window.addEventListener("finder-ex-vat", f); window.addEventListener("storage", f); return () => { window.removeEventListener("finder-ex-vat", f); window.removeEventListener("storage", f); }; };
/** The match type each column starts with (like the old system: code starts with, name contains). */
const DEFAULT_OP: Record<FinderCol, FinderOp> = { code: "starts", name: "contains", options: "contains", group: "contains", supplier: "contains", factory: "contains", price: "eq", cost: "eq", stock: "gte" };

/** Same rules as the server, for the price list kept on the device (no internet). */
function matches(hay: string, op: FinderOp, v: string): boolean {
  const h = hay.toLowerCase(), x = v.toLowerCase();
  if (op === "starts") return h.startsWith(x);
  if (op === "ends") return h.endsWith(x);
  if (op === "eq") return h === x;
  return h.includes(x);
}
function compare(n: number, op: FinderOp, v: string): boolean {
  const x = Number(v);
  if (!Number.isFinite(x)) return true;
  return op === "gt" ? n > x : op === "gte" ? n >= x : op === "lt" ? n < x : op === "lte" ? n <= x : n === x;
}

/**
 * Item finder: one filter per column, each with its own match type (starts with / ends with /
 * contains / equals; numbers: = > ≥ < ≤). Shows the first 100 and how many match. Tap a row to add;
 * with "ask the quantity" on, a quantity box comes first.
 */
export function ColumnSearch({ t, locale, locationId, onPick, onClose, off, browse = false, linkBase, multi = true, only, vat, allStock = false, rowHref }: {
  t: Dict; locale: Locale; locationId: string | null; onPick?: (h: VariantHit, qty?: string) => void; onClose?: () => void; off?: OfflineTill; linkBase?: string; multi?: boolean;
  /** show only these columns (the cashier: code, name, price, stock); the colour/size then sits under the name */
  only?: FinderCol[];
  /** the items list: stock is the total over every location */
  allStock?: boolean;
  /** look-up: tapping a row opens this page (the item card) */
  rowHref?: (h: ColumnHit) => string | null;
  /** VAT rate, and whether this person may switch the price to "without VAT" (a permission) */
  vat?: { rate: string; canSwitch: boolean };
  /** look-up only (stock by store): no "add", no quantity box, items with no stock shown too */
  browse?: boolean;
}) {
  const C = t.pos.colSearch;
  const [vals, setVals] = useState<Partial<Record<FinderCol, string>>>({});
  const [ops, setOps] = useState<Record<FinderCol, FinderOp>>(DEFAULT_OP);
  const [showNoStock, setShowNoStock] = useState(browse);
  const [askQty, setAskQty] = useState(false);
  // prices are kept with VAT; "without VAT" shows (and searches) the price before VAT. Remembered on this device.
  const exVat = useSyncExternalStore(subEx, () => localStorage.getItem(EX_KEY) === "1", () => false);
  const setExVat = (on: boolean) => { localStorage.setItem(EX_KEY, on ? "1" : "0"); window.dispatchEvent(new Event("finder-ex-vat")); };
  const showEx = Boolean(vat?.canSwitch && exVat);
  const bp = rateToBp(vat?.rate ?? "0");
  const shown = (price: string) => { try { return showEx ? formatDecimal(splitInclusive(toHalalas(price), bp).net) : price; } catch { return price; } };
  const [res, setRes] = useState<{ total: number; rows: ColumnHit[]; canCost: boolean } | null>(null);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState<{ hit: ColumnHit; qty: string } | null>(null);
  const [ticked, setTicked] = useState<Map<string, ColumnHit>>(new Map());
  const tick = (h: ColumnHit, on: boolean) => setTicked((m) => { const n = new Map(m); if (on) n.set(h.variantId, h); else n.delete(h.variantId); return n; });
  const addTicked = () => { for (const h of ticked.values()) onPick?.(h); setTicked(new Map()); };
  const seq = useRef(0);
  // tablets and computers: the filters sit under the column names (one row), phones: a list
  const wide = useSyncExternalStore(subWide, () => window.matchMedia(WIDE_Q).matches, () => true);
  const first = useRef<HTMLInputElement>(null);

  // opened on purpose (till) → straight to typing; the products page shows it inline, so no jump down the page
  useEffect(() => { if (onClose) first.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const filters: FinderFilter[] = (Object.keys(vals) as FinderCol[]).filter((k) => vals[k]?.trim()).map((k) => ({ col: k, op: ops[k], v: vals[k]!.trim() }))
      // a price typed "without VAT" is searched as the price with VAT
      .map((f) => (showEx && f.col === "price" && Number.isFinite(Number(f.v)) ? { ...f, v: (Number(f.v) * (1 + Number(vat?.rate ?? 0) / 100)).toFixed(2) } : f));
    const my = ++seq.current;
    const local = () => {
      const all = off?.searchAll() ?? [];
      const ok = (h: VariantHit) => filters.every((f) =>
        f.col === "code" ? matches(h.sku ?? "", f.op, f.v) : f.col === "name" ? matches(h.name, f.op, f.v) : f.col === "options" ? matches(h.options, f.op, f.v)
          : f.col === "price" ? compare(Number(h.price), f.op, f.v) : true);
      const hits = all.filter(ok);
      return { total: hits.length, rows: hits.slice(0, 100).map((h) => ({ ...h, group: "", stock: null, cost: null })), canCost: false };
    };
    const id = window.setTimeout(async () => {
      let r: { total: number; rows: ColumnHit[]; canCost: boolean };
      if (off?.enabled && !off.online) { r = local(); setOffline(true); }
      else {
        try { r = await finderAction(filters, { locationId, showNoStock, locale, allLocations: allStock }); setOffline(false); }
        catch { r = off?.enabled ? local() : { total: 0, rows: [], canCost: false }; setOffline(Boolean(off?.enabled)); }
      }
      if (my === seq.current) setRes(r);
    }, 250);
    return () => window.clearTimeout(id);
  }, [vals, ops, showNoStock, locationId, locale, off, showEx, vat?.rate, allStock]);

  const choose = (h: ColumnHit) => { if (browse || !onPick) return; if (askQty) setPending({ hit: h, qty: "1" }); else onPick(h); };
  const cols: FinderCol[] = (["code", "name", "options", "group", "supplier", "factory", "price", ...(res?.canCost ? (["cost"] as const) : []), ...(locationId || allStock ? (["stock"] as const) : [])] as FinderCol[]).filter((k) => !only || only.includes(k));
  const has = (k: FinderCol) => cols.includes(k);
  const label = (k: FinderCol) => (k === "price" && vat?.canSwitch ? `${C[k]} (${showEx ? C.exVat : C.withVat})` : k === "stock" && allStock ? C.stockAll : C[k]);

  return (
    <section className="card space-y-3" data-testid="column-search">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <h3 className="font-semibold text-gray-900">{C.title}</h3>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={showNoStock} disabled={!locationId && !allStock} onChange={(e) => setShowNoStock(e.target.checked)} />{C.showNoStock}</label>
        {!browse && <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={askQty} onChange={(e) => setAskQty(e.target.checked)} />{C.askQty}</label>}
        {vat?.canSwitch && (
          <span className="flex items-center gap-1" role="group" aria-label={C.vatShow} data-testid="finder-vat">
            <span className="text-gray-600">{C.vatShow}:</span>
            {[false, true].map((ex) => (
              <button key={String(ex)} type="button" aria-pressed={showEx === ex} onClick={() => setExVat(ex)}
                className={`rounded-md border px-2 py-0.5 text-xs ${showEx === ex ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-[var(--line)] bg-white text-gray-700"}`}>{ex ? C.exVat : C.withVat}</button>
            ))}
          </span>
        )}
        <div className="flex-1" />
        {onClose && <button type="button" className="font-medium text-[var(--brand)] underline" onClick={onClose}>{C.close}</button>}
      </div>
      {offline && <p className="text-xs text-amber-800">{C.offline}</p>}

      {/* one filter per column: match type + value — on phones as a list; on bigger screens under each column name */}
      {!wide && <div className="grid gap-2">
        {cols.map((k, i) => (
          <div key={k}>
            <div className="mb-1 text-xs font-medium text-gray-600">{label(k)}</div>
            <div className="flex">
              <select aria-label={`${C[k]} · ${C.match}`} title={C.ops[ops[k]]} value={ops[k]} onChange={(e) => setOps({ ...ops, [k]: e.target.value as FinderOp })}
                className="rounded-s-lg border border-e-0 border-[var(--line)] bg-[var(--brand-soft)] px-1.5 text-sm font-semibold text-[var(--brand)]" dir="ltr">
                {(NUMERIC.includes(k) ? NUM_OPS : TEXT_OPS).map((o) => <option key={o} value={o} title={C.ops[o]}>{SYMBOL[o]}</option>)}
              </select>
              <input ref={i === 0 ? first : undefined} aria-label={C[k]} className="input min-w-0 rounded-s-none py-1.5" value={vals[k] ?? ""}
                dir={k === "code" || NUMERIC.includes(k) ? "ltr" : undefined} inputMode={NUMERIC.includes(k) ? "decimal" : undefined}
                onChange={(e) => setVals({ ...vals, [k]: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && res?.rows.length === 1) { e.preventDefault(); choose(res.rows[0]); } }} />
            </div>
          </div>
        ))}
      </div>}

      {res && (
        <p className="text-sm text-gray-600" data-testid="finder-count">
          {C.firstOf.replace("{n}", String(Math.min(res.rows.length, res.total))).replace("{total}", res.total.toLocaleString(locale === "ar" ? "ar-SA" : "en-US"))}
          {res.total > res.rows.length && <>: {C.narrow}</>}
        </p>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-3" data-testid="finder-qty">
          <span className="font-medium">{pending.hit.name}{pending.hit.options && ` · ${pending.hit.options}`}</span>
          <div className="flex-1" />
          <label className="text-sm">{C.qty}</label>
          <input autoFocus className="input w-24" dir="ltr" inputMode="decimal" value={pending.qty} onChange={(e) => setPending({ ...pending, qty: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter" && Number(pending.qty) > 0) { onPick?.(pending.hit, pending.qty); setPending(null); } if (e.key === "Escape") setPending(null); }} />
          <button type="button" className="btn-primary" disabled={!(Number(pending.qty) > 0)} onClick={() => { onPick?.(pending.hit, pending.qty); setPending(null); }}>{C.add}</button>
        </div>
      )}

      {!browse && multi && ticked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={addTicked} data-testid="finder-add-ticked">{C.addTicked.replace("{n}", String(ticked.size))}</button>
          <button type="button" className="btn-ghost" onClick={() => setTicked(new Map())}>{C.clearTicked}</button>
        </div>
      )}
      {res && res.rows.length === 0 && !wide && <p className="text-sm text-gray-500">{C.none}</p>}
      {((res && res.rows.length > 0) || wide) && (
        <div className="max-h-[28rem] overflow-auto">
          <table className="table table-compact" data-no-tools>
            <thead><tr>{!browse && multi && <th className="w-8"><input type="checkbox" aria-label={C.tickAll} className="h-4 w-4 accent-[var(--brand)]" data-testid="finder-tick-all"
              checked={!!res && res.rows.length > 0 && res.rows.every((h) => ticked.has(h.variantId))} onChange={(e) => { const on = e.target.checked; setTicked((m) => { const n = new Map(m); for (const h of res?.rows ?? []) { if (on) n.set(h.variantId, h); else n.delete(h.variantId); } return n; }); }} /></th>}{cols.map((k) => <th key={k}>{label(k)}</th>)}{!browse && <th></th>}</tr>
              {wide && <tr data-testid="finder-filters">{!browse && multi && <th />}{cols.map((k, i) => (
                <th key={k} className="!p-1 !normal-case">
                  <div className="flex">
                    <select aria-label={`${C[k]} · ${C.match}`} title={C.ops[ops[k]]} value={ops[k]} onChange={(e) => setOps({ ...ops, [k]: e.target.value as FinderOp })}
                      className="w-9 shrink-0 appearance-none rounded-s-md border border-e-0 border-[var(--line)] bg-[var(--brand-soft)] text-center text-xs font-semibold text-[var(--brand)]" dir="ltr">
                      {(NUMERIC.includes(k) ? NUM_OPS : TEXT_OPS).map((o) => <option key={o} value={o} title={C.ops[o]}>{SYMBOL[o]}</option>)}
                    </select>
                    <input ref={i === 0 ? first : undefined} aria-label={C[k]} className="input min-w-[4.5rem] rounded-s-none px-1.5 py-1 text-xs font-normal" value={vals[k] ?? ""}
                      dir={k === "code" || NUMERIC.includes(k) ? "ltr" : undefined} inputMode={NUMERIC.includes(k) ? "decimal" : undefined}
                      onChange={(e) => setVals({ ...vals, [k]: e.target.value })}
                      onKeyDown={(e) => { if (e.key === "Enter" && res?.rows.length === 1) { e.preventDefault(); choose(res.rows[0]); } }} />
                  </div>
                </th>
              ))}{!browse && <th />}</tr>}
            </thead>
            <tbody>
              {res && res.rows.length === 0 && <tr><td colSpan={cols.length + 2} className="text-gray-500">{C.none}</td></tr>}
              {(res?.rows ?? []).map((h) => (
                <tr key={h.variantId} data-hit className={browse && !rowHref?.(h) ? "" : "cursor-pointer hover:bg-gray-50"} onClick={(e) => { const href = rowHref?.(h); if (href) { if (!(e.target as HTMLElement).closest("a")) window.location.assign(href); return; } choose(h); }}>
                  {!browse && multi && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`${C.tick} ${h.sku ?? h.name}`} className="h-4 w-4 accent-[var(--brand)]" checked={ticked.has(h.variantId)} onChange={(e) => tick(h, e.target.checked)} data-testid="finder-tick" /></td>}
                  <td data-label={C.code} dir="ltr" className="font-mono text-xs">{rowHref?.(h) ? <a href={rowHref(h)!} className="font-semibold text-[var(--brand)]">{h.sku ?? "—"}</a> : linkBase && h.sku ? <a href={`${linkBase}${encodeURIComponent(h.sku)}`} className="text-[var(--brand)] underline">{h.sku}</a> : h.sku ?? "—"}</td>
                  <td data-label={C.name} className="cell-title font-medium">{h.name}{!has("options") && h.options && <span className="block text-xs font-normal text-gray-500">{h.options}</span>}</td>
                  {has("options") && <td data-label={C.options}>{h.options || "—"}</td>}
                  {has("group") && <td data-label={C.group}>{h.group || "—"}</td>}
                  {has("supplier") && <td data-label={C.supplier}>{h.supplier || "—"}</td>}
                  {has("factory") && <td data-label={C.factory}>{h.factory || "—"}</td>}
                  <td data-label={C.price} dir="ltr">{shown(h.price)}</td>
                  {has("cost") && <td data-label={C.cost} dir="ltr">{h.cost ?? "—"}</td>}
                  {has("stock") && <td data-label={C.stock} dir="ltr" className={h.stock !== null && Number(h.stock) <= 0 ? "text-red-600" : ""}>{h.stock ?? "—"}</td>}
                  {!browse && <td><button type="button" className="btn-ghost py-1 text-sm" onClick={(e) => { e.stopPropagation(); choose(h); }}>{C.add}</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
