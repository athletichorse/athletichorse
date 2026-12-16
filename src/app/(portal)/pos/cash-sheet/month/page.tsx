import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate, showDate } from "@/lib/time";
import { drawerReport } from "@/lib/shift-report";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { setCashSheetPinAction } from "@/app/actions/cash-sheet";

export const dynamic = "force-dynamic";
const KINDS = ["cash", "card", "wallet", "transfer"] as const;
type K = (typeof KINDS)[number];

/** The month of one branch's cash sheet: what was typed each day next to what the till expected, and the difference. */
export default async function CashSheetMonthPage({ searchParams }: { searchParams: Promise<{ loc?: string; month?: string; ok?: string; err?: string }> }) {
  const me = await requirePermission("pos.cash_sheet_month");
  const { t, locale } = await getDict();
  const C = t.cashSheet;
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : riyadhDate(new Date()).slice(0, 7);
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("uses_pos", true).eq("active", true).order("code");
  const mine = (locs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const loc = mine.find((l) => l.id === sp.loc)?.id ?? mine[0]?.id;
  const [y, m] = month.split("-").map(Number);
  const days = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const from = new Date(`${days[0]}T00:00:00+03:00`).toISOString(), to = new Date(`${days[days.length - 1]}T23:59:59.999+03:00`).toISOString();
  const [{ data: typed }, { data: shifts }, { data: methods }, { data: pin }] = loc ? await Promise.all([
    db().from("cash_sheet_days").select("day, cash, card, wallet, transfer, note, changes").eq("location_id", loc).gte("day", days[0]).lte("day", days[days.length - 1]),
    db().from("pos_shifts").select("id, opened_at").eq("location_id", loc).gte("opened_at", from).lte("opened_at", to),
    db().from("payment_methods").select("code, kind"),
    db().from("cash_sheet_pins").select("set_at").eq("location_id", loc).maybeSingle(),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: null }];
  const kindOf = new Map((methods ?? []).map((x) => [x.code, x.kind as string]));
  const byDay = new Map<string, string[]>();
  for (const s of shifts ?? []) { const d = riyadhDate(new Date(s.opened_at)); byDay.set(d, [...(byDay.get(d) ?? []), s.id]); }
  const expected = new Map<string, Record<K, number>>();
  for (const [d, ids] of byDay) {
    const r = await drawerReport(ids, () => "");
    const e: Record<K, number> = { cash: r.expected, card: 0, wallet: 0, transfer: 0 };
    for (const x of r.byMethod) { const k = kindOf.get(x.method) as K | undefined; if (k && k !== "cash") e[k] += x.sales - x.returns; }
    expected.set(d, e);
  }
  const rows = days.map((d) => {
    const ty = (typed ?? []).find((x) => String(x.day).slice(0, 10) === d);
    const ex = expected.get(d);
    const tot = ty ? KINDS.reduce((a, k) => a + Number(ty[k]), 0) : null;
    const etot = ex ? KINDS.reduce((a, k) => a + ex[k], 0) : null;
    return { d, ty, ex, tot, etot, diff: tot !== null ? Math.round((tot - (etot ?? 0)) * 100) / 100 : null };
  }).filter((r) => r.ty || r.ex);
  const sum = (f: (r: (typeof rows)[number]) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const f2 = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x.toFixed(2));
  const err = sp.err ? (C.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const lname = (id: string) => { const l = mine.find((x) => x.id === id); return l ? (locale === "ar" ? l.name_ar : l.name_en) || l.name_ar : ""; };
  return (
    <>
      <PageHeader title={`${C.month} · ${loc ? lname(loc) : ""} · ${month}`} t={t} filename={`cash-sheet-${month}`}>
        <Link href={`/pos/cash-sheet${loc ? `?loc=${loc}` : ""}`} className="btn-ghost no-print">{C.title}</Link>
      </PageHeader>
      <form className="card no-print mb-4 flex flex-wrap items-end gap-3" action="/pos/cash-sheet/month">
        <div><label className="label" htmlFor="csm-loc">{C.branch}</label><select id="csm-loc" name="loc" defaultValue={loc} className="input">{mine.map((l) => <option key={l.id} value={l.id}>{lname(l.id)}</option>)}</select></div>
        <div><label className="label" htmlFor="csm-month">{C.monthLabel}</label><input id="csm-month" type="month" name="month" defaultValue={month} className="input" dir="ltr" /></div>
        <button className="btn-ghost">{C.open}</button>
      </form>
      {err && <p className="alert-err mb-4" role="alert">{err}</p>}
      {sp.ok === "pin" && <p className="alert-ok mb-4" role="status">{C.pinSaved}</p>}
      <section className="card mb-4 overflow-hidden p-0"><div className="overflow-x-auto">
        <table className="table table-compact" data-export data-testid="cash-sheet-month">
          <thead><tr><th>{C.day}</th>{KINDS.map((k) => <th key={k}>{C.fields[k]}</th>)}<th>{C.typedTotal}</th><th>{C.expectedCash}</th><th>{C.expectedOther}</th><th>{C.expectedTotal}</th><th>{C.diff}</th><th>{C.note}</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={11} className="py-8 text-center text-gray-500">{C.none}</td></tr>}
            {rows.map((r) => (
              <tr key={r.d}>
                <td className="cell-title" dir="ltr">{showDate(r.d)}{r.ty && Number(r.ty.changes) > 0 && <span className="badge-gray ms-1">{C.changed} ×{r.ty.changes}</span>}</td>
                {KINDS.map((k) => <td key={k} data-label={C.fields[k]} dir="ltr">{r.ty ? Number(r.ty[k]).toFixed(2) : "—"}</td>)}
                <td data-label={C.typedTotal} dir="ltr" className="font-semibold">{f2(r.tot)}</td>
                <td data-label={C.expectedCash} dir="ltr">{f2(r.ex?.cash)}</td>
                <td data-label={C.expectedOther} dir="ltr">{r.ex ? (r.ex.card + r.ex.wallet + r.ex.transfer).toFixed(2) : "—"}</td>
                <td data-label={C.expectedTotal} dir="ltr">{f2(r.etot)}</td>
                <td data-label={C.diff} dir="ltr" className={`font-semibold ${r.diff !== null && r.diff < 0 ? "text-red-600" : r.diff ? "text-green-700" : ""}`}>{r.ty ? f2(r.diff) : C.notTyped}</td>
                <td data-label={C.note}>{r.ty?.note || ""}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && <tfoot><tr className="font-semibold"><td>{C.total}</td>{KINDS.map((k) => <td key={k} dir="ltr">{sum((r) => (r.ty ? Number(r.ty[k]) : null)).toFixed(2)}</td>)}<td dir="ltr">{sum((r) => r.tot).toFixed(2)}</td><td dir="ltr">{sum((r) => r.ex?.cash ?? null).toFixed(2)}</td><td dir="ltr">{sum((r) => (r.ex ? r.ex.card + r.ex.wallet + r.ex.transfer : null)).toFixed(2)}</td><td dir="ltr">{sum((r) => r.etot).toFixed(2)}</td><td dir="ltr">{sum((r) => r.diff).toFixed(2)}</td><td></td></tr></tfoot>}
        </table>
      </div></section>
      {loc && (
        <form action={setCashSheetPinAction} className="card no-print max-w-md space-y-2" data-testid="cash-sheet-pin">
          <h2 className="card-title">{C.pinTitle}</h2>
          <p className="text-sm text-gray-500">{pin ? C.pinIsSet : C.pinNotSet}</p>
          <input type="hidden" name="loc" value={loc} /><input type="hidden" name="month" value={month} />
          <input name="pin" type="password" inputMode="numeric" autoComplete="new-password" className="input w-40" dir="ltr" maxLength={8} aria-label={C.pinNew} placeholder={C.pinNew} />
          <PendingButton label={C.pinSave} pendingLabel={C.saving} />
        </form>
      )}
    </>
  );
}
