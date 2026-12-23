import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate, showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { PayFromAccount, loadPayAccounts } from "@/components/PayFromAccount";
import { addOneOffExpenseAction, addStaffSalariesAction, payRecurringAction, saveRecurringAction, setExpenseBudgetAction } from "@/app/actions/recurring-expenses";
import { EXPENSE_METHODS, FREQUENCIES, dueDate, dueList, nextMonths, perMonth, periods, type Frequency, type Recurring } from "@/lib/recurring";

export const dynamic = "force-dynamic";

type Row = Recurring & { amount_kind: "fixed" | "variable"; name: string; expense_type_id: string | null; location_id: string | null; payee: string | null; method: string; notes: string };

/**
 * Recurring expenses, built for budgeting: what you are committed to per month and per year, where the money goes
 * (by type, against a yearly budget), what is coming up (pay it here), the next 12 months, a short add form,
 * every expense grouped by type, and the payments.
 */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; n?: string }> }) {
  const me = await requirePermission("purchasing.expenses");
  const { t, locale } = await getDict();
  const E = t.expenses;
  const sp = await searchParams;
  const today = riyadhDate(new Date());
  const payAccounts = await loadPayAccounts(me, locale);
  const year = today.slice(0, 4), month = today.slice(0, 7);
  const [{ data: items }, { data: pays }, { data: types }, { data: locs }] = await Promise.all([
    db().from("recurring_expenses").select("*").order("active", { ascending: false }).order("name"),
    db().from("expense_payments").select("id, recurring_id, name, period, paid_on, amount, method, ref, created_at").gte("period", `${Number(year) - 2}-01-01`).order("paid_on", { ascending: false }).limit(2000),
    db().from("expense_types").select("id, name_en, name_ar, active").order("sort"),
    db().from("locations").select("id, name_en, name_ar").eq("active", true).order("code"),
  ]);
  // staff names to pick from (name / paid to)
  const [{ data: staffRows }, { data: budgets }] = await Promise.all([
    db().from("profiles").select("full_name").eq("active", true).order("full_name"),
    db().from("expense_budgets").select("type_key, amount").eq("year", Number(year)),
  ]);
  const staffNames = [...new Set((staffRows ?? []).map((x) => x.full_name).filter(Boolean))];
  // dates as YYYY-MM-DD whatever form the database sends them in
  const d10 = (v: string | null) => (v ? String(v).slice(0, 10) : null);
  const rows = ((items ?? []) as Row[]).map((r) => ({ ...r, start_on: d10(r.start_on)!, end_on: d10(r.end_on) }));
  const payList = (pays ?? []).map((p) => ({ ...p, period: d10(p.period)!, paid_on: d10(p.paid_on)! }));
  const paid = new Set(payList.map((p) => `${p.recurring_id}|${p.period}`));
  const due = dueList(rows, paid, today);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const tname = (id: string | null) => { const x = types?.find((y) => y.id === id); return x ? (locale === "ar" && x.name_ar) || x.name_en : "—"; };
  const lname = (id: string | null) => { const x = locs?.find((y) => y.id === id); return x ? (locale === "ar" && x.name_ar) || x.name_en : "—"; };
  const f = (x: number) => x.toFixed(2);
  const V = E.v2;
  const active = rows.filter((r) => r.active);
  const regular = active.filter((r) => r.frequency !== "occasional");
  const overdueTotal = due.filter((d) => d.overdue).reduce((a, d) => a + d.amount, 0);
  const monthly = regular.reduce((a, r) => a + perMonth(r), 0);
  const yearly = regular.reduce((a, r) => a + perMonth(r) * 12, 0);
  // this month: what falls due in it (paid or not) and what of it is paid
  const months = nextMonths(active, month, 12);
  const dueThisMonth = months[0].amount;
  const paidThisMonth = payList.filter((p) => p.recurring_id && p.period.startsWith(month)).reduce((a, p) => a + Number(p.amount), 0);
  const leftThisMonth = Math.max(0, dueThisMonth - paidThisMonth);
  const avg = months.reduce((a, m) => a + m.amount, 0) / 12;
  const peak = Math.max(1, ...months.map((m) => m.amount));
  const heaviest = months.reduce((a, m) => (m.amount > a.amount ? m : a), months[0]);
  const isHeavy = (x: number) => avg > 0 && x > avg * 1.5;
  const monthName = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { month: "long", timeZone: "UTC" });
  const soon = dueList(rows, paid, today, 45);
  const daysTo = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  // the next unpaid due date of each expense (from this month on)
  const nextDue = (r: Row) => {
    if (!r.active) return null;
    const until = nextMonths([], month, 14)[13].month;
    for (const p of periods(r, until)) if (p.slice(0, 7) >= month && !paid.has(`${r.id}|${p}`)) return dueDate(r, p);
    return null;
  };
  // groups by expense type, biggest first; each with its yearly cost and budget
  const budgetOf = new Map((budgets ?? []).map((b) => [b.type_key as string, Number(b.amount)]));
  const groupKey = (r: Row) => (r.expense_type_id && types?.some((x) => x.id === r.expense_type_id) ? r.expense_type_id : "other");
  const groupName = (k: string) => (k === "other" ? V.other : tname(k));
  const groups = [...new Set(rows.map(groupKey))]
    .map((k) => {
      const list = rows.filter((r) => groupKey(r) === k);
      return { key: k, list, yearly: list.filter((r) => r.active).reduce((a, r) => a + perMonth(r) * 12, 0), budget: budgetOf.get(k) ?? null };
    })
    .sort((a, b) => b.yearly - a.yearly);
  const icon = (k: string) => {
    const n = `${groupName(k)} ${types?.find((x) => x.id === k)?.name_en ?? ""}`.toLowerCase();
    return /rent|إيجار|ايجار/.test(n) ? "🏠" : /salar|رواتب|راتب|مرتب/.test(n) ? "👥" : /electric|كهرب|مياه|water/.test(n) ? "⚡" : /internet|phone|اتصال|إنترنت|انترنت/.test(n) ? "📶" : /car|transport|مواصلات|سيار|عربي/.test(n) ? "🚗" : /iqama|residen|اقام|إقام/.test(n) ? "🪪" : "📌";
  };
  const byMonth = new Map<string, number>();
  for (const p of payList) if (p.paid_on.startsWith(year)) byMonth.set(p.paid_on.slice(0, 7), (byMonth.get(p.paid_on.slice(0, 7)) ?? 0) + Number(p.amount));
  const err = sp.err ? (E.errors as Record<string, string>)[sp.err] ?? sp.err : null;
  const canBudget = me.perms.has("purchasing.expense_budget");
  const typeOptions = (cur?: string | null) => (types ?? []).filter((x) => x.active || x.id === cur).map((x) => <option key={x.id} value={x.id}>{(locale === "ar" && x.name_ar) || x.name_en}</option>);
  const locOptions = (locs ?? []).map((x) => <option key={x.id} value={x.id}>{(locale === "ar" && x.name_ar) || x.name_en}</option>);

  const fields = (r?: Row) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="sm:col-span-2"><label className="label" htmlFor={`ex-name-${r?.id ?? "new"}`}>{E.name}</label><input id={`ex-name-${r?.id ?? "new"}`} name="name" list="staff-names" className="input" required maxLength={120} defaultValue={r?.name} placeholder={locale === "ar" ? "إيجار المحل" : "Shop rent"} /></div>
      <div><label className="label" htmlFor={`ex-amount-${r?.id ?? "new"}`}>{E.amount}</label><input id={`ex-amount-${r?.id ?? "new"}`} name="amount" className="input" dir="ltr" inputMode="decimal" required defaultValue={r ? Number(r.amount).toFixed(2) : ""} /></div>
      <div><label className="label" htmlFor={`ex-kind-${r?.id ?? "new"}`}>{E.amountKind}</label>
        <select id={`ex-kind-${r?.id ?? "new"}`} name="amount_kind" className="input" defaultValue={r?.amount_kind ?? "fixed"}><option value="fixed">{E.amountKinds.fixed}</option><option value="variable">{E.amountKinds.variable}</option></select></div>
      <div><label className="label" htmlFor={`ex-freq-${r?.id ?? "new"}`}>{E.frequency}</label>
        <select id={`ex-freq-${r?.id ?? "new"}`} name="frequency" className="input" defaultValue={r?.frequency ?? "monthly"}>{FREQUENCIES.map((x) => <option key={x} value={x}>{E.frequencies[x]}</option>)}</select></div>
      <div><label className="label" htmlFor={`ex-day-${r?.id ?? "new"}`}>{E.dueDay}</label><input id={`ex-day-${r?.id ?? "new"}`} name="due_day" type="number" min={1} max={28} className="input" dir="ltr" defaultValue={r?.due_day ?? 1} /></div>
      <div><label className="label" htmlFor={`ex-start-${r?.id ?? "new"}`}>{E.startOn} / {E.dateOnce}</label><input id={`ex-start-${r?.id ?? "new"}`} name="start_on" type="date" className="input" required defaultValue={r?.start_on ?? `${month}-01`} /></div>
      <div><label className="label" htmlFor={`ex-end-${r?.id ?? "new"}`}>{E.endOn}</label><input id={`ex-end-${r?.id ?? "new"}`} name="end_on" type="date" className="input" defaultValue={r?.end_on ?? ""} /></div>
      <div><label className="label" htmlFor={`ex-method-${r?.id ?? "new"}`}>{E.method}</label>
        <select id={`ex-method-${r?.id ?? "new"}`} name="method" className="input" defaultValue={r?.method ?? "bank"}>{EXPENSE_METHODS.map((x) => <option key={x} value={x}>{E.methods[x]}</option>)}</select></div>
      <div><label className="label" htmlFor={`ex-type-${r?.id ?? "new"}`}>{E.type}</label>
        <select id={`ex-type-${r?.id ?? "new"}`} name="expense_type_id" className="input" defaultValue={r?.expense_type_id ?? ""}><option value="">—</option>{(types ?? []).filter((x) => x.active || x.id === r?.expense_type_id).map((x) => <option key={x.id} value={x.id}>{(locale === "ar" && x.name_ar) || x.name_en}</option>)}</select></div>
      <div><label className="label" htmlFor={`ex-loc-${r?.id ?? "new"}`}>{E.place}</label>
        <select id={`ex-loc-${r?.id ?? "new"}`} name="location_id" className="input" defaultValue={r?.location_id ?? ""}><option value="">—</option>{(locs ?? []).map((x) => <option key={x.id} value={x.id}>{(locale === "ar" && x.name_ar) || x.name_en}</option>)}</select></div>
      <div><label className="label" htmlFor={`ex-payee-${r?.id ?? "new"}`}>{E.payee}</label><input id={`ex-payee-${r?.id ?? "new"}`} name="payee" list="staff-names" placeholder={E.staff.pick} className="input" maxLength={120} defaultValue={r?.payee ?? ""} /></div>
      <div className="sm:col-span-2 lg:col-span-4"><label className="label" htmlFor={`ex-notes-${r?.id ?? "new"}`}>{E.notes}</label><input id={`ex-notes-${r?.id ?? "new"}`} name="notes" className="input" maxLength={1000} defaultValue={r?.notes ?? ""} /></div>
      {r && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={r.active} /> {E.active}</label>}
    </div>
  );

  const money = (x: number) => Math.round(x).toLocaleString("en-US");
  const bar = (part: number, whole: number) => `${Math.min(100, whole > 0 ? (part / whole) * 100 : 0).toFixed(1)}%`;

  return (
    <>
      <PageHeader title={E.title} subtitle={E.subtitle} t={t} filename="recurring-expenses">
        <Link href="/purchasing/expenses/plan" className="btn-ghost no-print" data-testid="open-plan">{E.openPlan}</Link>
      </PageHeader>
      {err && <p className="alert-err mb-4">{err}</p>}
      {sp.ok === "staff" ? <p className="alert-ok mb-4" data-testid="staff-added">{Number(sp.n) > 0 ? E.staff.added.replace("{n}", String(Number(sp.n))) : E.staff.none}</p> : sp.ok && <p className="alert-ok mb-4">{t.saved}</p>}
      <datalist id="staff-names">{staffNames.map((n) => <option key={n} value={n} />)}</datalist>

      {/* 1. the four numbers */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="expense-totals">
        <div className="card border-s-4 border-s-gray-900">
          <div className="text-xs text-gray-500">{V.monthly}</div>
          <div className="text-3xl font-bold" dir="ltr" data-testid="expense-monthly">{money(monthly)} <span className="text-sm font-normal text-gray-500">{V.perMonth}</span></div>
          <p className="hint mt-1">{V.monthlyHint}</p>
        </div>
        <div className="card">
          <div className="text-xs text-gray-500">{V.yearly}</div>
          <div className="text-2xl font-semibold" dir="ltr" data-testid="expense-yearly">{money(yearly)}</div>
          <p className="hint mt-1">{V.yearlyHint.replace("{n}", String(regular.length))}</p>
        </div>
        <div className="card">
          <div className="text-xs text-gray-500">{V.dueThisMonth}</div>
          <div className="text-2xl font-semibold" dir="ltr">{money(dueThisMonth)}</div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: bar(paidThisMonth, dueThisMonth) }} /></div>
          <p className="hint mt-1">{V.paidLeft.replace("{paid}", money(paidThisMonth)).replace("{left}", money(leftThisMonth))}</p>
        </div>
        <div className={`card ${overdueTotal ? "border-red-200 bg-red-50" : ""}`}>
          <div className="text-xs text-gray-500">{V.overdue}</div>
          <div className={`text-2xl font-semibold ${overdueTotal ? "text-red-700" : "text-emerald-700"}`} dir="ltr">{money(overdueTotal)}</div>
          <p className="hint mt-1">{overdueTotal ? `${due.filter((d) => d.overdue).length} ×` : V.allOnTime}</p>
        </div>
      </div>

      {/* 2. where the money goes | coming up */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <section className="card" data-testid="expense-groups">
          <h2 className="card-title">{V.where}</h2>
          <p className="hint mb-3">{V.whereHint} · {V.budgetYear.replace("{year}", year)}</p>
          {groups.length === 0 ? <p className="text-sm text-gray-500">{E.none}</p> : (
            <ul className="space-y-3">
              {groups.filter((g) => g.yearly > 0 || g.budget !== null).map((g) => {
                const diff = g.budget === null ? null : g.budget - g.yearly;
                return (
                  <li key={g.key} data-group={groupName(g.key)}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 font-medium"><span aria-hidden>{icon(g.key)}</span> {groupName(g.key)} <span className="text-xs text-gray-400">({g.list.filter((r) => r.active).length})</span></div>
                      <div className="shrink-0 font-semibold" dir="ltr">{money(g.yearly)}</div>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full ${diff !== null && diff < 0 ? "bg-red-500" : "bg-gray-800"}`} style={{ width: bar(g.yearly, g.budget ?? yearly) }} /></div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={diff === null ? "text-gray-400" : diff < 0 ? "text-red-700" : "text-emerald-700"}>
                        {diff === null ? V.noBudget : diff < 0 ? V.over.replace("{n}", money(-diff)) : diff === 0 ? V.exact : V.within.replace("{n}", money(diff))}
                        {g.budget !== null && <span className="text-gray-400"> · {V.budget} <span dir="ltr">{money(g.budget)}</span></span>}
                      </span>
                      {canBudget && (
                        <details className="no-print">
                          <summary className="cursor-pointer underline">{V.setBudget}</summary>
                          <form action={setExpenseBudgetAction} className="mt-1 flex gap-2">
                            <input type="hidden" name="year" value={year} /><input type="hidden" name="type_key" value={g.key} />
                            <input name="amount" className="input w-32" dir="ltr" inputMode="decimal" defaultValue={g.budget ?? ""} aria-label={`${V.budget} ${groupName(g.key)}`} />
                            <PendingButton className="btn-ghost" label={E.save} pendingLabel={E.saving} />
                          </form>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card overflow-hidden p-0">
          <h2 className="card-title px-5 pt-5">{V.soon}</h2>
          <p className="hint px-5">{V.soonHint}</p>
          {soon.length === 0 ? <p className="px-5 py-4 text-sm text-gray-500">{E.nothingDue}</p> : (
            <div className="overflow-x-auto"><table className="table table-compact" data-testid="expenses-due">
              <thead><tr><th>{E.name}</th><th>{E.dueOn}</th><th>{E.amount}</th><th></th></tr></thead>
              <tbody>
                {soon.map((d) => {
                  const r = byId.get(d.id)!;
                  const n = daysTo(d.dueOn);
                  return (
                    <tr key={`${d.id}-${d.period}`} data-expense={r.name} className={d.overdue ? "bg-red-50/60" : ""}>
                      <td className="cell-title">{r.name}<div className="text-xs text-gray-400">{lname(r.location_id)} · {E.period} {d.period.slice(0, 7)}</div></td>
                      <td data-label={E.dueOn}><span dir="ltr">{showDate(d.dueOn)}</span> {d.overdue ? <span className="badge bg-red-50 text-red-700">{E.overdue}</span> : <span className="badge-gray">{n === 0 ? V.today : V.inDays.replace("{n}", String(n))}</span>}</td>
                      <td data-label={E.amount} dir="ltr" className="font-semibold">{r.amount_kind === "variable" ? "≈ " : ""}{f(d.amount)}{r.amount_kind === "variable" && <div className="text-xs font-normal text-gray-400">{E.estimate}</div>}</td>
                      <td className="no-print">
                        <details><summary className="btn-ghost cursor-pointer list-none py-1.5">{E.pay}</summary>
                          <form action={payRecurringAction} className="mt-2 grid gap-2 sm:grid-cols-2">
                            <input type="hidden" name="recurring_id" value={d.id} /><input type="hidden" name="period" value={d.period} /><input type="hidden" name="client_id" value={crypto.randomUUID()} />
                            <input name="amount" className="input" dir="ltr" inputMode="decimal" defaultValue={f(d.amount)} aria-label={E.amount} />
                            <input name="paid_on" type="date" className="input" defaultValue={today} aria-label={E.paidOn} />
                            <select name="method" className="input" defaultValue={r.method} aria-label={E.method}>{EXPENSE_METHODS.map((x) => <option key={x} value={x}>{E.methods[x]}</option>)}</select>
                            <input name="ref" className="input" dir="ltr" maxLength={60} placeholder={E.ref} aria-label={E.ref} />
                            <PayFromAccount t={t} accounts={payAccounts} id={`pay-acc-${d.id}-${d.period}`} className="sm:col-span-2" />
                            <div className="sm:col-span-2"><PendingButton label={E.payNow} pendingLabel={E.saving} /></div>
                          </form>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
          {isHeavy(heaviest.amount) && <p className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" data-testid="heavy-month">{V.heavy.replace("{month}", monthName(heaviest.month)).replace("{n}", money(heaviest.amount))}</p>}
        </section>
      </div>

      {/* 3. the next 12 months */}
      <section className="card mb-4" data-testid="expense-months">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div><h2 className="card-title">{V.months}</h2><p className="hint">{V.monthsHint}</p></div>
          <div className="flex flex-wrap gap-3 text-xs text-gray-500">
            <span><span className="me-1 inline-block h-2.5 w-2.5 rounded-sm bg-gray-700 align-middle" />{V.normal}</span>
            <span><span className="me-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-500 align-middle" />{V.heavyMonth}</span>
            <span dir="auto">{V.avg.replace("{n}", money(avg))}</span>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <div className="flex h-44 min-w-[36rem] items-end gap-2">
            {months.map((m) => (
              <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${m.month}: ${money(m.amount)}`}>
                <div className="text-[10px] text-gray-500" dir="ltr">{m.amount >= 1000 ? `${(m.amount / 1000).toFixed(1)}k` : money(m.amount)}</div>
                <div className={`w-full rounded-t ${isHeavy(m.amount) ? "bg-amber-500" : "bg-gray-700"}`} style={{ height: `${Math.max(2, (m.amount / peak) * 100)}%` }} />
                <div className="text-[11px] text-gray-500">{monthName(m.month).slice(0, locale === "ar" ? 6 : 3)}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. quick add (4 boxes) + one-off + staff salaries */}
      <div className="no-print mb-4 grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <h2 className="card-title" data-testid="new-expense">+ {V.quick} <span className="text-xs font-normal text-gray-400">· {V.quickHint}</span></h2>
          <form action={saveRecurringAction} className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><label className="label" htmlFor="ex-name-new">{E.name}</label><input id="ex-name-new" name="name" list="staff-names" className="input" required maxLength={120} placeholder={locale === "ar" ? "إيجار المحل" : "Shop rent"} /></div>
              <div><label className="label" htmlFor="ex-amount-new">{E.amount}</label><input id="ex-amount-new" name="amount" className="input" dir="ltr" inputMode="decimal" required /></div>
              <div><label className="label" htmlFor="ex-freq-new">{E.frequency}</label>
                <select id="ex-freq-new" name="frequency" className="input" defaultValue="monthly">{FREQUENCIES.map((x) => <option key={x} value={x}>{E.frequencies[x]}</option>)}</select></div>
              <div><label className="label" htmlFor="ex-start-new">{V.firstDue}</label><input id="ex-start-new" name="start_on" type="date" className="input" required defaultValue={today} /></div>
            </div>
            <details data-testid="new-more">
              <summary className="cursor-pointer text-sm underline">{V.more}</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div><label className="label" htmlFor="ex-kind-new">{E.amountKind}</label>
                  <select id="ex-kind-new" name="amount_kind" className="input" defaultValue="fixed"><option value="fixed">{E.amountKinds.fixed}</option><option value="variable">{E.amountKinds.variable}</option></select></div>
                <div><label className="label" htmlFor="ex-type-new">{E.type}</label><select id="ex-type-new" name="expense_type_id" className="input" defaultValue=""><option value="">—</option>{typeOptions()}</select></div>
                <div><label className="label" htmlFor="ex-loc-new">{E.place}</label><select id="ex-loc-new" name="location_id" className="input" defaultValue=""><option value="">—</option>{locOptions}</select></div>
                <div><label className="label" htmlFor="ex-payee-new">{E.payee}</label><input id="ex-payee-new" name="payee" list="staff-names" placeholder={E.staff.pick} className="input" maxLength={120} /></div>
                <div><label className="label" htmlFor="ex-method-new">{E.method}</label><select id="ex-method-new" name="method" className="input" defaultValue="bank">{EXPENSE_METHODS.map((x) => <option key={x} value={x}>{E.methods[x]}</option>)}</select></div>
                <div><label className="label" htmlFor="ex-end-new">{E.endOn}</label><input id="ex-end-new" name="end_on" type="date" className="input" /></div>
                <div className="sm:col-span-2 lg:col-span-3"><label className="label" htmlFor="ex-notes-new">{E.notes}</label><input id="ex-notes-new" name="notes" className="input" maxLength={1000} /></div>
              </div>
            </details>
            <div className="flex justify-end"><PendingButton label={E.save} pendingLabel={E.saving} /></div>
          </form>
        </section>
        <div className="space-y-4">
          <details className="card">
            <summary className="cursor-pointer font-semibold" data-testid="one-off">+ {E.oneOff}</summary>
            <p className="mt-1 text-xs text-gray-500">{E.oneOffHint}</p>
            <form action={addOneOffExpenseAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="client_id" value={crypto.randomUUID()} />
              <div className="sm:col-span-2"><label className="label" htmlFor="oo-name">{E.oneOffName}</label><input id="oo-name" name="name" className="input" required maxLength={120} /></div>
              <div><label className="label" htmlFor="oo-amount">{E.amount}</label><input id="oo-amount" name="amount" className="input" dir="ltr" inputMode="decimal" required /></div>
              <div><label className="label" htmlFor="oo-on">{E.paidOn}</label><input id="oo-on" name="paid_on" type="date" className="input" defaultValue={today} /></div>
              <div><label className="label" htmlFor="oo-type">{E.type}</label><select id="oo-type" name="expense_type_id" className="input"><option value="">—</option>{typeOptions()}</select></div>
              <div><label className="label" htmlFor="oo-loc">{E.place}</label><select id="oo-loc" name="location_id" className="input"><option value="">—</option>{locOptions}</select></div>
              <div><label className="label" htmlFor="oo-method">{E.method}</label><select id="oo-method" name="method" className="input">{EXPENSE_METHODS.map((x) => <option key={x} value={x}>{E.methods[x]}</option>)}</select></div>
              <div><label className="label" htmlFor="oo-ref">{E.ref}</label><input id="oo-ref" name="ref" className="input" dir="ltr" maxLength={60} /></div>
              <PayFromAccount t={t} accounts={payAccounts} id="oo-account" className="sm:col-span-2" />
              <div className="flex justify-end sm:col-span-2"><PendingButton label={E.save} pendingLabel={E.saving} /></div>
            </form>
          </details>
          {me.perms.has("purchasing.expense_staff") && (
            <form action={addStaffSalariesAction} className="card flex flex-wrap items-center gap-3" data-testid="staff-salaries">
              <input type="hidden" name="label" value={E.staff.salary} />
              <div className="min-w-0 flex-1"><div className="font-semibold text-gray-900">{E.staff.title}</div><p className="hint">{E.staff.hint}</p></div>
              <PendingButton className="btn-ghost" label={E.staff.add} pendingLabel={E.staff.add} />
            </form>
          )}
        </div>
      </div>

      {/* 5. every expense, grouped by type */}
      <section className="card mb-4 overflow-hidden p-0">
        <h2 className="card-title px-5 pt-5">{E.all} <span className="text-xs font-normal text-gray-400">· {V.grouped}</span></h2>
        {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-500">{E.none}</p> : (
          <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="expenses-all">
            <thead><tr><th>{E.name}</th><th>{E.amount}</th><th>{E.frequency}</th><th>{V.monthlyCol}</th><th>{V.next}</th><th>{E.place}</th><th></th></tr></thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                <tr className="bg-gray-50"><td colSpan={7} className="cell-title font-semibold"><span aria-hidden>{icon(g.key)}</span> {groupName(g.key)} <span className="text-xs font-normal text-gray-500" dir="ltr">· {money(g.yearly / 12)} {V.perMonth}</span></td></tr>
                {g.list.map((r) => {
                  const nd = nextDue(r);
                  return (
                    <tr key={r.id} className={r.active ? "" : "opacity-60"}>
                      <td className="cell-title">{r.name}{!r.active && <span className="badge-gray ms-1">{t.inactive}</span>}{r.payee && <div className="text-xs text-gray-400">{r.payee}</div>}</td>
                      <td data-label={E.amount} dir="ltr" className="font-semibold">{r.amount_kind === "variable" ? "≈ " : ""}{f(Number(r.amount))}</td>
                      <td data-label={E.frequency}>{E.frequencies[r.frequency as Frequency]}</td>
                      <td data-label={V.monthlyCol} dir="ltr">{r.frequency === "occasional" ? "—" : money(perMonth(r))}</td>
                      <td data-label={V.next} dir="ltr">{nd ? showDate(nd) : "—"}</td>
                      <td data-label={E.place}>{lname(r.location_id)}</td>
                      <td className="no-print"><details><summary className="cursor-pointer text-sm underline">{E.edit}</summary>
                        <form action={saveRecurringAction} className="mt-3 w-[min(90vw,48rem)] space-y-3">{fields(r)}<div className="flex justify-end"><PendingButton label={E.save} pendingLabel={E.saving} /></div></form>
                      </details></td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table></div>
        )}
      </section>

      {/* 6. payments */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card overflow-hidden p-0 lg:col-span-2">
          <h2 className="card-title px-5 pt-5">{E.history}</h2>
          {payList.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-500">{E.noPayments}</p> : (
            <div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="expense-payments">
              <thead><tr><th>{E.paidOn}</th><th>{E.name}</th><th>{E.period}</th><th>{E.method}</th><th>{E.amount}</th></tr></thead>
              <tbody>
                {payList.slice(0, 200).map((p) => (
                  <tr key={p.id}>
                    <td className="cell-title" dir="ltr">{showDate(p.paid_on)}</td>
                    <td data-label={E.name}>{byId.get(p.recurring_id ?? "")?.name ?? p.name ?? "—"}{p.ref && <span className="text-xs text-gray-400" dir="ltr"> · {p.ref}</span>}</td>
                    <td data-label={E.period} dir="ltr">{p.period.slice(0, 7)}</td>
                    <td data-label={E.method}>{E.methods[p.method as keyof typeof E.methods] ?? p.method}</td>
                    <td data-label={E.amount} dir="ltr" className="font-semibold">{f(Number(p.amount))}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
        <section className="card overflow-hidden p-0">
          <h2 className="card-title px-5 pt-5">{E.byMonth}</h2>
          {byMonth.size === 0 ? <p className="px-5 pb-5 text-sm text-gray-500">{E.noPayments}</p> : (
            <table className="table table-compact">
              <tbody>{[...byMonth.entries()].sort().map(([m, v]) => <tr key={m}><td className="cell-title" dir="ltr">{m}</td><td dir="ltr" className="font-semibold">{f(v)}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      </div>
      <p className="mt-4 text-xs text-gray-500"><Link href="/pos/expense-types" className="underline">{t.pos.expenses.manageTypes}</Link></p>
    </>
  );
}
