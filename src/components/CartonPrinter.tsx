"use client";

import { useMemo, useState } from "react";
import { cartonsDocument, cartonsFor, type CartonHead, type CartonLine, type CartonText } from "@/lib/carton-labels";

type L = CartonText & {
  hint: string; item: string; qty: string; perCarton: string; cartons: string; cbm: string; total: string;
  print: string; preview: string; none: string; noSku: string;
};

/** A5 carton sheets: check pieces per carton and carton size, see the first sheet, print one page per carton. */
export function CartonPrinter({ L, dir, head, initial }: { L: L; dir: "rtl" | "ltr"; head: CartonHead; initial: CartonLine[] }) {
  const [rows, setRows] = useState<CartonLine[]>(initial);
  const doc = useMemo(() => cartonsDocument(rows, head, L, dir), [rows, head, L, dir]);
  const first = useMemo(() => cartonsDocument(rows.filter((r) => r.qty > 0).slice(0, 1).map((r) => ({ ...r, qty: Math.min(r.qty, r.perCarton) })), head, L, dir).html, [rows, head, L, dir]);
  const totalCbm = rows.reduce((s, r) => s + cartonsFor(r.qty, r.perCarton) * (r.cbm ?? 0), 0);
  const set = (i: number, k: "perCarton" | "cbm", v: string) =>
    setRows((rs) => rs.map((r, j) => (j !== i ? r : k === "perCarton" ? { ...r, perCarton: Math.max(1, Math.floor(Number(v) || 1)) } : { ...r, cbm: Number(v) > 0 ? Number(v) : null })));
  function print() {
    const w = window.open("", "_blank", "width=600,height=800");
    if (!w) return;
    w.document.open();
    w.document.write(doc.html.replace("</body>", "<script>window.onload=function(){window.print()}</script></body>"));
    w.document.close();
  }
  if (!rows.length) return <p className="card text-sm text-gray-500">{L.none}</p>;
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
      <section className="card overflow-hidden p-0">
        <div className="overflow-x-auto"><table className="table" data-testid="carton-table">
          <thead><tr><th>{L.item}</th><th>{L.qty}</th><th>{L.perCarton}</th><th>{L.cartons}</th><th>{L.cbm}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="cell-title">{r.name}{r.options && <div className="text-xs text-gray-500">{r.options}</div>}{!r.sku && <div className="text-xs text-amber-700">{L.noSku}</div>}</td>
                <td data-label={L.qty}>{r.qty}</td>
                <td data-label={L.perCarton}><input className="input w-24 text-center" dir="ltr" inputMode="numeric" aria-label={L.perCarton} data-testid={`carton-per-${i}`} value={r.perCarton} onChange={(e) => set(i, "perCarton", e.target.value)} /></td>
                <td data-label={L.cartons} className="font-semibold">{cartonsFor(r.qty, r.perCarton)}</td>
                <td data-label={L.cbm}><input className="input w-24 text-center" dir="ltr" inputMode="decimal" aria-label={L.cbm} defaultValue={r.cbm ?? ""} placeholder="0.000" onChange={(e) => set(i, "cbm", e.target.value)} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td className="font-semibold">{L.total}</td><td className="font-semibold">{rows.reduce((s, r) => s + r.qty, 0)}</td><td></td><td className="font-semibold" data-testid="carton-count">{doc.count}</td><td className="font-semibold" dir="ltr">{totalCbm > 0 ? `${Number(totalCbm.toFixed(3))} m³` : "—"}</td></tr></tfoot>
        </table></div>
        <div className="p-4"><button type="button" className="btn-primary" data-testid="carton-print" disabled={!doc.count} onClick={print}>{L.print.replace("{n}", String(doc.count))}</button></div>
      </section>
      <section className="card">
        <p className="label">{L.preview}</p>
        {/* the A5 page (560 × 794 px) shown smaller */}
        <div dir="ltr" className="mx-auto overflow-hidden rounded border border-gray-200 bg-white" style={{ width: 308, height: 437 }}>
          <iframe title={L.preview} srcDoc={first} data-testid="carton-preview" style={{ border: 0, width: 560, height: 794, transform: "scale(0.55)", transformOrigin: "0 0" }} />
        </div>
      </section>
    </div>
  );
}
