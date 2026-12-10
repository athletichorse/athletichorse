"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { cleanStaffValue, STAFF_DB, type StaffField, type StaffRow } from "@/lib/staff-sheet";

export type StaffPlanLine = { line: number; who: string; name: string | null; changes: { field: StaffField; old: string; new: string }[]; error?: "not_found" | "bad_value"; bad?: StaffField[] };

const DEFAULTS: Record<string, unknown> = { monthly_salary: 0, daily_hours: 8, commission_rate: 0, commission_scope: "own", regularity_bonus: 0, food_allowance: 0, is_salesperson: true, bank_account: "", start_time: null, end_time: null, rest_day: null, annual_leave_days: 21, active: true };
const show = (f: StaffField, v: unknown) => v === null || v === undefined || v === "" ? "—" : f === "commission" ? `${Math.round(Number(v) * 1_000_000) / 1000}/1000` : f === "start" || f === "end" ? String(v).slice(0, 5) : String(Number.isFinite(Number(v)) && f !== "bank" ? Number(v) : v);

/** Check (apply=false) shows every change old → new; apply=true saves the lines that have no problem. */
export async function staffSheetAction(rows: StaffRow[], apply: boolean): Promise<{ ok: boolean; error?: string; plan?: StaffPlanLine[]; saved?: number }> {
  const s = await requireStaff();
  if (!s.perms.has("staff.payroll_edit") || !s.perms.has("staff.sheet_upload")) return { ok: false, error: "forbidden" };
  const list = (Array.isArray(rows) ? rows : []).slice(0, 1000);
  const [{ data: people }, { data: emps }] = await Promise.all([
    db().from("profiles").select("id, full_name, username"),
    db().from("employees").select("*"),
  ]);
  const byUser = new Map<string, Person>((people ?? []).map((p) => [String(p.username).toLowerCase(), p as Person]));
  type Person = { id: string; full_name: string | null; username: string };
  const byName = new Map<string, Person>();
  const twice = new Set<string>();
  for (const p of people ?? []) { const k = String(p.full_name ?? "").trim().replace(/\s+/g, " ").toLowerCase(); if (byName.has(k)) twice.add(k); byName.set(k, p as Person); }
  const plan: StaffPlanLine[] = [];
  const save: Record<string, unknown>[] = [];
  list.forEach((r, i) => {
    const nameKey = String(r.name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    const p = (r.username && byUser.get(String(r.username).trim().replace(/^@/, "").toLowerCase())) || (nameKey && !twice.has(nameKey) ? byName.get(nameKey) : undefined);
    const who = String(r.username || r.name || "");
    if (!p) { plan.push({ line: i + 2, who, name: null, changes: [], error: "not_found" }); return; }
    const cur = { ...DEFAULTS, ...(emps ?? []).find((e) => e.profile_id === p.id) } as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    const changes: StaffPlanLine["changes"] = [];
    const bad: StaffField[] = [];
    for (const [f, col] of Object.entries(STAFF_DB) as [StaffField, string][]) {
      const v = cleanStaffValue(f, r[f]);
      if (v === undefined) continue;
      if (v === null) { bad.push(f); continue; }
      if (show(f, cur[col]) !== show(f, v)) { changes.push({ field: f, old: show(f, cur[col]), new: show(f, v) }); next[col] = v; }
    }
    plan.push({ line: i + 2, who, name: p.full_name, changes, ...(bad.length ? { error: "bad_value" as const, bad } : {}) });
    if (!bad.length && changes.length) {
      const { profile_id: _p, updated_at: _u, created_at: _c, ...rest } = cur;
      void _p; void _u; void _c;
      save.push({ ...rest, ...next, profile_id: p.id, updated_at: new Date().toISOString() });
    }
  });
  if (!apply) return { ok: true, plan };
  for (let i = 0; i < save.length; i += 200) {
    const { error } = await db().from("employees").upsert(save.slice(i, i + 200));
    if (error) return { ok: false, error: error.message, plan };
  }
  await audit(s.id, "employee.sheet", "profile", null, { rows: list.length, saved: save.length });
  revalidatePath("/staff/employees");
  return { ok: true, plan, saved: save.length };
}
