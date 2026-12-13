"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import { activeFor, type Section } from "./menu";
import { openPageSearch } from "./PageSearch";

type Props = {
  sections: Section[];
  company: string;
  user: { name: string; role: string };
  locale: "ar" | "en";
  settings: { href: string; label: string } | null;
  labels: { home: string; logout: string; sections: string; more: string; back: string; pages: string; search: string };
  logout: () => Promise<void>;
};

/** Logging out: forget the Cashier page saved for offline use on this device. */
export function forgetSavedPages() {
  try { void caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("pages-")).map((k) => caches.delete(k)))); } catch { /* no Cache API */ }
}

/** Language: both choices always shown, the current one highlighted (plain links = full page load). */
export function LangToggle({ current, testPrefix = "lang" }: { current: "ar" | "en"; testPrefix?: string }) {
  const path = usePathname();
  const opt = (to: "ar" | "en", label: string) => (
    <a href={`/lang?to=${to}&next=${encodeURIComponent(path || "/")}`} lang={to} aria-current={current === to ? "true" : undefined} data-testid={`${testPrefix}-${to}`}
      className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap sm:text-sm ${current === to ? "bg-[var(--brand)] text-white" : "text-gray-700 hover:bg-gray-100"}`}>{label}</a>
  );
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-[var(--line)] p-0.5">
      {opt("en", "English")}
      {opt("ar", "العربية")}
    </div>
  );
}

/** Phones: the bottom bar shows Home, the 3 most used sections the person may open, and More. */
const BAR_ORDER = ["pos", "stock", "products", "sales", "customers", "purchasing", "staff", "marketing"];
export function barSections(sections: Section[]): Section[] {
  return [...sections].sort((a, b) => BAR_ORDER.indexOf(a.key) - BAR_ORDER.indexOf(b.key)).slice(0, 3);
}

/** Where "back" goes on a phone: the list this page belongs to, with the search it had. */
function useBackHref(path: string, parent: string) {
  const [href, setHref] = useState(parent);
  useEffect(() => {
    let url = parent;
    try {
      const s = JSON.parse(sessionStorage.getItem("nav-stack") ?? "[]") as { url: string; path: string }[];
      const hit = [...s].reverse().find((e) => e.path === parent);
      if (hit) url = hit.url;
    } catch { /* no storage: plain list */ }
    const t = setTimeout(() => setHref(url), 0);
    return () => clearTimeout(t);
  }, [path, parent]);
  return href;
}

/**
 * Top of every page. Computers: logo (Home), language, settings, log out; then the main sections;
 * then the pages of the current section as tabs. Phones: one short row (back, section name,
 * language), a button that lists the section's pages, and a bar at the bottom of the screen.
 */
export function TopNav(p: Props) {
  const path = usePathname() || "/";
  const { section, tab } = activeFor(p.sections, path);
  const [sheet, setSheet] = useState(false);
  const home = path === "/";
  const parent = tab && tab !== path ? tab : section && section.href !== path ? section.href : "/";
  const back = useBackHref(path, parent);
  const current = section?.tabs.find((x) => x.href === tab)?.label ?? section?.label ?? "";
  const bar = barSections(p.sections);
  const inBar = home || path === "/more" || bar.some((b) => b.key === section?.key);
  return (
    <>
    <header className="no-print border-b border-[var(--line)] bg-white lg:hidden" data-testid="topbar">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 lg:px-8">
        <Link href="/" aria-label={p.labels.home} className={`shrink-0 ${home ? "" : "hidden sm:block"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo.png" alt={p.company} className="h-8 w-auto sm:h-10" />
        </Link>
        {!home && (
          <Link href={back} aria-label={p.labels.back} data-testid="phone-back" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--line)] text-gray-700 sm:hidden">
            <Icon name="back" className="h-5 w-5 rtl:rotate-180" />
          </Link>
        )}
        <div data-testid="phone-section" data-section={section?.key ?? (path === "/more" ? "more" : "home")} className="min-w-0 flex-1 truncate text-lg font-bold text-gray-900 sm:hidden">
          {home ? "" : path === "/more" ? p.labels.more : section?.label ?? ""}
        </div>
        <div className="hidden flex-1 sm:block" />
        <div className="hidden min-w-0 text-end leading-tight sm:block">
          <div className="truncate text-sm font-medium text-gray-900">{p.user.name}</div>
          <div className="truncate text-xs text-gray-500">{p.user.role}</div>
        </div>
        <LangToggle current={p.locale} testPrefix="top-lang" />
        <button type="button" onClick={openPageSearch} aria-label={p.labels.search} title={p.labels.search} data-testid="top-search" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--line)] text-gray-700 hover:bg-gray-100"><Icon name="search" className="h-5 w-5" /></button>
        {p.settings && (
          <Link href={p.settings.href} aria-label={p.settings.label} title={p.settings.label} data-testid="top-settings"
            className={`hidden rounded-lg p-2 hover:bg-gray-100 sm:block ${path.startsWith(p.settings.href) ? "text-[var(--brand)]" : "text-gray-600"}`}>
            <Icon name="settings" className="h-5 w-5" />
          </Link>
        )}
        <form action={p.logout} onSubmit={forgetSavedPages} className="hidden sm:block">
          <button aria-label={p.labels.logout} title={p.labels.logout} data-testid="top-logout" className="flex items-center gap-1.5 rounded-lg p-2 text-sm text-gray-600 hover:bg-gray-100">
            <Icon name="logout" className="h-5 w-5" /><span className="hidden lg:inline">{p.labels.logout}</span>
          </button>
        </form>
      </div>

      <nav aria-label={p.labels.sections} data-testid="top-sections" className="mx-auto hidden max-w-6xl flex-wrap gap-1 px-4 pb-2 sm:flex lg:px-8">
        {p.sections.map((s) => {
          const on = section?.key === s.key;
          return (
            <Link key={s.key} href={s.href} aria-current={on ? "page" : undefined} data-section={s.key}
              className={`flex items-center gap-1 rounded-lg px-3 py-2 text-center text-sm font-medium ${on ? "bg-[var(--brand-soft)] text-[var(--brand)]" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}>
              <Icon name={s.icon} className="h-5 w-5 shrink-0" />
              <span>{s.label}</span>
            </Link>
          );
        })}
      </nav>

      {section && section.tabs.length > 1 && (
        <>
          <nav data-testid="subtabs" className="mx-auto hidden max-w-6xl flex-wrap gap-1 border-t border-[var(--line)] px-4 py-2 sm:flex lg:px-8">
            {section.tabs.map((x) => {
              const on = tab === x.href;
              return (
                <Link key={x.href} href={x.href} aria-current={on ? "page" : undefined}
                  className={`rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap ${on ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-[var(--line)] bg-white text-gray-700 hover:bg-gray-50"}`}>
                  {x.label}
                </Link>
              );
            })}
          </nav>
          <div className="px-3 pb-2 sm:hidden">
            <button type="button" data-testid="tab-picker" aria-expanded={sheet} aria-haspopup="dialog" onClick={() => setSheet(true)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 text-start text-[15px] font-semibold text-gray-900">
              <span className="truncate">{current}</span><span aria-hidden className="text-gray-500">▾</span>
            </button>
          </div>
        </>
      )}
    </header>

    {sheet && section && (
      <div className="no-print fixed inset-0 z-50 sm:hidden" role="dialog" aria-modal="true" aria-label={p.labels.pages} data-testid="tab-sheet">
        <button type="button" aria-label={p.labels.back} className="absolute inset-0 bg-black/40" onClick={() => setSheet(false)} />
        <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-3xl bg-white px-4 pt-3 pb-8 shadow-2xl">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-300" />
          <div className="mb-1 text-[17px] font-bold">{section.label}</div>
          <ul className="divide-y divide-[var(--line)]">
            {section.tabs.map((x) => {
              const on = tab === x.href;
              return (
                <li key={x.href}>
                  <Link href={x.href} onClick={() => setSheet(false)} aria-current={on ? "page" : undefined}
                    className={`flex items-center justify-between py-3.5 text-[15px] ${on ? "font-bold text-[var(--brand)]" : "text-gray-900"}`}>
                    <span>{x.label}</span><span aria-hidden>{on ? "✓" : "›"}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    )}

    <nav aria-label={p.labels.sections} data-testid="bottom-nav" className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-[var(--line)] bg-white px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:hidden">
      {[{ key: "home", label: p.labels.home, href: "/", icon: "home" as const }, ...bar, { key: "more", label: p.labels.more, href: "/more", icon: "menu" as const }].map((b) => {
        const on = b.key === "home" ? home : b.key === "more" ? path === "/more" || !inBar : section?.key === b.key;
        return (
          <Link key={b.key} href={b.href} data-section={b.key} aria-current={on ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1 text-[11px] ${on ? "font-bold text-[var(--brand)]" : "text-gray-500"}`}>
            <span className={`grid h-8 w-12 place-items-center rounded-2xl ${on ? "bg-[var(--brand-soft)]" : ""}`}><Icon name={b.icon} className="h-5 w-5" /></span>
            <span className="max-w-full truncate">{b.label}</span>
          </Link>
        );
      })}
    </nav>
    </>
  );
}
