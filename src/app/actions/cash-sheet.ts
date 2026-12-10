"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canUseLocation, requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,9}(\.\d{1,2})?$/;
const FIELDS = ["cash", "card", "wallet", "transfer"] as const;
const latin = (v: FormDataEntryValue | null) => String(v ?? "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫]/g, ".").replace(/[,\s]/g, "");

/** Save the day's cash sheet (blind). A day already saved changes only with the branch's cash sheet PIN. */
export async function saveCashSheetAction(form: FormData) {
  const s = await requireStaff();
  const loc = String(form.get("loc") ?? ""), day = String(form.get("day") ?? "");
  const back = (q: string) => redirect(`/pos/cash-sheet?loc=${encodeURIComponent(loc)}&day=${encodeURIComponent(day)}&${q}`);
  if (!s.perms.has("pos.cash_sheet_entry") && !s.perms.has("pos.cash_sheet_month")) return back("err=forbidden");
  if (!UUID.test(loc) || !DAY.test(day) || !canUseLocation(s, loc)) return back("err=bad_request");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
  if (day > today) return back("err=future");
  const vals: Record<string, string> = {};
  for (const f of FIELDS) {
    const v = latin(form.get(f)) || "0";
    if (!MONEY.test(v)) return back("err=bad_value");
    vals[f] = v;
  }
  const note = String(form.get("note") ?? "").slice(0, 500);
  const { data: was } = await db().from("cash_sheet_days").select("*").eq("location_id", loc).eq("day", day).maybeSingle();
  if (!was) {
    const { error } = await db().from("cash_sheet_days").insert({ location_id: loc, day, ...vals, note, entered_by: s.id });
    if (error) return back(`err=${encodeURIComponent(error.message.slice(0, 80))}`);
    await audit(s.id, "cash_sheet.save", "location", loc, { day, ...vals });
  } else {
    // changing a saved day: the branch's cash sheet PIN (no PIN set yet: only whoever sees the month may change it)
    const { data: res } = await db().rpc("check_cash_sheet_pin", { p_location: loc, p_pin: String(form.get("pin") ?? "") });
    const r = String(res ?? "wrong");
    if (r === "no_pin" ? !s.perms.has("pos.cash_sheet_month") : r !== "ok") return back(`err=pin_${r}`);
    const { error } = await db().from("cash_sheet_days").update({ ...vals, note, changed_by: s.id, changed_at: new Date().toISOString(), changes: Number(was.changes) + 1 }).eq("location_id", loc).eq("day", day);
    if (error) return back(`err=${encodeURIComponent(error.message.slice(0, 80))}`);
    await audit(s.id, "cash_sheet.change", "location", loc, { day, from: Object.fromEntries(FIELDS.map((f) => [f, String(was[f])])), to: vals });
  }
  revalidatePath("/pos/cash-sheet");
  revalidatePath("/pos/cash-sheet/month");
  back("ok=1");
}

/** Set (or change) a branch's cash sheet PIN: 4–8 digits. */
export async function setCashSheetPinAction(form: FormData) {
  const s = await requireStaff();
  const loc = String(form.get("loc") ?? ""), month = String(form.get("month") ?? "");
  const back = (q: string) => redirect(`/pos/cash-sheet/month?loc=${encodeURIComponent(loc)}&month=${encodeURIComponent(month)}&${q}`);
  if (!s.perms.has("pos.cash_sheet_month")) return back("err=forbidden");
  if (!UUID.test(loc) || !canUseLocation(s, loc)) return back("err=bad_request");
  const pin = latin(form.get("pin"));
  if (!/^\d{4,8}$/.test(pin)) return back("err=bad_pin");
  const { error } = await db().rpc("set_cash_sheet_pin", { p_location: loc, p_pin: pin, p_user: s.id });
  if (error) return back("err=bad_pin");
  await audit(s.id, "cash_sheet.set_pin", "location", loc, {});
  back("ok=pin");
}
