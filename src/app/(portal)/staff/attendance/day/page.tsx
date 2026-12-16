import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate, showDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { DailyAttendance } from "@/components/DailyAttendance";
import { holidayAction } from "@/app/actions/payroll";

export const dynamic = "force-dynamic";

/** Daily attendance: one day, everyone, with times; official holidays; each person's leave left this year. */
export default async function DailyAttendancePage({ searchParams }: { searchParams: Promise<{ day?: string; ok?: string; err?: string }> }) {
  await requirePermission("staff.salespeople");
  const me = await requirePermission("staff.attendance_day");
  const { t } = await getDict();
  const P = t.pay;
  const A = P.att;
  const sp = await searchParams;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? sp.day! : riyadhDate(new Date());
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const year = day.slice(0, 4);
  const [{ data: emps }, { data: saved }, { data: hol }, { data: leaves }, { data: upcoming }] = await Promise.all([
    db().from("employees").select("profile_id, start_time, end_time, rest_day, annual_leave_days").eq("active", true),
    db().from("attendance").select("profile_id, status, check_in, check_out, overtime_hours").eq("day", day),
    db().from("holidays").select("day, name").eq("day", day).maybeSingle(),
    db().from("attendance").select("profile_id").eq("status", "leave").gte("day", `${year}-01-01`).lte("day", `${year}-12-31`),
    db().from("holidays").select("day, name").gte("day", `${year}-01-01`).order("day"),
  ]);
  const ids = (emps ?? []).map((e) => e.profile_id);
  const { data: people } = ids.length ? await db().from("profiles").select("id, full_name").in("id", ids).order("full_name") : { data: [] };
  const list = (people ?? []).map((p) => {
    const e = emps!.find((x) => x.profile_id === p.id)!;
    const s = saved?.find((x) => x.profile_id === p.id);
    const used = (leaves ?? []).filter((x) => x.profile_id === p.id).length;
    return { id: p.id, name: p.full_name, start: e.start_time, end: e.end_time, restDay: e.rest_day === weekday, leaveLeft: Number(e.annual_leave_days) - used,
      saved: s ? { status: s.status, checkIn: s.check_in, checkOut: s.check_out, overtime: String(Number(s.overtime_hours)) } : null };
  });
  const canHol = me.perms.has("staff.holidays");
  return (
    <>
      <PageHeader title={`${A.daily} · ${showDate(day)}`} subtitle={A.dailyHint} t={t} filename={`attendance-${day}`}>
        <Link href={`/staff/attendance?month=${day.slice(0, 7)}`} className="btn-ghost no-print">{A.monthSheet}</Link>
      </PageHeader>
      <form className="no-print mb-4 flex flex-wrap gap-2" action="/staff/attendance/day"><input type="date" name="day" defaultValue={day} className="input w-auto" dir="ltr" /><button className="btn-ghost">{t.reports.show}</button></form>
      {hol && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900" data-testid="holiday-banner">{A.holiday}: {hol.name}</p>}
      {sp.err && <p className="alert-err mb-4">{(P.errors as Record<string, string>)[sp.err] ?? sp.err}</p>}
      {list.length === 0 ? <p className="card text-sm text-gray-500">{P.none}</p> : <DailyAttendance key={day} t={t} day={day} people={list} holiday={!!hol} graceMin={15} />}
      <section className="card no-print mt-4 space-y-3">
        <h2 className="card-title">{A.holidays} {year}</h2>
        {(upcoming ?? []).length === 0 ? <p className="text-sm text-gray-500">{A.noHolidays}</p> : (
          <ul className="text-sm" data-testid="holidays">{(upcoming ?? []).map((h) => (
            <li key={h.day} className="flex items-center gap-2 py-1"><span dir="ltr">{showDate(h.day)}</span> · {h.name}
              {canHol && <form action={holidayAction}><input type="hidden" name="day" value={h.day} /><input type="hidden" name="remove" value="1" /><button className="text-xs text-red-600 underline">{P.remove}</button></form>}</li>
          ))}</ul>
        )}
        {canHol && (
          <form action={holidayAction} className="flex flex-wrap items-end gap-2" data-testid="holiday-form">
            <div><label className="label" htmlFor="hol-day">{A.day}</label><input id="hol-day" type="date" name="day" defaultValue={day} className="input" dir="ltr" required /></div>
            <div className="min-w-40 flex-1"><label className="label" htmlFor="hol-name">{A.holidayName}</label><input id="hol-name" name="name" className="input" maxLength={80} required /></div>
            <PendingButton label={A.addHoliday} pendingLabel="…" />
          </form>
        )}
        {canHol && sp.ok && (
          <p className="alert-ok mt-3" role="status">{t.saved}{hol ? ` · ${A.holiday}: ${hol.name}` : ""}</p>
        )}
      </section>
    </>
  );
}
