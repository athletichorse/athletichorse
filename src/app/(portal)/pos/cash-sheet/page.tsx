import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { saveCashSheetAction } from "@/app/actions/cash-sheet";

export const dynamic = "force-dynamic";

/** Daily cash sheet: the cashier types what is really there (blind: the till's numbers are not shown here). */
export default async function CashSheetPage({ searchParams }: { searchParams: Promise<{ loc?: string; day?: string; ok?: string; err?: string }> }) {
  const me = await requireStaff();
  if (!me.perms.has("pos.cash_sheet_entry") && !me.perms.has("pos.cash_sheet_month")) redirect("/forbidden");
  const { t, locale } = await getDict();
  const C = t.cashSheet;
  const sp = await searchParams;
  const today = riyadhDate(new Date());
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") && sp.day! <= today ? sp.day! : today;
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("uses_pos", true).eq("active", true).order("code");
  const mine = (locs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const loc = mine.find((l) => l.id === sp.loc)?.id ?? mine[0]?.id;
  const { data: saved } = loc ? await db().from("cash_sheet_days").select("cash, card, wallet, transfer, note, entered_at, changes").eq("location_id", loc).eq("day", day).maybeSingle() : { data: null };
  const err = sp.err ? (C.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const box = (k: "cash" | "card" | "wallet" | "transfer") => (
    <div><label className="label" htmlFor={`cs-${k}`}>{C.fields[k]}</label>
      <input id={`cs-${k}`} name={k} className="input" dir="ltr" inputMode="decimal" autoComplete="off" defaultValue={saved ? Number(saved[k]).toFixed(2) : ""} placeholder="0.00" /></div>
  );
  return (
    <>
      <PageHeader title={C.title} subtitle={C.blindHint} t={t}>
        {me.perms.has("pos.cash_sheet_month") && <Link href={`/pos/cash-sheet/month${loc ? `?loc=${loc}` : ""}`} className="btn-ghost no-print" data-testid="cash-sheet-month-link">{C.month}</Link>}
      </PageHeader>
      <form className="card no-print mb-4 flex flex-wrap items-end gap-3" action="/pos/cash-sheet">
        <div><label className="label" htmlFor="cs-loc">{C.branch}</label><select id="cs-loc" name="loc" defaultValue={loc} className="input">{mine.map((l) => <option key={l.id} value={l.id}>{(locale === "ar" ? l.name_ar : l.name_en) || l.name_ar}</option>)}</select></div>
        <div><label className="label" htmlFor="cs-day">{C.day}</label><input id="cs-day" type="date" name="day" defaultValue={day} max={today} className="input" dir="ltr" /></div>
        <button className="btn-ghost">{C.open}</button>
      </form>
      {err && <p className="alert-err mb-4" role="alert">{err}</p>}
      {sp.ok && <p className="alert-ok mb-4" role="status">{C.saved}</p>}
      {!loc ? <p className="text-gray-500">{C.noBranch}</p> : (
        <form action={saveCashSheetAction} className="card grid max-w-2xl gap-3 sm:grid-cols-2" data-testid="cash-sheet-form">
          <input type="hidden" name="loc" value={loc} /><input type="hidden" name="day" value={day} />
          {box("cash")}{box("card")}{box("wallet")}{box("transfer")}
          <div className="sm:col-span-2"><label className="label" htmlFor="cs-note">{C.note}</label><input id="cs-note" name="note" className="input" defaultValue={saved?.note ?? ""} maxLength={500} /></div>
          {saved && (
            <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm" data-testid="cash-sheet-saved">
              <p className="mb-2">{C.alreadySaved}</p>
              <label className="label" htmlFor="cs-pin">{C.pin}</label>
              <input id="cs-pin" name="pin" type="password" inputMode="numeric" autoComplete="one-time-code" className="input w-40" dir="ltr" maxLength={8} />
            </div>
          )}
          <div className="sm:col-span-2"><PendingButton label={saved ? C.change : C.save} pendingLabel={C.saving} /></div>
        </form>
      )}
    </>
  );
}
