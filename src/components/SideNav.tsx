"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import { activeFor, type Section } from "./menu";
import { LangToggle, forgetSavedPages } from "./TopNav";
import { openPageSearch } from "./PageSearch";
import { ZoomControl } from "./ZoomControl";

export type SideLabels = { home: string; logout: string; sections: string; search: string; sideOpen: string; sideClose: string; zoom: string; zoomIn: string; zoomOut: string; zoomReset: string };

/**
 * Computers (wide screens): the menu sits on the side (the right in Arabic) — every section with its
 * pages, the open one unfolded. A button shrinks it to icons only (kept on this computer).
 * Under it: who is signed in, page size, language, settings, log out.
 */
export function SideNav(p: { sections: Section[]; company: string; user: { name: string; role: string }; locale: "ar" | "en"; settings: { href: string; label: string } | null; labels: SideLabels; logout: () => Promise<void>; initialMini: boolean; zoom: number }) {
  const path = usePathname() || "/";
  const { section, tab } = activeFor(p.sections, path);
  const [mini, setMini] = useState(p.initialMini);
  const [open, setOpen] = useState<string[]>(section ? [section.key] : []);
  // opening another section unfolds it (the ones unfolded by hand stay open)
  useEffect(() => {
    if (!section) return;
    const id = setTimeout(() => setOpen((o) => (o.includes(section.key) ? o : [...o, section.key])), 0);
    return () => clearTimeout(id);
  }, [section]);
  const toggle = () => {
    const next = !mini;
    setMini(next);
    document.cookie = `side=${next ? "mini" : "full"}; path=/; max-age=31536000; samesite=lax`;
  };
  const L = p.labels;
  const item = (on: boolean) => `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium ${on ? "bg-[var(--brand-soft)] text-[var(--brand)]" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`;
  return (
    <aside data-testid="side" data-mini={mini ? "1" : "0"} className={`no-print hidden shrink-0 border-e border-[var(--line)] bg-white lg:block ${mini ? "w-[4.5rem]" : "w-64"}`}>
      <div className="sticky top-0 flex h-screen flex-col gap-3 p-3">
        <div className={`flex items-center gap-2 ${mini ? "flex-col" : "justify-between"}`}>
          <Link href="/" aria-label={L.home} className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo.png" alt={p.company} className={mini ? "h-8 w-auto" : "h-10 w-auto"} />
          </Link>
          <button type="button" onClick={toggle} data-testid="side-toggle" aria-label={mini ? L.sideOpen : L.sideClose} title={mini ? L.sideOpen : L.sideClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900">
            <svg aria-hidden viewBox="0 0 24 24" className={`h-5 w-5 ${mini ? "ltr:rotate-180" : "rtl:rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16v16H4zM9 4v16M16 10l-2 2 2 2" /></svg>
          </button>
        </div>

        <button type="button" onClick={openPageSearch} data-testid="side-search" aria-label={L.search} title={`${L.search} (Ctrl+K)`}
          className={`flex h-10 w-full items-center gap-2 rounded-lg border border-[var(--line)] bg-gray-50 text-sm text-gray-500 hover:border-[var(--brand)] ${mini ? "justify-center" : "px-3"}`}>
          <Icon name="search" className="h-5 w-5 shrink-0" />
          {!mini && <><span className="min-w-0 flex-1 text-start">{L.search}</span><kbd className="font-mono text-[11px]" dir="ltr">Ctrl K</kbd></>}
        </button>

        <nav aria-label={L.sections} data-testid="sections" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          <Link href="/" title={mini ? L.home : undefined} aria-current={path === "/" ? "page" : undefined} className={`${item(path === "/")} ${mini ? "justify-center" : ""}`}>
            <Icon name="home" className="h-5 w-5 shrink-0" />{!mini && <span>{L.home}</span>}
          </Link>
          {p.sections.map((s) => {
            const on = section?.key === s.key;
            const unfolded = !mini && open.includes(s.key) && s.tabs.length > 1;
            return (
              <div key={s.key}>
                <div className="flex items-center">
                  <Link href={s.href} data-section={s.key} title={mini ? s.label : undefined} aria-current={on ? "page" : undefined} className={`${item(on)} min-w-0 flex-1 ${mini ? "justify-center" : ""}`}>
                    <Icon name={s.icon} className="h-5 w-5 shrink-0" />{!mini && <span className="min-w-0">{s.label}</span>}
                  </Link>
                  {!mini && s.tabs.length > 1 && (
                    <button type="button" aria-expanded={unfolded} aria-label={s.label} data-testid={`side-fold-${s.key}`}
                      onClick={() => setOpen((o) => (o.includes(s.key) ? o.filter((x) => x !== s.key) : [...o, s.key]))}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                      <svg aria-hidden viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${unfolded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
                    </button>
                  )}
                </div>
                {unfolded && (
                  <div className="space-y-0.5 py-0.5" data-testid={`side-pages-${s.key}`}>
                    {s.tabs.map((x) => (
                      <Link key={x.href} href={x.href} aria-current={on && tab === x.href ? "page" : undefined}
                        className={`ms-7 block rounded-lg px-2.5 py-1.5 text-[13px] ${on && tab === x.href ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand)]" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}>
                        {x.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className={`space-y-2 border-t border-[var(--line)] pt-3 text-sm ${mini ? "flex flex-col items-center" : ""}`}>
          {!mini && (
            <div className="px-1 leading-tight">
              <div className="font-medium text-gray-900">{p.user.name}</div>
              <div className="text-xs text-gray-500">{p.user.role}</div>
            </div>
          )}
          {!mini && (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs text-gray-500">{L.zoom}</span>
              <ZoomControl initial={p.zoom} L={{ zoom: L.zoom, zoomIn: L.zoomIn, zoomOut: L.zoomOut, zoomReset: L.zoomReset }} />
            </div>
          )}
          {!mini && <LangToggle current={p.locale} />}
          <div className={`flex items-center gap-1 ${mini ? "flex-col" : ""}`}>
            {p.settings && (
              <Link href={p.settings.href} aria-label={p.settings.label} title={p.settings.label} data-testid="settings"
                className={`rounded-lg p-2 hover:bg-gray-100 ${path.startsWith(p.settings.href) ? "text-[var(--brand)]" : "text-gray-600"}`}>
                <Icon name="settings" className="h-5 w-5" />
              </Link>
            )}
            <form action={p.logout} onSubmit={forgetSavedPages} className={mini ? "" : "flex-1"}>
              <button aria-label={L.logout} title={L.logout} data-testid="logout" className="flex w-full items-center gap-2 rounded-lg p-2 text-gray-600 hover:bg-gray-100">
                <Icon name="logout" className="h-5 w-5 shrink-0" />{!mini && <span>{L.logout}</span>}
              </button>
            </form>
          </div>
        </div>
      </div>
    </aside>
  );
}
