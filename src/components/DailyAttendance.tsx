"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Dict } from "@/i18n";
import { saveDailyAttendanceAction } from "@/app/actions/payroll";

export type DailyPerson = { id: string; name: string; start: string | null; end: string | null; restDay: boolean; leaveLeft: number | null;
  saved: { status: string; checkIn: string | null; checkOut: string | null; overtime: string } | null };
type Row = { status: string; checkIn: string; checkOut: string; overtime: string };

const STATUSES = ["present", "late", "half_day", "absent", "unexcused", "leave", "sick", "off"] as const;
const AWAY = ["absent", "unexcused", "leave", "sick", "off"];
/** Minutes between two "HH:MM" times (b − a), or null. */
export function minutesBetween(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b || !/^\d{2}:\d{2}/.test(a) || !/^\d{2}:\d{2}/.test(b)) return null;
  const m = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  return m(b) - m(a);
}

/** One day, everyone: mark, check-in / check-out (usual times filled in), late and early-leave minutes, overtime. */
export function DailyAttendance({ t, day, people, holiday, graceMin }: { t: Dict; day: string; people: DailyPerson[]; holiday: boolean; graceMin: number }) {
  const P = t.pay;
  const A = P.att;
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(people.map((p) => {
    if (p.saved) return [p.id, { status: p.saved.status, checkIn: p.saved.checkIn?.slice(0, 5) ?? "", checkOut: p.saved.checkOut?.slice(0, 5) ?? "", overtime: p.saved.overtime === "0" ? "" : p.saved.overtime }];
    const off = holiday || p.restDay; // not saved yet: the usual hours, or a day off on a rest day / holiday
    return [p.id, { status: off ? "off" : "present", checkIn: off ? "" : p.start?.slice(0, 5) ?? "", checkOut: off ? "" : p.end?.slice(0, 5) ?? "", overtime: "" }];
  })));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (id: string, patch: Partial<Row>) => setRows((r) => {
    const cur = { ...r[id], ...patch };
    const p = people.find((x) => x.id === id)!;
    if (patch.status && AWAY.includes(patch.status)) { cur.checkIn = ""; cur.checkOut = ""; cur.overtime = ""; }
    if (patch.checkIn !== undefined && patch.checkIn) {
      if (AWAY.includes(cur.status)) cur.status = "present"; // typing a check-in time = at work
      const late = minutesBetween(p.start, patch.checkIn);
      if (cur.status === "present" || cur.status === "late") cur.status = late !== null && late > graceMin ? "late" : "present";
    }
    return { ...r, [id]: cur };
  });
  return (
    <section className="card space-y-3 p-0" data-testid="daily-attendance">
      <div className="overflow-x-auto">
        <table className="table table-compact" data-export>
          <thead><tr><th>{P.employee}</th><th>{A.mark}</th><th>{A.checkIn}</th><th>{A.checkOut}</th><th>{A.lateMin}</th><th className="bg-amber-50">{A.earlyMin}</th><th>{P.overtime}</th><th>{A.leaveLeft}</th></tr></thead>
          <tbody>
            {people.map((p) => {
              const r = rows[p.id];
              const away = AWAY.includes(r.status);
              const late = minutesBetween(p.start, r.checkIn), early = minutesBetween(r.checkOut, p.end);
              return (
                <tr key={p.id} data-person={p.name}>
                  <td className="cell-title">{p.name}{p.restDay && <span className="badge-gray ms-1">{A.restDayBadge}</span>}<div className="text-xs text-gray-400" dir="ltr">{p.start?.slice(0, 5) ?? "—"} – {p.end?.slice(0, 5) ?? "—"}</div></td>
                  <td data-label={A.mark}><select aria-label={`${A.mark} ${p.name}`} value={r.status} onChange={(e) => set(p.id, { status: e.target.value })} className="input py-1">
                    {STATUSES.map((s) => <option key={s} value={s}>{P.st[s]}</option>)}</select></td>
                  <td data-label={A.checkIn}><input type="time" aria-label={`${A.checkIn} ${p.name}`} value={r.checkIn} disabled={away} onChange={(e) => set(p.id, { checkIn: e.target.value })} className="input py-1" dir="ltr" /></td>
                  <td data-label={A.checkOut}><input type="time" aria-label={`${A.checkOut} ${p.name}`} value={r.checkOut} disabled={away} onChange={(e) => set(p.id, { checkOut: e.target.value })} className="input py-1" dir="ltr" /></td>
                  <td data-label={A.lateMin} dir="ltr" className={late !== null && late > 0 && !away ? "font-semibold text-red-600" : ""}>{!away && late !== null && late > 0 ? late : "—"}</td>
                  <td data-label={A.earlyMin} dir="ltr" className="bg-amber-50 font-semibold text-amber-800" data-testid="early-min">{!away && early !== null && early > 0 ? early : "—"}</td>
                  <td data-label={P.overtime}><input aria-label={`${P.overtime} ${p.name}`} value={r.overtime} disabled={away} onChange={(e) => set(p.id, { overtime: e.target.value })} placeholder="+h" className="input w-16 py-1" dir="ltr" inputMode="decimal" /></td>
                  <td data-label={A.leaveLeft} dir="ltr">{p.leaveLeft ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {msg && <p className={`mx-5 ${msg.ok ? "alert-ok" : "alert-err"}`} role="status">{msg.text}</p>}
      <div className="flex justify-end px-5 pb-5">
        <button className="btn-primary" disabled={busy} data-testid="daily-save" onClick={async () => {
          setBusy(true); setMsg(null);
          const r = await saveDailyAttendanceAction(day, people.map((p) => ({ profileId: p.id, ...rows[p.id], overtime: rows[p.id].overtime || "0" }))).catch(() => ({ ok: false as const, error: "network" }));
          setBusy(false);
          if (r.ok) { setMsg({ ok: true, text: P.saved }); router.refresh(); } else setMsg({ ok: false, text: (P.errors as Record<string, string>)[r.error] ?? r.error });
        }}>{busy ? "…" : P.save}</button>
      </div>
    </section>
  );
}
