"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Dict } from "@/i18n";
import { breakSettingsAction, endBreakAction, startBreakAction } from "@/app/actions/breaks";

export type BreakPerson = { id: string; name: string; open: { id: string; startedAt: string; allowed: number } | null; today: number };

/** Break places with a live countdown, and a Start / Back button for each person at work today. */
export function BreakBoard({ t, loc, slots, minutes, people, canSet }: { t: Dict; loc: string; slots: number; minutes: number; people: BreakPerson[]; canSet: boolean }) {
  const B = t.breaks;
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null); // set after the page loads, so the server and the browser draw the same thing
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [cfg, setCfg] = useState({ slots: String(slots), minutes: String(minutes) });
  useEffect(() => { const first = setTimeout(() => setNow(Date.now()), 0); const i = setInterval(() => setNow(Date.now()), 1000); return () => { clearTimeout(first); clearInterval(i); }; }, []);
  const out = people.filter((p) => p.open);
  const run = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, savedMsg = false) => {
    setBusy(true); setMsg(null); setSaved(false);
    const r = await fn().catch(() => ({ ok: false as const, error: "network" }));
    setBusy(false);
    if (!r.ok) setMsg((B.errors as Record<string, string>)[r.error] ?? r.error); else { if (savedMsg) setSaved(true); router.refresh(); }
  };
  const left = (p: BreakPerson) => {
    if (now === null) return { late: false, text: "…" };
    const s = Math.round((new Date(p.open!.startedAt).getTime() + p.open!.allowed * 60000 - now) / 1000);
    const a = Math.abs(s);
    return { late: s < 0, text: `${s < 0 ? "−" : ""}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}` };
  };
  return (
    <div className="space-y-4" data-testid="break-board">
      <section className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: slots }, (_, i) => {
          const p = out[i];
          const l = p ? left(p) : null;
          return (
            <div key={i} className={`card text-center ${l?.late ? "border-red-300 bg-red-50" : p ? "border-amber-200 bg-amber-50" : ""}`} data-testid="break-slot">
              <div className="text-xs text-gray-500">{B.slot} {i + 1}</div>
              <div className="mt-1 font-semibold">{p ? p.name : B.free}</div>
              {l && <div className={`mt-1 font-mono text-2xl ${l.late ? "text-red-700" : ""}`} dir="ltr">{l.text}</div>}
            </div>
          );
        })}
      </section>
      {msg && <p className="alert-err" role="alert">{msg}</p>}
      <section className="card overflow-hidden p-0"><div className="overflow-x-auto"><table className="table table-compact">
        <thead><tr><th>{B.person}</th><th>{B.todayCount}</th><th></th></tr></thead>
        <tbody>
          {people.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-gray-500">{B.nobody}</td></tr>}
          {people.map((p) => (
            <tr key={p.id} data-person={p.name}>
              <td className="cell-title">{p.name}</td>
              <td data-label={B.todayCount}>{p.today}</td>
              <td>{p.open
                ? <button className="btn-primary py-1" disabled={busy} onClick={() => run(() => endBreakAction(loc, p.open!.id))} data-testid="break-back">{B.back}</button>
                : <button className="btn-ghost py-1" disabled={busy || out.length >= slots} onClick={() => run(() => startBreakAction(loc, p.id))} data-testid="break-start">{B.start}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div></section>
      {canSet && (
        <form className="card no-print flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(() => breakSettingsAction(loc, Number(cfg.slots), Number(cfg.minutes)), true); }}>
          <div><label className="label" htmlFor="br-slots">{B.slots}</label><input id="br-slots" className="input w-24" dir="ltr" inputMode="numeric" value={cfg.slots} onChange={(e) => setCfg({ ...cfg, slots: e.target.value })} /></div>
          <div><label className="label" htmlFor="br-min">{B.minutes}</label><input id="br-min" className="input w-24" dir="ltr" inputMode="numeric" value={cfg.minutes} onChange={(e) => setCfg({ ...cfg, minutes: e.target.value })} /></div>
          <button className="btn-ghost" disabled={busy}>{B.saveSettings}</button>
          {saved && <p className="alert-ok basis-full" role="status">{t.saved}</p>}
        </form>
      )}
    </div>
  );
}
