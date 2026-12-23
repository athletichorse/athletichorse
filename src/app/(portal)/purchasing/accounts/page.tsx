import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { moneyMoveAction, moneyTransferAction, saveMoneyAccountAction } from "@/app/actions/money";
import { MONEY_KINDS, canSeeAccount } from "@/lib/money-accounts";

export const dynamic = "force-dynamic";

const f = (n: number | string) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Branch accounts: every cash box, bank account and wallet with its balance, grouped by branch; money in / out and transfers. */
export default async function MoneyAccountsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const me = await requirePermission("money.view");
  const { t, locale } = await getDict();
  const M = t.moneyAcc;
  const sp = await searchParams;
  const [{ data: accs }, { data: locs }] = await Promise.all([
    db().from("money_account_list").select("id, name, kind, location_id, balance, opening_on, active").order("name"),
    db().from("locations").select("id, name_en, name_ar, code").eq("active", true).order("code"),
  ]);
  const mine = (accs ?? []).filter((a) => canSeeAccount(me, a.location_id));
  const myLocs = (locs ?? []).filter((l) => canSeeAccount(me, l.id));
  const lname = (id: string | null) => { if (!id) return M.company; const l = locs?.find((x) => x.id === id); return (locale === "ar" && l?.name_ar) || l?.name_en || "—"; };
  const groups = [...new Set(mine.map((a) => a.location_id ?? ""))].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : lname(a).localeCompare(lname(b))));
  const canEdit = me.perms.has("money.edit");
  const active = mine.filter((a) => a.active);
  const total = active.reduce((s, a) => s + Number(a.balance), 0);
  const err = sp.err ? (M.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  const accOptions = active.map((a) => <option key={a.id} value={a.id}>{lname(a.location_id)} · {a.name}</option>);
  return (
    <>
      <PageHeader title={M.title} subtitle={M.subtitle} t={t} filename="accounts" />
      {err && <p className="alert-err mb-4">{err}</p>}
      {sp.ok && <p className="alert-ok mb-4">{sp.ok === "transfer" ? M.transferDone : t.saved}</p>}

      {mine.length === 0 ? <p className="card mb-4 text-sm text-gray-500">{M.noAccounts}</p> : (
        <>
          <p className="mb-3 text-sm">{M.total}: <b dir="ltr" data-testid="money-total">{f(total)} SAR</b></p>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            {groups.map((g) => {
              const list = mine.filter((a) => (a.location_id ?? "") === g);
              const sum = list.filter((a) => a.active).reduce((s, a) => s + Number(a.balance), 0);
              return (
                <section key={g || "company"} className="card overflow-hidden p-0" data-testid="money-branch">
                  <h2 className="card-title flex items-center justify-between px-5 pt-5"><span>{lname(g || null)}</span><span dir="ltr" className="text-sm">{f(sum)} SAR</span></h2>
                  <div className="overflow-x-auto"><table className="table table-compact" data-export>
                    <thead><tr><th>{M.name}</th><th>{M.kind}</th><th>{M.balance}</th><th className="no-print"></th></tr></thead>
                    <tbody>
                      {list.map((a) => (
                        <tr key={a.id} data-account={a.name} className={a.active ? "" : "opacity-50"}>
                          <td className="cell-title">{a.name}</td>
                          <td data-label={M.kind}>{M.kinds[a.kind as keyof typeof M.kinds] ?? a.kind}</td>
                          <td data-label={M.balance} dir="ltr" className={`font-semibold ${Number(a.balance) < 0 ? "text-red-700" : ""}`} data-testid="money-balance">{f(a.balance)}</td>
                          <td className="no-print"><Link href={`/purchasing/accounts/${a.id}`} className="text-[var(--brand)] underline">{M.open}</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </section>
              );
            })}
          </div>
        </>
      )}
      <p className="mb-4 text-xs text-gray-500">{M.hint}</p>

      {canEdit && (
        <div className="no-print grid gap-4 lg:grid-cols-3">
          {active.length > 1 && (
            <details className="card" data-testid="money-transfer">
              <summary className="cursor-pointer font-semibold">⇄ {M.transfer}</summary>
              <form action={moneyTransferAction} className="mt-3 grid gap-3">
                <input type="hidden" name="client_id" value={crypto.randomUUID()} />
                <div><label className="label" htmlFor="mt-from">{M.from}</label><select id="mt-from" name="from_id" className="input" required>{accOptions}</select></div>
                <div><label className="label" htmlFor="mt-to">{M.to}</label><select id="mt-to" name="to_id" className="input" required defaultValue={active[1]?.id}>{accOptions}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="mt-amount">{M.amount}</label><input id="mt-amount" name="amount" className="input" dir="ltr" inputMode="decimal" required /></div>
                  <div><label className="label" htmlFor="mt-on">{M.date}</label><input id="mt-on" name="moved_on" type="date" className="input" defaultValue={today} /></div>
                </div>
                <div><label className="label" htmlFor="mt-note">{M.note}</label><input id="mt-note" name="note" className="input" maxLength={300} /></div>
                <PendingButton label={M.transfer} pendingLabel={M.saving} />
              </form>
            </details>
          )}
          {active.length > 0 && (
            <details className="card" data-testid="money-move">
              <summary className="cursor-pointer font-semibold">± {M.move}</summary>
              <form action={moneyMoveAction} className="mt-3 grid gap-3">
                <input type="hidden" name="client_id" value={crypto.randomUUID()} /><input type="hidden" name="back" value="list" />
                <div><label className="label" htmlFor="mm-acc">{M.name}</label><select id="mm-acc" name="account_id" className="input" required>{accOptions}</select></div>
                <div><label className="label" htmlFor="mm-dir">{M.kind}</label><select id="mm-dir" name="dir" className="input"><option value="in">{M.dirIn}</option><option value="out">{M.dirOut}</option></select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="mm-amount">{M.amount}</label><input id="mm-amount" name="amount" className="input" dir="ltr" inputMode="decimal" required /></div>
                  <div><label className="label" htmlFor="mm-on">{M.date}</label><input id="mm-on" name="moved_on" type="date" className="input" defaultValue={today} /></div>
                </div>
                <div><label className="label" htmlFor="mm-note">{M.note}</label><input id="mm-note" name="note" className="input" maxLength={300} required /></div>
                <PendingButton label={M.save} pendingLabel={M.saving} />
              </form>
            </details>
          )}
          <details className="card" data-testid="money-new" open={mine.length === 0}>
            <summary className="cursor-pointer font-semibold">+ {M.newAccount}</summary>
            <form action={saveMoneyAccountAction} className="mt-3 grid gap-3">
              <div><label className="label" htmlFor="ma-name">{M.name}</label><input id="ma-name" name="name" className="input" maxLength={80} required /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label" htmlFor="ma-kind">{M.kind}</label><select id="ma-kind" name="kind" className="input">{MONEY_KINDS.map((k) => <option key={k} value={k}>{M.kinds[k]}</option>)}</select></div>
                <div><label className="label" htmlFor="ma-loc">{M.branch}</label><select id="ma-loc" name="location_id" className="input">
                  {myLocs.map((l) => <option key={l.id} value={l.id}>{(locale === "ar" && l.name_ar) || l.name_en}</option>)}
                  {me.locations === "all" && <option value="">{M.company}</option>}
                </select></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label" htmlFor="ma-open">{M.opening}</label><input id="ma-open" name="opening_balance" className="input" dir="ltr" inputMode="decimal" defaultValue="0" /></div>
                <div><label className="label" htmlFor="ma-on">{M.openingOn}</label><input id="ma-on" name="opening_on" type="date" className="input" defaultValue={today} /></div>
              </div>
              <PendingButton label={M.save} pendingLabel={M.saving} />
            </form>
          </details>
        </div>
      )}
    </>
  );
}
