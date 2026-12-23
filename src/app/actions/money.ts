"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff, type Staff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { num } from "@/lib/purchasing";
import { MONEY_KINDS, canSeeAccount } from "@/lib/money-accounts";

const isId = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null);
const txt = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
const back = (path: string, err?: string, ok = "1") => redirect(`${path}?${err ? `err=${encodeURIComponent(err)}` : `ok=${ok}`}`);

async function editor(): Promise<Staff> {
  const s = await requireStaff();
  if (!s.perms.has("money.edit")) redirect("/forbidden?k=money.edit");
  return s;
}
async function account(s: Staff, id: unknown) {
  if (!isId(id)) return null;
  const { data } = await db().from("money_accounts").select("id, name, location_id, active").eq("id", String(id)).maybeSingle();
  return data && canSeeAccount(s, data.location_id) ? data : null;
}
/** Signed money with up to 2 decimals (the opening balance may be below zero). */
const signed = (v: unknown) => { const s = String(v ?? "").trim(); const neg = /^[-−]/.test(s); const n = num(s.replace(/^[-−]/, "") || "0", 2, true); return n === null ? null : neg && Number(n) ? `-${n}` : n; };

/** A new account (cash box, bank, wallet) for a branch or for the company, with its opening balance. */
export async function saveMoneyAccountAction(form: FormData) {
  const s = await editor();
  const id = form.get("id");
  const path = isId(id) ? `/purchasing/accounts/${id}` : "/purchasing/accounts";
  const name = txt(form.get("name"), 80);
  if (!name) return back(path, "name");
  const kind = String(form.get("kind") ?? "cash");
  if (!(MONEY_KINDS as readonly string[]).includes(kind)) return back(path, "bad");
  const loc = isId(form.get("location_id")) ? String(form.get("location_id")) : null;
  if (!canSeeAccount(s, loc)) return back(path, "forbidden");
  const opening = signed(form.get("opening_balance"));
  if (opening === null) return back(path, "amount");
  const row = { name, kind, location_id: loc, opening_balance: opening, opening_on: day(form.get("opening_on")) ?? today() };
  if (isId(id)) {
    const a = await account(s, id);
    if (!a) return back("/purchasing/accounts", "not_found");
    const { error } = await db().from("money_accounts").update({ ...row, active: form.get("has_active") ? form.get("active") === "on" : a.active }).eq("id", a.id);
    if (error) return back(path, error.message);
    await audit(s.id, "money.account_update", "money_account", a.id, { name, opening });
  } else {
    const { data, error } = await db().from("money_accounts").insert({ ...row, created_by: s.id }).select("id").single();
    if (error) return back(path, error.message);
    await audit(s.id, "money.account_create", "money_account", data.id, { name, kind, opening });
  }
  revalidatePath("/purchasing/accounts");
  back(path);
}

/** Money put into an account or taken out by hand (a deposit, a withdrawal, bank fees…). */
export async function moneyMoveAction(form: FormData) {
  const s = await editor();
  const from = String(form.get("back") ?? "") === "list" ? "/purchasing/accounts" : null;
  const a = await account(s, form.get("account_id"));
  const path = from ?? (a ? `/purchasing/accounts/${a.id}` : "/purchasing/accounts");
  if (!a || !a.active) return back(path, "bad_account");
  const dir = String(form.get("dir") ?? "in");
  if (dir !== "in" && dir !== "out") return back(path, "bad");
  const amount = num(form.get("amount"), 2);
  if (!amount) return back(path, "amount");
  const note = txt(form.get("note"), 300);
  if (!note) return back(path, "note");
  const { error } = await db().from("money_moves").insert({
    client_id: isId(form.get("client_id")) ? String(form.get("client_id")) : crypto.randomUUID(),
    account_id: a.id, moved_on: day(form.get("moved_on")) ?? today(), amount: dir === "in" ? amount : `-${amount}`, kind: dir, note, created_by: s.id,
  });
  if (error && !/duplicate key/i.test(error.message)) return back(path, error.message);
  if (!error) await audit(s.id, `money.${dir}`, "money_account", a.id, { amount, note });
  revalidatePath("/purchasing/accounts");
  back(path);
}

/** Move money from one account to another (e.g. the branch cash to the bank). */
export async function moneyTransferAction(form: FormData) {
  const s = await editor();
  const path = "/purchasing/accounts";
  const a = await account(s, form.get("from_id"));
  const b = await account(s, form.get("to_id"));
  if (!a || !b || !a.active || !b.active) return back(path, "bad_account");
  if (a.id === b.id) return back(path, "same_account");
  const amount = num(form.get("amount"), 2);
  if (!amount) return back(path, "amount");
  const { data, error } = await db().rpc("money_transfer", {
    p: { client_id: isId(form.get("client_id")) ? String(form.get("client_id")) : crypto.randomUUID(), from_id: a.id, to_id: b.id, amount, moved_on: day(form.get("moved_on")) ?? today(), note: txt(form.get("note"), 300), user_id: s.id },
  });
  if (error) return back(path, /same_account|bad_account|bad_amount/.exec(error.message)?.[0] ?? error.message);
  if (!(data as { duplicate?: boolean })?.duplicate) await audit(s.id, "money.transfer", "money_account", a.id, { to: b.id, amount });
  revalidatePath("/purchasing/accounts");
  back(path, undefined, "transfer");
}
