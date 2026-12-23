import { db } from "@/lib/supabase/admin";
import type { Staff } from "@/lib/auth";
import type { Dict, Locale } from "@/i18n";
import { payableAccounts } from "@/lib/money-accounts";

export type PayAccount = { id: string; label: string };

/** The accounts this person may pay from (empty when they may not move money or there are none). */
export async function loadPayAccounts(me: Staff, locale: Locale): Promise<PayAccount[]> {
  if (!me.perms.has("money.edit")) return [];
  const [{ data: accs }, { data: locs }] = await Promise.all([
    db().from("money_accounts").select("id, name, location_id, active").eq("active", true).order("name"),
    db().from("locations").select("id, name_en, name_ar"),
  ]);
  return payableAccounts(me, accs ?? []).map((a) => {
    const l = locs?.find((x) => x.id === a.location_id);
    return { id: a.id, label: `${a.location_id ? (locale === "ar" && l?.name_ar) || l?.name_en || "" : ""}${a.location_id ? " · " : ""}${a.name}` };
  });
}

/** "Paid from account" select for a payment form (nothing when the list is empty). */
export function PayFromAccount({ t, accounts, id, className }: { t: Dict; accounts: PayAccount[]; id: string; className?: string }) {
  if (!accounts.length) return null;
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{t.moneyAcc.payFrom}</label>
      <select id={id} name="account_id" className="input" defaultValue="" data-testid="pay-from-account">
        <option value="">{t.moneyAcc.noAccount}</option>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
    </div>
  );
}
