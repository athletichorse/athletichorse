"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { readSheet } from "read-excel-file/browser";
import type { Dict } from "@/i18n";
import { guessStaffColumns, mapStaffSheet, type StaffField } from "@/lib/staff-sheet";
import { staffSheetAction, type StaffPlanLine } from "@/app/actions/staff-sheet";

const FIELDS: StaffField[] = ["username", "name", "salary", "hours", "commission", "regularity", "food", "start", "end", "rest_day", "leave", "bank"];

function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

/** Employees page: upload a sheet → see every change (old → new) → save. */
export function StaffSheet({ t }: { t: Dict }) {
  const L = t.staffSheet;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [head, setHead] = useState<string[]>([]);
  const [body, setBody] = useState<string[][]>([]);
  const [cols, setCols] = useState<(StaffField | "")[]>([]);
  const [plan, setPlan] = useState<StaffPlanLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load(f: File | undefined) {
    setPlan(null); setMsg(null);
    if (!f) return;
    let rows: string[][] = [];
    try {
      if (/\.(csv|txt)$/i.test(f.name)) rows = parseCsv(await f.text());
      else rows = (await readSheet(f)).map((r) => r.map((c) => (c === null || c === undefined ? "" : c instanceof Date ? `${String(c.getUTCHours()).padStart(2, "0")}:${String(c.getUTCMinutes()).padStart(2, "0")}` : String(c))));
    } catch { setMsg({ ok: false, text: L.badFile }); return; }
    const [h = [], ...b] = rows;
    setHead(h.map(String)); setBody(b); setCols(guessStaffColumns(h.map(String)));
  }

  async function run(apply: boolean) {
    setBusy(true); setMsg(null);
    const r = await staffSheetAction(mapStaffSheet(body, cols), apply).catch(() => ({ ok: false as const, error: "error", plan: undefined, saved: undefined }));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error ?? "error" }); return; }
    setPlan(r.plan ?? []);
    if (apply) { setMsg({ ok: true, text: L.saved.replace("{n}", String(r.saved ?? 0)) }); router.refresh(); }
  }

  const ready = (plan ?? []).filter((l) => !l.error && l.changes.length).length;
  if (!open) return <button type="button" className="btn-ghost" data-testid="staff-sheet-open" onClick={() => setOpen(true)}>{L.button}</button>;
  return (
    <section className="card space-y-3" data-testid="staff-sheet">
      <div className="flex items-center justify-between gap-2"><h2 className="card-title">{L.title}</h2><button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => setOpen(false)}>{L.cancel}</button></div>
      <p className="text-xs text-[var(--muted)]">{L.hint}</p>
      <label className="block"><span className="label">{L.file}</span>
        <input type="file" accept=".xlsx,.csv,.txt" className="input" data-testid="staff-sheet-file" onChange={(e) => load(e.target.files?.[0])} /></label>
      {head.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {head.map((h, i) => (
            <label key={i} className="min-w-0 text-xs"><span className="block truncate font-medium">{h || `${L.column} ${i + 1}`}</span>
              <select className="input mt-1 w-full" value={cols[i] ?? ""} onChange={(e) => { const c = [...cols]; c[i] = e.target.value as StaffField | ""; setCols(c); setPlan(null); }}>
                <option value="">{L.skip}</option>
                {FIELDS.map((f) => <option key={f} value={f}>{L.fields[f]}</option>)}
              </select></label>
          ))}
        </div>
      )}
      {head.length > 0 && <button type="button" className="btn-primary" disabled={busy} data-testid="staff-sheet-check" onClick={() => run(false)}>{L.check}</button>}
      {msg && <p role="status" data-testid="staff-sheet-msg" className={msg.ok ? "rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" : "alert-err"}>{msg.text}</p>}
      {plan && (
        <div className="space-y-2">
          {plan.length === 0 || (!ready && !plan.some((l) => l.error)) ? <p className="text-sm">{L.nothing}</p> : null}
          <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] text-sm" data-testid="staff-sheet-plan">
            {plan.map((l) => (
              <li key={l.line} className={`px-3 py-2 ${l.error ? "bg-red-50" : ""}`} data-line={l.line}>
                <div className="font-medium">{l.name ?? l.who} <span className="text-xs text-[var(--muted)]">#{l.line}</span></div>
                {l.error === "not_found" ? <div className="text-red-800">{L.notFound}</div>
                  : l.error === "bad_value" ? <div className="text-red-800">{L.bad}: {(l.bad ?? []).map((f) => L.fields[f]).join("، ")}</div>
                  : l.changes.length ? <div className="flex flex-wrap gap-x-4 gap-y-1">{l.changes.map((c) => <span key={c.field}>{L.fields[c.field]}: <s className="text-[var(--muted)]">{c.old}</s> → <b dir="ltr">{c.new}</b></span>)}</div>
                  : <div className="text-[var(--muted)]">{L.same}</div>}
              </li>
            ))}
          </ul>
          {ready > 0 && <button type="button" className="btn-primary" disabled={busy} data-testid="staff-sheet-save" onClick={() => run(true)}>{L.save.replace("{n}", String(ready))}</button>}
        </div>
      )}
    </section>
  );
}
