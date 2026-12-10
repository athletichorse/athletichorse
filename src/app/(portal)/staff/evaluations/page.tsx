import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate } from "@/lib/time";
import { evaluationScore } from "@/lib/evaluation";
import { PageHeader } from "@/components/PageHeader";
import { saveEvaluationsAction } from "@/app/actions/evaluations";

export const dynamic = "force-dynamic";
const f2 = (n: number) => n.toFixed(2);

/** Monthly staff evaluation per branch: sales against the owner's target (70%) + the manager's rating out of 100 (30%). */
export default async function EvaluationsPage({ searchParams }: { searchParams: Promise<{ loc?: string; month?: string; ok?: string; err?: string }> }) {
  const me = await requireStaff();
  const canRate = me.perms.has("staff.evaluations"), canTarget = me.perms.has("staff.evaluation_targets");
  if (!canRate && !canTarget) redirect("/forbidden?k=staff.evaluations");
  const { t, locale } = await getDict();
  const E = t.evaluations;
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : riyadhDate(new Date()).slice(0, 7);
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("active", true).eq("uses_pos", true).order("code");
  const mine = (locs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const loc = mine.find((l) => l.id === sp.loc)?.id ?? mine.find((l) => l.id === me.branchId)?.id ?? mine[0]?.id;
  const lname = (l: { name_en: string; name_ar: string }) => (locale === "ar" ? l.name_ar : l.name_en) || l.name_ar;
  const start = new Date(`${month}-01T00:00:00+03:00`);
  const next = new Date(start); next.setUTCMonth(next.getUTCMonth() + 1);
  const [{ data: people }, { data: evals }] = loc ? await Promise.all([
    db().from("profiles").select("id, full_name, role").eq("branch_id", loc).eq("active", true).order("full_name"),
    db().from("staff_evaluations").select("profile_id, target, rating, note").eq("month", `${month}-01`),
  ]) : [{ data: [] }, { data: [] }];
  const ids = (people ?? []).map((p) => p.id);
  const sales = new Map<string, number>();
  if (ids.length) {
    for (let from = 0; from < 200_000; from += 1000) {
      const { data } = await db().from("invoices").select("salesperson_id, kind, net_total").in("salesperson_id", ids)
        .gte("issued_at", start.toISOString()).lt("issued_at", next.toISOString()).order("id").range(from, from + 999);
      for (const i of data ?? []) sales.set(i.salesperson_id, (sales.get(i.salesperson_id) ?? 0) + (i.kind === "credit_note" ? -1 : 1) * Number(i.net_total));
      if (!data || data.length < 1000) break;
    }
  }
  const ev = new Map((evals ?? []).map((e) => [e.profile_id, e]));
  const rows = (people ?? []).map((p) => {
    const e = ev.get(p.id);
    const target = e?.target === null || e?.target === undefined ? null : Number(e.target);
    const rating = e?.rating ?? null;
    const s = Math.round((sales.get(p.id) ?? 0) * 100) / 100;
    return { ...p, target, rating, note: e?.note ?? "", sales: s, ...evaluationScore(s, target, rating) };
  }).sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  const err = sp.err === "bad_number" ? E.badNumber : sp.err;
  const q = (o: { loc?: string; month?: string }) => `/staff/evaluations?loc=${o.loc ?? loc ?? ""}&month=${o.month ?? month}`;
  return (
    <>
      <PageHeader title={E.title} subtitle={E.hint} t={t} filename={`evaluations-${month}`} />
      {err && <p className="alert-err">{err}</p>}
      {sp.ok && <p className="alert-ok">{t.saved}</p>}
      <div className="no-print mb-4 flex flex-wrap items-end gap-2">
        {mine.map((l) => <Link key={l.id} href={q({ loc: l.id })} className={l.id === loc ? "btn-primary" : "btn-ghost"}>{lname(l)}</Link>)}
        <form action="/staff/evaluations" className="ms-auto flex items-end gap-2">
          {loc && <input type="hidden" name="loc" value={loc} />}
          <div><label className="label" htmlFor="ev-month">{E.month}</label><input id="ev-month" type="month" name="month" defaultValue={month} className="input" /></div>
          <button className="btn-ghost">{E.show}</button>
        </form>
      </div>
      {!loc ? <p className="text-gray-500">{E.none}</p> : (
        <form action={saveEvaluationsAction} className="card overflow-hidden p-0" data-testid="evaluations">
          <input type="hidden" name="loc" value={loc} /><input type="hidden" name="month" value={month} />
          <div className="overflow-x-auto"><table className="table table-compact" data-export>
            <thead><tr><th>{E.person}</th><th>{E.sales}</th><th>{E.target}</th><th>{E.numbers}</th><th>{E.rating}</th><th>{E.total}</th><th>{E.note}</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="text-gray-500">{E.none}</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} data-person={r.full_name}>
                  <td className="cell-title">{r.full_name}<div className="text-xs text-gray-400">{t.roles[r.role as keyof typeof t.roles] ?? r.role}</div></td>
                  <td data-label={E.sales} dir="ltr">{f2(r.sales)}</td>
                  <td data-label={E.target}>{canTarget ? <input name={`t:${r.id}`} defaultValue={r.target ?? ""} aria-label={`${E.target} ${r.full_name}`} className="input w-28" dir="ltr" inputMode="decimal" /> : <span dir="ltr">{r.target === null ? "—" : f2(r.target)}</span>}</td>
                  <td data-label={E.numbers} dir="ltr">{r.numbers === null ? "—" : `${r.numbers}%`}</td>
                  <td data-label={E.rating}>{canRate ? <input name={`r:${r.id}`} defaultValue={r.rating ?? ""} aria-label={`${E.rating} ${r.full_name}`} className="input w-20" dir="ltr" inputMode="numeric" /> : <span dir="ltr">{r.rating ?? "—"}</span>}</td>
                  <td data-label={E.total} dir="ltr" className={`font-semibold ${r.total === null ? "" : r.total >= 80 ? "text-green-700" : r.total < 50 ? "text-red-600" : ""}`} data-testid="eval-total">{r.total === null ? "—" : r.total}</td>
                  <td data-label={E.note}>{canRate ? <input name={`n:${r.id}`} defaultValue={r.note} aria-label={`${E.note} ${r.full_name}`} className="input min-w-40" maxLength={300} /> : r.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {rows.length > 0 && <div className="no-print flex justify-end p-4"><button className="btn-primary" data-testid="eval-save">{t.save}</button></div>}
        </form>
      )}
    </>
  );
}
