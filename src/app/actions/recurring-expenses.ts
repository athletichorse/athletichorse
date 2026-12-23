"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { num } from "@/lib/purchasing";
import { EXPENSE_METHODS, FREQUENCIES } from "@/lib/recurring";
import { payFromAccount } from "@/lib/money-pay";

const isId = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const txt = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const back = (err?: string) => redirect(`/purchasing/expenses?${err ? `err=${encodeURIComponent(err)}` : "ok=1"}`);

async function staff() {
  const s = await requireStaff();
  if (!s.perms.has("purchasing.expenses")) redirect("/forbidden?k=purchasing.expenses");
  return s;
}

/** Add or change a recurring expense. */
export async function saveRecurringAction(form: FormData) {
  const s = await staff();
  const id = isId(form.get("id")) ? String(form.get("id")) : null;
  const name = txt(form.get("name"), 120);
  if (!name) return back("name");
  const amount = num(form.get("amount"), 2);
  if (!amount) return back("amount");
  const frequency = String(form.get("frequency") ?? "monthly");
  const start = day(form.get("start_on"));
  if (!start) return back("start");
  // occasional: once, on its date (its day is the due day); no end date
  // the quick form has no due-day box: the first payment date gives the day (29–31 → 28)
  const dueDay = frequency === "occasional" || form.get("due_day") === null ? Math.min(28, Number(start.slice(8, 10))) : Number(form.get("due_day"));
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) return back("day");
  const end = frequency === "occasional" ? null : day(form.get("end_on"));
  if (end && end < start) return back("end");
  const amountKind = form.get("amount_kind") === "variable" ? "variable" : "fixed";
  const method = String(form.get("method") ?? "bank");
  if (!(FREQUENCIES as readonly string[]).includes(frequency) || !(EXPENSE_METHODS as readonly string[]).includes(method)) return back("bad");
  const typeId = isId(form.get("expense_type_id")) ? String(form.get("expense_type_id")) : null;
  const locId = isId(form.get("location_id")) ? String(form.get("location_id")) : null;
  const row = {
    name, amount, amount_kind: amountKind, frequency, method, due_day: dueDay, start_on: start, end_on: end, expense_type_id: typeId, location_id: locId,
    payee: txt(form.get("payee"), 120) || null, notes: String(form.get("notes") ?? "").trim().slice(0, 1000), updated_at: new Date().toISOString(),
  };
  if (id) {
    const { error } = await db().from("recurring_expenses").update({ ...row, active: form.get("active") === "on" }).eq("id", id);
    if (error) return back(error.message);
    await audit(s.id, "expense.recurring_update", "recurring_expense", id, { name, amount });
  } else {
    const { data, error } = await db().from("recurring_expenses").insert({ ...row, created_by: s.id }).select("id").single();
    if (error || !data) return back(error?.message ?? "bad");
    await audit(s.id, "expense.recurring_create", "recurring_expense", data.id, { name, amount });
  }
  revalidatePath("/purchasing/expenses");
  back();
}

/** Pay one period of a recurring expense (once per period). */
export async function payRecurringAction(form: FormData) {
  const s = await staff();
  const rid = String(form.get("recurring_id") ?? "");
  const period = String(form.get("period") ?? "");
  if (!isId(rid) || !/^\d{4}-\d{2}-01$/.test(period)) return back("bad");
  const amount = num(form.get("amount"), 2);
  if (!amount) return back("amount");
  const method = String(form.get("method") ?? "bank");
  if (!(EXPENSE_METHODS as readonly string[]).includes(method)) return back("bad");
  const { data: r } = await db().from("recurring_expenses").select("id, name, location_id, expense_type_id").eq("id", rid).maybeSingle();
  if (!r) return back("bad");
  const acc = await payFromAccount(s, form.get("account_id"));
  if (acc === false) return back("bad_account");
  const { error } = await db().from("expense_payments").insert({
    account_id: acc,
    client_id: isId(form.get("client_id")) ? String(form.get("client_id")) : crypto.randomUUID(),
    recurring_id: rid, period, amount, method, paid_on: day(form.get("paid_on")) ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }),
    ref: txt(form.get("ref"), 60) || null, location_id: r.location_id, expense_type_id: r.expense_type_id, created_by: s.id,
  });
  if (error) return back(/duplicate key/i.test(error.message) ? "duplicate" : error.message);
  await audit(s.id, "expense.paid", "recurring_expense", rid, { name: r.name, period, amount });
  revalidatePath("/purchasing/expenses");
  revalidatePath("/");
  back();
}

