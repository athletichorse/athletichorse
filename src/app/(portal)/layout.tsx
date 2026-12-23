import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/product-import";
import { TopNav } from "@/components/TopNav";
import { ShowMessage } from "@/components/ShowMessage";
import { OfflineStockSender } from "@/components/OfflineStockSender";
import { buildSections } from "@/components/menu";
import { TILL_ROLES } from "@/lib/permissions";
import { logoutAction } from "@/app/actions/auth";
import { ReloadOnStaleVersion } from "@/components/ReloadOnStaleVersion";
import { ReturnAfterSave } from "@/components/ReturnAfterSave";
import { UnsavedGuard } from "@/components/UnsavedGuard";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { SideNav } from "@/components/SideNav";
import { PageSearch, type PageEntry } from "@/components/PageSearch";
import { TableTools } from "@/components/TableTools";
import { Breadcrumb } from "@/components/Breadcrumb";
import { readZoom } from "@/lib/zoom";
import { isLocalCopy } from "@/lib/local";
import { LocalBar } from "@/components/LocalBar";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const { t, locale } = await getDict();
  const { data: c } = await db().from("company").select("legal_name_ar, legal_name_en, vat_number, cr_number, logo_url").eq("id", 1).maybeSingle();
  const raw = (locale === "ar" ? c?.legal_name_ar : c?.legal_name_en) || c?.legal_name_en || "";
  const company = !raw || raw.startsWith("[") ? (locale === "ar" ? BRAND.ar : BRAND.en) : raw;
  const sections = buildSections(t, staff.perms, staff.role);
  const settings = staff.perms.has("settings.edit") && !TILL_ROLES.includes(staff.role) ? { href: "/company", label: t.nav.company } : null;
  const jar = await cookies();
  const N = t.nav;
  // every page this person may open, for the page search
  const pages: PageEntry[] = [{ href: "/", label: t.menu.home, section: t.menu.home }];
  for (const s of sections) for (const x of s.tabs) if (!pages.some((e) => e.href === x.href)) pages.push({ href: x.href, label: x.label, section: s.label });
  if (settings) pages.push({ href: settings.href, label: settings.label, section: settings.label });
  pages.push({ href: "/more", label: N.more, section: N.more });
  const local = isLocalCopy();
  if (local && staff.perms.has("local.settings")) pages.push({ href: "/local", label: t.local.settingsTitle, section: t.local.settingsTitle });
  return (
    <div className="min-h-screen lg:flex">
      <ReloadOnStaleVersion />
      <SideNav sections={sections} company={company} user={{ name: staff.fullName, role: t.roles[staff.role] }} locale={locale} settings={settings} logout={logoutAction}
        initialMini={jar.get("side")?.value === "mini"} zoom={readZoom(jar.get("zoom")?.value)}
        labels={{ home: t.menu.home, logout: t.logout, sections: N.main, search: N.search, sideOpen: N.sideOpen, sideClose: N.sideClose, zoom: N.zoom, zoomIn: N.zoomIn, zoomOut: N.zoomOut, zoomReset: N.zoomReset }} />
      <PageSearch pages={pages} L={{ search: N.search, noPages: N.noPages, recent: N.recent, allPages: N.allPages, close: N.close }} />
      <div className="min-w-0 flex-1">
      <TopNav
        sections={sections}
        company={company}
        user={{ name: staff.fullName, role: t.roles[staff.role] }}
        locale={locale}
        settings={settings}
        labels={{ home: t.menu.home, logout: t.logout, sections: t.nav.main, more: t.nav.more, back: t.nav.back, pages: t.nav.pages, search: N.search }}
        logout={logoutAction}
      />
        {local && <LocalBar t={t} locale={locale} canSettings={staff.perms.has("local.settings")} />}
        <main className="mx-auto max-w-6xl px-4 pt-4 pb-44 sm:py-6 lg:px-8 lg:py-6">
          <Suspense fallback={null}><Breadcrumb sections={sections} label={N.where} /></Suspense>
          {/* A4 / PDF: logo and company on every printed page (not on the 80 mm receipt) */}
          <header className="print-header mb-4 items-center justify-between border-b border-black pb-2 text-[11px] text-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c?.logo_url && /^https:\/\//.test(c.logo_url) ? c.logo_url : "/brand/logo.png"} alt="" className="h-12 w-auto" />
            <div className="text-end leading-snug">
              <div className="font-semibold">{c?.legal_name_ar || BRAND.ar} · <span dir="ltr">{c?.legal_name_en || BRAND.en}</span></div>
              {(c?.vat_number || c?.cr_number) && <div dir="ltr">{c?.vat_number ? `VAT ${c.vat_number}` : ""}{c?.vat_number && c?.cr_number ? " · " : ""}{c?.cr_number ? `CR ${c.cr_number}` : ""}</div>}
            </div>
          </header>
          {children}
          <ShowMessage />
          <Suspense fallback={null}><ReturnAfterSave saved={t.saved} /><UnsavedGuard L={t.unsaved} /></Suspense>
          {staff.perms.has("tables.sort_resize") && <TableTools sortLabel={t.tableTools.sort} resizeLabel={t.tableTools.resize} />}
          <OfflineStockSender />
        </main>
      </div>
    </div>
  );
}
