"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Dict } from "@/i18n";
import { returnPurchaseAction } from "@/app/actions/purchasing";

export type ReturnLine = { lineNo: number; name: string; sku: string | null; can: number };

/** Send goods back to the supplier: how many of each received line, and why. */
export function ReturnPurchase({ t, orderId, lines }: { t: Dict; orderId: string; lines: ReturnLine[] }) {
  const P = t.purchasing;
  const R = P.ret;
  const router = useRouter();
  const [qty, setQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [on, setOn] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const clientId = useRef(crypto.randomUUID());

  async function go() {
    setBusy(true); setMsg(null);
    const r = await returnPurchaseAction({ clientId: clientId.current, orderId, reason, returnedOn: on, lines: lines.map((l) => ({ lineNo: l.lineNo, qty: qty[l.lineNo] ?? "" })) })
      .catch(() => ({ ok: false as const, error: "network" }));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error === "too_many" ? R.tooMany : (P.errors as Record<string, string>)[r.error] ?? r.error });
    clientId.current = crypto.randomUUID();
    setQty({}); setReason("");
    setMsg({ ok: true, text: `${R.done} R-${r.returnNo} · ${P.stockDoc} ${r.docNo}` });
    router.refresh();
  }

  return (
    <details className="card" data-testid="po-return">
      <summary className="card-title cursor-pointer">{R.title}</summary>
      <p className="mb-3 text-sm text-gray-500">{R.hint}</p>
      {msg && <p className={msg.ok ? "alert-ok mb-3" : "alert-err mb-3"} role="status">{msg.text}</p>}
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="pr-reason">{R.reason}</label><input id="pr-reason" className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>
        <div><label className="label" htmlFor="pr-on">{R.on}</label><input id="pr-on" type="date" className="input" value={on} onChange={(e) => setOn(e.target.value)} /></div>
      </div>
      <div className="overflow-x-auto"><table className="table table-compact">
        <thead><tr><th>{P.item}</th><th>{R.can}</th><th>{P.qty}</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.lineNo}>
              <td className="cell-title">{l.name}<div className="font-mono text-xs text-gray-400" dir="ltr">{l.sku ?? ""}</div></td>
              <td data-label={R.can} dir="ltr">{l.can}</td>
              <td data-label={P.qty}><input className="input w-24" dir="ltr" inputMode="decimal" aria-label={`${R.qty} ${l.sku ?? l.name}`} value={qty[l.lineNo] ?? ""} onChange={(e) => setQty({ ...qty, [l.lineNo]: e.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="mt-3 flex justify-end"><button type="button" className="btn-primary" disabled={busy} onClick={go} data-testid="return-now">{busy ? P.saving : R.now}</button></div>
    </details>
  );
}