/** An expense that isn't on the list (a repair, a fee…): saved as a one-off payment. */
export async function addOneOffExpenseAction(form: FormData) {
  const s = await staff();
  const name = txt(form.get("name"), 120);
  if (!name) return back("name");
  const amount = num(form.get("amount"), 2);
  if (!amount) return back("amount");
  const method = String(form.get("method") ?? "bank");
  if (!(EXPENSE_METHODS as readonly string[]).includes(method)) return back("bad");
  const paidOn = day(form.get("paid_on")) ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  const acc = await payFromAccount(s, form.get("account_id"));
  if (acc === false) return back("bad_account");
  const { error } = await db().from("expense_payments").insert({
    account_id: acc,
    client_id: isId(form.get("client_id")) ? String(form.get("client_id")) : crypto.randomUUID(),
    recurring_id: null, name, period: `${paidOn.slice(0, 7)}-01`, paid_on: paidOn, amount, method,
    ref: txt(form.get("ref"), 60) || null, location_id: isId(form.get("location_id")) ? String(form.get("location_id")) : null,
    expense_type_id: isId(form.get("expense_type_id")) ? String(form.get("expense_type_id")) : null, created_by: s.id,
  });
  if (error && !/duplicate key/i.test(error.message)) return back(error.message);
  if (!error) await audit(s.id, "expense.one_off", "expense_payment", null, { name, amount });
  revalidatePath("/purchasing/expenses");
  back();
}

/** Every active employee with a monthly salary → a monthly recurring expense under their name (due on the 15th).
    Someone already added (same payee) is skipped. */
export async function addStaffSalariesAction(form: FormData) {
  const s = await staff();
  if (!s.perms.has("purchasing.expense_staff")) redirect("/forbidden?k=purchasing.expense_staff");
  const label = txt(form.get("label"), 40) || "Salary";
  const [{ data: emps }, { data: people }, { data: existing }, { data: types }] = await Promise.all([
    db().from("employees").select("profile_id, monthly_salary").eq("active", true),
    db().from("profiles").select("id, full_name, branch_id").eq("active", true),
    db().from("recurring_expenses").select("payee"),
    db().from("expense_types").select("id, name_en, name_ar").eq("active", true),
  ]);
  const taken = new Set((existing ?? []).map((r) => String(r.payee ?? "").trim().toLowerCase()).filter(Boolean));
  const salaryType = (types ?? []).find((x) => /salar|wage|payroll/i.test(x.name_en ?? "") || /رواتب|راتب|أجور/.test(x.name_ar ?? ""))?.id ?? null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  const rows = [];
  for (const e of emps ?? []) {
    const p = (people ?? []).find((x) => x.id === e.profile_id);
    const amount = Number(e.monthly_salary);
    if (!p || !(amount > 0) || taken.has(p.full_name.trim().toLowerCase())) continue;
    taken.add(p.full_name.trim().toLowerCase());
    rows.push({ name: `${label} - ${p.full_name}`.slice(0, 120), payee: p.full_name.slice(0, 120), amount: amount.toFixed(2), amount_kind: "fixed", frequency: "monthly", method: "bank",
      due_day: 15, start_on: `${today.slice(0, 7)}-01`, expense_type_id: salaryType, location_id: p.branch_id ?? null, notes: "", created_by: s.id });
  }
  if (rows.length) {
    const { error } = await db().from("recurring_expenses").insert(rows);
    if (error) return back(error.message);
    await audit(s.id, "expense.staff_salaries", "recurring_expense", null, { added: rows.length });
  }
  revalidatePath("/purchasing/expenses");
  redirect(`/purchasing/expenses?ok=staff&n=${rows.length}`);
}

/** The yearly budget of one expense group (its type, or "other"); empty = no budget. */
export async function setExpenseBudgetAction(form: FormData) {
  const s = await staff();
  if (!s.perms.has("purchasing.expense_budget")) redirect("/forbidden?k=purchasing.expense_budget");
  const year = Number(form.get("year"));
  const key = String(form.get("type_key") ?? "");
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !(key === "other" || isId(key))) return back("bad");
  const raw = String(form.get("amount") ?? "").trim();
  if (!raw) {
    await db().from("expense_budgets").delete().eq("year", year).eq("type_key", key);
  } else {
    const amount = num(raw, 2, true);
    if (amount === null) return back("amount");
    const { error } = await db().from("expense_budgets").upsert({ year, type_key: key, amount, updated_by: s.id, updated_at: new Date().toISOString() });
    if (error) return back(error.message);
  }
  await audit(s.id, "expense.budget", "expense_budget", null, { year, type: key, amount: raw || null });
  revalidatePath("/purchasing/expenses");
  back();
}
