"use server";

import { revalidatePath } from "next/cache";
import { canUseLocation, requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

type Res = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function who(loc: string) {
  const s = await requireStaff();
  if (!s.perms.has("staff.salespeople")) return null;
  if (!UUID.test(loc) || !canUseLocation(s, loc)) return null;
  return s;
}

/** Someone goes on a break (refused when every break place is taken). */
export async function startBreakAction(loc: string, profileId: string): Promise<Res> {
  const s = await who(loc);
  if (!s) return { ok: false, error: "forbidden" };
  if (!UUID.test(profileId)) return { ok: false, error: "bad_value" };
  const { error } = await db().rpc("start_break", { p_location: loc, p_profile: profileId, p_user: s.id });
  if (error) return { ok: false, error: /no_slot/.test(error.message) ? "no_slot" : /already_out/.test(error.message) ? "already_out" : error.message };
  revalidatePath("/staff/breaks");
  return { ok: true };
}

/** Back from the break. */
export async function endBreakAction(loc: string, breakId: string): Promise<Res> {
  const s = await who(loc);
  if (!s) return { ok: false, error: "forbidden" };
  if (!UUID.test(breakId)) return { ok: false, error: "bad_value" };
  await db().from("breaks").update({ ended_at: new Date().toISOString() }).eq("id", breakId).eq("location_id", loc).is("ended_at", null);
  revalidatePath("/staff/breaks");
  return { ok: true };
}

/** Break places and length for a branch. */
export async function breakSettingsAction(loc: string, slots: number, minutes: number): Promise<Res> {
  const s = await who(loc);
  if (!s || !s.perms.has("staff.payroll_edit")) return { ok: false, error: "forbidden" };
  if (!Number.isInteger(slots) || slots < 1 || slots > 20 || !Number.isInteger(minutes) || minutes < 5 || minutes > 240) return { ok: false, error: "bad_value" };
  const { error } = await db().from("break_settings").upsert({ location_id: loc, slots, minutes, updated_by: s.id, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await audit(s.id, "breaks.settings", "location", loc, { slots, minutes });
  revalidatePath("/staff/breaks");
  return { ok: true };
}
