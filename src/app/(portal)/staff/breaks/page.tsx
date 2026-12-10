import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { riyadhDate } from "@/lib/time";
import { PageHeader } from "@/components/PageHeader";
import { BreakBoard } from "@/components/BreakBoard";

export const dynamic = "force-dynamic";

/** Daily breaks for a branch: break places with a countdown, Start / Back per person, today's breaks, this month's late returns. */
export default async function BreaksPage({ searchParams }: { searchParams: Promise<{ loc?: string }> }) {
  const me = await requirePermission("staff.salespeople");
  const { t, locale } = await getDict();
  const B = t.breaks;
  const sp = await searchParams;
  const { data: locs } = await db().from("locations").select("id, name_en, name_ar").eq("active", true).eq("uses_pos", true).order("code");
  const mine = (locs ?? []).filter((l) => me.locations === "all" || me.locations.includes(l.id));
  const loc = mine.find((l) => l.id === sp.loc)?.id ?? mine.find((l) => l.id === me.branchId)?.id ?? mine[0]?.id;
  const lname = (l: { name_en: string; name_ar: string }) => (locale === "ar" ? l.name_ar : l.name_en) || l.name_ar;
  const nowDate = new Date();
  const nowMs = nowDate.getTime();
  const today = riyadhDate(nowDate);
  const dayStart = new Date(`${today}T00:00:00+03:00`).toISOString();
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+03:00`).toISOString();
  const [{ data: cfg }, { data: staff }, { data: att }, { data: brs }] = loc ? await Promise.all([
    db().from("break_settings").select("slots, minutes").eq("location_id", loc).maybeSingle(),
    db().from("profiles").select("id, full_name").eq("branch_id", loc).eq("active", true).order("full_name"),
    db().from("attendance").select("profile_id, status").eq("day", today),
    db().from("breaks").select("id, profile_id, started_at, ended_at, allowed_min").eq("location_id", loc).gte("started_at", monthStart).order("started_at", { ascending: false }),
  ]) : [{ data: null }, { data: [] }, { data: [] }, { data: [] }];
  // at work today: marked present / late / half day, or not marked yet
  const away = new Set((att ?? []).filter((a) => !["present", "late", "half_day"].includes(a.status)).map((a) => a.profile_id));
  const people = (staff ?? []).filter((p) => !away.has(p.id)).map((p) => {
    const open = (brs ?? []).find((b) => b.profile_id === p.id && !b.ended_at);
    return { id: p.id, name: p.full_name, open: open ? { id: open.id, startedAt: open.started_at, allowed: open.allowed_min } : null,
      today: (brs ?? []).filter((b) => b.profile_id === p.id && b.started_at >= dayStart).length };
  });
  const name = (id: string) => staff?.find((p) => p.id === id)?.full_name ?? "—";
  const mins = (b: { started_at: string; ended_at: string | null }) => Math.round(((b.ended_at ? new Date(b.ended_at).getTime() : nowMs) - new Date(b.started_at).getTime()) / 60000);
  const time = (x: string) => new Date(x).toLocaleTimeString(locale === "ar" ? "ar-SA" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" });
  const todays = (brs ?? []).filter((b) => b.started_at >= dayStart);
  const lateOnes = (brs ?? []).filter((b) => b.ended_at && mins(b) > b.allowed_min);
  return (
    <>
      <PageHeader title={B.title} subtitle={B.hint} t={t} filename="breaks" />
      <div className="no-print mb-4 flex flex-wrap gap-2" data-testid="break-branches">
        {mine.map((l) => <Link key={l.id} href={`/staff/breaks?loc=${l.id}`} className={l.id === loc ? "btn-primary" : "btn-ghost"}>{lname(l)}</Link>)}
      </div>
      {!loc ? <p className="text-gray-500">{B.nobody}</p> : (
        <>
          <BreakBoard key={loc} t={t} loc={loc} slots={cfg?.slots ?? 1} minutes={cfg?.minutes ?? 30} people={people} canSet={me.perms.has("staff.payroll_edit")} />
          <section className="card mt-4 overflow-hidden p-0"><h2 className="card-title px-5 pt-5">{B.today}</h2><div className="overflow-x-auto"><table className="table table-compact" data-export>
            <thead><tr><th>{B.person}</th><th>{B.out}</th><th>{B.in}</th><th>{B.took}</th></tr></thead>
            <tbody>{todays.length === 0 && <tr><td colSpan={4} className="text-gray-500">{B.none}</td></tr>}
              {todays.map((b) => <tr key={b.id}><td className="cell-title">{name(b.profile_id)}</td><td data-label={B.out} dir="ltr">{time(b.started_at)}</td><td data-label={B.in} dir="ltr">{b.ended_at ? time(b.ended_at) : "—"}</td><td data-label={B.took} className={mins(b) > b.allowed_min ? "font-semibold text-red-600" : ""}>{mins(b)} / {b.allowed_min}</td></tr>)}</tbody>
          </table></div></section>
          <section className="card mt-4 overflow-hidden p-0"><h2 className="card-title px-5 pt-5">{B.lateMonth}</h2><div className="overflow-x-auto"><table className="table table-compact" data-export data-testid="break-late">
            <thead><tr><th>{B.person}</th><th>{B.day}</th><th>{B.took}</th><th>{B.over}</th></tr></thead>
            <tbody>{lateOnes.length === 0 && <tr><td colSpan={4} className="text-gray-500">{B.none}</td></tr>}
              {lateOnes.map((b) => <tr key={b.id}><td className="cell-title">{name(b.profile_id)}</td><td data-label={B.day} dir="ltr">{riyadhDate(new Date(b.started_at))}</td><td data-label={B.took}>{mins(b)} / {b.allowed_min}</td><td data-label={B.over} className="font-semibold text-red-600">{mins(b) - b.allowed_min}</td></tr>)}</tbody>
          </table></div></section>
        </>
      )}
    </>
  );
}
