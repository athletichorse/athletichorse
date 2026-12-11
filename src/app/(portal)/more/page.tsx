import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { buildSections } from "@/components/menu";
import { Icon } from "@/components/icons";
import { TILL_ROLES } from "@/lib/permissions";
import { logoutAction } from "@/app/actions/auth";

export const dynamic = "force-dynamic";

/** Phones: every section the person may open, then settings, language and log out. */
export default async function MorePage() {
  const s = await requireStaff();
  const { t, locale } = await getDict();
  const sections = buildSections(t, s.perms, s.role);
  const settings = s.perms.has("settings.edit") && !TILL_ROLES.includes(s.role);
  const row = "flex items-center justify-between gap-3 px-4 py-3.5 text-[15px]";
  return (
    <div className="space-y-5">
      <h1 className="hidden text-2xl font-semibold tracking-tight text-gray-900 sm:block">{t.nav.more}</h1>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4" data-testid="more-sections">
        {sections.map((x) => (
          <Link key={x.key} href={x.href} data-section={x.key}
            className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--line)] bg-white px-1 py-4 text-center text-[13px] font-semibold text-gray-900 active:bg-gray-50">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]"><Icon name={x.icon} className="h-5 w-5" /></span>
            <span className="max-w-full truncate">{x.label}</span>
          </Link>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
        <h2 className="px-4 pt-3 text-xs font-semibold text-gray-500">{t.nav.account}</h2>
        <div className={`${row} border-b border-[var(--line)]`}>
          <span className="min-w-0"><span className="block truncate font-medium">{s.fullName}</span><span className="block text-xs text-gray-500">{t.roles[s.role]}</span></span>
        </div>
        <div className={`${row} border-b border-[var(--line)]`}>
          <span>{t.nav.language}</span>
          <span className="flex gap-1">
            {(["ar", "en"] as const).map((l) => (
              <a key={l} href={`/lang?to=${l}&next=%2Fmore`} lang={l} aria-current={locale === l ? "true" : undefined}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${locale === l ? "bg-[var(--brand)] text-white" : "border border-[var(--line)] text-gray-700"}`}>{l === "ar" ? "العربية" : "English"}</a>
            ))}
          </span>
        </div>
        {settings && (
          <Link href="/company" className={`${row} border-b border-[var(--line)]`}>
            <span className="flex items-center gap-2"><Icon name="settings" className="h-5 w-5 text-gray-500" />{t.nav.company}</span><span aria-hidden className="rtl:rotate-180">›</span>
          </Link>
        )}
        <form action={logoutAction}>
          <button data-testid="more-logout" className={`${row} w-full text-red-700`}>
            <span className="flex items-center gap-2"><Icon name="logout" className="h-5 w-5" />{t.logout}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
