import "server-only";
import { db } from "@/lib/supabase/admin";
import { canSeeAccount } from "@/lib/money-accounts";
import type { Staff } from "@/lib/auth";

/** "Paid from account" on a payment form: null = not from an account; false = not allowed / not an account in use. */
export async function payFromAccount(s: Staff, v: FormDataEntryValue | null): Promise<string | null | false> {
  const id = String(v ?? "");
  if (!id) return null;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !s.perms.has("money.edit")) return false;
  const { data } = await db().from("money_accounts").select("id, location_id, active").eq("id", id).maybeSingle();
  return data && data.active && canSeeAccount(s, data.location_id) ? data.id : false;
}
