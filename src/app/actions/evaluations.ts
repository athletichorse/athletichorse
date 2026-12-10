"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canUseLocation, requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace("٫", ".").replace(/,/g, "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

/** Save a branch's month: targets (owner's switch) and ratings out of 100 (managers of that branch). */
export async function saveEvaluationsAction(form: FormData) {
  const me = await requireStaff();
  const canRate = me.perms.has("staff.evaluations"), canTarget = me.perms.has("staff.evaluation_targets");
  const loc = String(form.get("loc") ?? ""), month = String(form.get("month") ?? "");
  const back = (q: string) => redirect(`/staff/evaluations?loc=${encodeURIComponent(loc)}&month=${encodeURIComponent(month)}&${q}`);
  if (!canRate && !canTarget) return back("err=forbidden");
  if (!/^\d{4}-\d{2}$/.test(month) || !/^[0-9a-f-]{36}$/i.test(loc) || !canUseLocation(me, loc)) return back("err=bad_request");
  const { data: people } = await db().from("profiles").select("id").eq("branch_id", loc);
  const ids = new Set((people ?? []).map((p) => p.id));
  const { data: existing } = await db().from("staff_evaluations").select("profile_id, target, rating, note, target_by, rated_by").eq("month", `${month}-01`);
  const old = new Map((existing ?? []).map((e) => [e.profile_id, e]));
  const rows = [];
  for (const id of ids) {
    if (!form.has(`r:${id}`) && !form.has(`t:${id}`)) continue;
    const prev = old.get(id);
    const target = canTarget ? num(form.get(`t:${id}`)) : prev?.target ?? null;
    const rating = canRate ? num(form.get(`r:${id}`)) : prev?.rating ?? null;
    if (Number.isNaN(target) || Number.isNaN(rating) || (rating !== null && rating > 100)) return back("err=bad_number");
    const note = canRate ? String(form.get(`n:${id}`) ?? "").trim().slice(0, 300) : prev?.note ?? "";
    rows.push({ month: `${month}-01`, profile_id: id, target, rating: rating === null ? null : Math.round(rating), note,
      target_by: canTarget ? me.id : prev?.target_by ?? null, rated_by: canRate ? me.id : prev?.rated_by ?? null, updated_at: new Date().toISOString() });
  }
  if (rows.length) {
    const { error } = await db().from("staff_evaluations").upsert(rows, { onConflict: "month,profile_id" });
    if (error) return back(`err=${encodeURIComponent(error.message)}`);
  }
  await audit(me.id, "evaluation.save", "location", loc, { month, people: rows.length });
  revalidatePath("/staff/evaluations");
  back("ok=1");
}
