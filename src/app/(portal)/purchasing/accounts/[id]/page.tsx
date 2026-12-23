import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { moneyMoveAction, saveMoneyAccountAction } from "@/app/actions/money";
import { MONEY_KINDS, canSeeAccount, statement, type MoneyEntry } from "@/lib/money-accounts";
import { showDate } from "@/lib/time";

export const dynamic = "force-dynamic";

const f = (n: number | string) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isDay = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");

/** One account: its statement (opening balance, every movement with a running balance) for a period; money in / out. */
export default async function MoneyAccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; from?: string; to?: string }> }) {
  const me = await requirePermission("money.view");
  const { t, locale } = await getDict();
  const M = t.moneyAcc;
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: a } = await db().from("money_account_list").select("*").eq("id", id).maybeSingle();
  if (!a || !canSeeAccount(me, a.location_id)) notFound();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  const monthStart = `${today.slice(0, 7)}-01`;
  const from = isDay(sp.from) ? sp.from! : monthStart < a.opening_on ? a.opening_on : monthStart;
  const to = isDay(sp.to) ? sp.to! : today;
  const start = from < a.opening_on ? a.opening_on : from;
  const [{ data: before }, { data: rows }, { data: locs }, { data: sups }] = await Promise.all([
    db().from("money_entries").select("amount").eq("account_id", id).gte("on_date", a.opening_on).lt("on_date", start),
    db().from("money_entries").select("on_date, created_at, entry, amount, note, ref_id, transfer_id, supplier_id").eq("account_id", id).gte("on_date", start).lte("on_date", to).order("on_date").order("created_at").limit(5000),
    db().from("locations").select("id, name_en, name_ar").eq("active", true).order("code"),
    db().from("suppliers").select("id, name"),
  ]);
  const opening = Number(a.opening_balance) + (before ?? []).reduce((s, r) => s + Number(r.amount), 0);
  const st = statement(opening, (rows ?? []) as MoneyEntry[]);
  // the other side of each transfer
  const tids = [...new Set(st.rows.map((r) => r.transfer_id).filter(Boolean))] as string[];
  const { data: pairs } = tids.length ? await db().from("money_moves").select("transfer_id, account_id").in("transfer_id", tids).neq("account_id", id) : { data: [] };
  const otherIds = [...new Set((pairs ?? []).map((p) => p.account_id))];
  const { data: others } = otherIds.length ? await db().from("money_accounts").select("id, name").in("id", otherIds) : { data: [] };
  const other = new Map((pairs ?? []).map((p) => [p.transfer_id, others?.find((o) => o.id === p.account_id)?.name ?? ""]));
  const sup = new Map((sups ?? []).map((s) => [s.id, s.name]));
  const lname = (lid: string | null) => { if (!lid) return M.company; const l = locs?.find((x) => x.id === lid); return (locale === "ar" && l?.name_ar) || l?.name_en || "—"; };
  const err = sp.err ? (M.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const canEdit = me.perms.has("money.edit");
  const E = M.entries as Record<string, string>;
  return (
    <>
      <PageHeader title={`${a.name} · ${lname(a.location_id)}`} subtitle={`${M.kinds[a.kind as keyof typeof M.kinds] ?? a.kind} · ${M.balance}: ${f(a.balance)} SAR`} t={t} filename={`account-${a.name}`}>
        <div className="no-print flex gap-2"><Link href="/purchasing/accounts" className="btn-ghost">← {M.title}</Link></div>
      </PageHeader>
      {err && <p className="alert-err mb-4">{err}</p>}
      {sp.ok && <p className="alert-ok mb-4">{t.saved}</p>}

      <form className="no-print card mb-4 flex flex-wrap items-end gap-3" method="get">
        <div><label className="label" htmlFor="ac-from">{M.period}</label><input id="ac-from" name="from" type="date" className="input" defaultValue={from} /></div>
        <div><label className="label" htmlFor="ac-to">&nbsp;</label><input id="ac-to" name="to" type="date" className="input" defaultValue={to} aria-label={M.period} /></div>
        <button className="btn-ghost">{M.show}</button>
      </form>

      <section className="card mb-4 overflow-hidden p-0">
        <h2 className="card-title px-5 pt-5">{M.statement} <span className="text-sm font-normal text-gray-500" dir="ltr">{showDate(start)} → {showDate(to)}</span></h2>
        <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="money-statement">
          <thead><tr><th>{M.date}</th><th>{M.entry}</th><th>{M.note}</th><th>{M.moneyIn}</th><th>{M.moneyOut}</th><th>{M.runBal}</th></tr></thead>
          <tbody>
            <tr className="bg-gray-50"><td colSpan={5} className="font-semibold">{E.opening}</td><td dir="ltr" className="font-semibold" data-testid="money-opening">{f(opening)}</td></tr>
            {st.rows.length === 0 && <tr><td colSpan={6} className="text-gray-500">{M.none}</td></tr>}
            {st.rows.map((r, i) => {
              const amt = Number(r.amount);
              const detail = r.entry === "transfer" ? `${amt < 0 ? "→" : "←"} ${other.get(r.transfer_id ?? "") ?? ""}${r.note ? ` · ${r.note}` : ""}` : r.entry === "supplier" ? `${sup.get(r.supplier_id ?? "") ?? ""}${r.note ? ` · ${r.note}` : ""}` : r.note;
              return (
                <tr key={`${r.ref_id}-${i}`}>
                  <td data-label={M.date} dir="ltr">{showDate(r.on_date)}</td>
                  <td data-label={M.entry}>{E[r.entry] ?? r.entry}</td>
                  <td data-label={M.note} className="cell-title">{detail || "—"}</td>
                  <td data-label={M.moneyIn} dir="ltr" className="text-green-700">{amt > 0 ? f(amt) : ""}</td>
                  <td data-label={M.moneyOut} dir="ltr" className="text-red-700">{amt < 0 ? f(-amt) : ""}</td>
                  <td data-label={M.runBal} dir="ltr" className="font-semibold">{f(r.balance)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="bg-gray-50 font-semibold"><td colSpan={3}>{M.closing}</td><td dir="ltr">{f(st.moneyIn)}</td><td dir="ltr">{f(st.moneyOut)}</td><td dir="ltr" data-testid="money-closing">{f(st.closing)}</td></tr></tfoot>
        </table></div>
      </section>

      {canEdit && (
        <div className="no-print grid gap-4 lg:grid-cols-2">
          {a.active && (
            <details className="card" data-testid="money-move">
              <summary className="cursor-pointer font-semibold">± {M.move}</summary>
              <form action={moneyMoveAction} className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="client_id" value={crypto.randomUUID()} /><input type="hidden" name="account_id" value={a.id} />
                <div><label className="label" htmlFor="mm-dir">{M.kind}</label><select id="mm-dir" name="dir" className="input"><option value="in">{M.dirIn}</option><option value="out">{M.dirOut}</option></select></div>
                <div><label className="label" htmlFor="mm-amount">{M.amount}</label><input id="mm-amount" name="amount" className="input" dir="ltr" inputMode="decimal" required /></div>
                <div><label className="label" htmlFor="mm-on">{M.date}</label><input id="mm-on" name="moved_on" type="date" className="input" defaultValue={today} /></div>
                <div><label className="label" htmlFor="mm-note">{M.note}</label><input id="mm-note" name="note" className="input" maxLength={300} required /></div>
                <div className="sm:col-span-2"><PendingButton label={M.save} pendingLabel={M.saving} /></div>
              </form>
            </details>
          )}
          <details className="card" data-testid="money-edit">
            <summary className="cursor-pointer font-semibold">{M.edit}</summary>
            <form action={saveMoneyAccountAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={a.id} /><input type="hidden" name="has_active" value="1" />
              <div><label className="label" htmlFor="me-name">{M.name}</label><input id="me-name" name="name" className="input" maxLength={80} defaultValue={a.name} required /></div>
              <div><label className="label" htmlFor="me-kind">{M.kind}</label><select id="me-kind" name="kind" className="input" defaultValue={a.kind}>{MONEY_KINDS.map((k) => <option key={k} value={k}>{M.kinds[k]}</option>)}</select></div>
              <div><label className="label" htmlFor="me-loc">{M.branch}</label><select id="me-loc" name="location_id" className="input" defaultValue={a.location_id ?? ""}>
                {(locs ?? []).filter((l) => canSeeAccount(me, l.id)).map((l) => <option key={l.id} value={l.id}>{(locale === "ar" && l.name_ar) || l.name_en}</option>)}
                {me.locations === "all" && <option value="">{M.company}</option>}
              </select></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label" htmlFor="me-open">{M.opening}</label><input id="me-open" name="opening_balance" className="input" dir="ltr" inputMode="decimal" defaultValue={Number(a.opening_balance)} /></div>
                <div><label className="label" htmlFor="me-on">{M.openingOn}</label><input id="me-on" name="opening_on" type="date" className="input" defaultValue={a.opening_on} /></div>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={a.active} /> {M.active}</label>
              <div className="sm:col-span-2"><PendingButton label={M.save} pendingLabel={M.saving} /></div>
            </form>
          </details>
        </div>
      )}
    </>
  );
}
