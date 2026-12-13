"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

export type PageEntry = { href: string; label: string; section: string };
export type SearchLabels = { search: string; noPages: string; recent: string; allPages: string; close: string };

/** Arabic typed loosely: أ/إ/آ = ا, ة = ه, ى = ي, no hamza seat, no marks; any letter case. */
export function looseText(s: string): string {
  return s.toLowerCase().replace(/[ً-ٰـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ءؤئ]/g, "").replace(/\s+/g, " ").trim();
}

/** Pages holding every word typed (any order); names starting with the first word come first. */
export function findPages(pages: PageEntry[], q: string): PageEntry[] {
  const words = looseText(q).split(" ").filter(Boolean);
  if (!words.length) return pages;
  return pages
    .map((p) => ({ p, hay: looseText(`${p.label} ${p.section}`), name: looseText(p.label) }))
    .filter((x) => words.every((w) => x.hay.includes(w)))
    .sort((a, b) => Number(b.name.startsWith(words[0])) - Number(a.name.startsWith(words[0])))
    .map((x) => x.p);
}

const RECENT = "recent-pages";
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? "[]"); } catch { return []; } };
export const OPEN_SEARCH = "open-page-search";
export const openPageSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH));

/**
 * Search pages by name and open one: Ctrl+K (⌘K on a Mac), the box in the side menu, or 🔍 on top.
 * Only the pages this person may open. Before typing, it lists the pages opened last on this device.
 */
export function PageSearch({ pages, L }: { pages: PageEntry[]; L: SearchLabels }) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const box = useRef<HTMLInputElement>(null);

  const last = useMemo(() => recent.map((h) => pages.find((p) => p.href === h)).filter((p): p is PageEntry => Boolean(p)), [recent, pages]);
  const shown = useMemo(() => (q.trim() ? findPages(pages, q) : [...last, ...pages.filter((p) => !last.includes(p))]), [q, pages, last]);
  const lastCount = q.trim() ? 0 : last.length;

  // each page opened goes to the top of "opened last" (this device, the last 6)
  useEffect(() => {
    if (!pages.some((p) => p.href === path)) return;
    try { localStorage.setItem(RECENT, JSON.stringify([path, ...readRecent().filter((h) => h !== path)].slice(0, 6))); } catch { /* not kept */ }
  }, [path, pages]);

  useEffect(() => {
    const show = () => { setRecent(readRecent()); setOpen(true); };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); show(); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH, show);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener(OPEN_SEARCH, show); };
  }, []);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);

  const close = () => { setOpen(false); setQ(""); setAt(0); };
  const go = (p: PageEntry) => { close(); router.push(p.href); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" && shown[at]) { e.preventDefault(); go(shown[at]); }
    else if (e.key === "Escape") close();
  };
  const row = (p: PageEntry, i: number) => (
    <li key={p.href} role="option" aria-selected={i === at}>
      <button type="button" onMouseEnter={() => setAt(i)} onClick={() => go(p)}
        className={`flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-start text-sm ${i === at ? "bg-[var(--brand-soft)] text-[var(--brand)]" : "text-gray-800 hover:bg-gray-50"}`}>
        <span className="font-medium">{p.label}</span><span className="shrink-0 text-xs text-gray-500">{p.section}</span>
      </button>
    </li>
  );
  if (!open) return null;
  return createPortal(
    <div className="no-print fixed inset-0 z-[100] flex items-start justify-center bg-black/50 p-3 pt-[10vh]" onMouseDown={close}>
      <div role="dialog" aria-modal="true" aria-label={L.search} data-testid="page-search" className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-[var(--line)] p-3">
          <input ref={box} type="search" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={keys}
            placeholder={L.search} aria-label={L.search} autoComplete="off" data-testid="page-search-box" className="input h-11 min-w-0 flex-1 text-base" />
          <button type="button" onClick={close} className="shrink-0 px-2 text-sm font-medium text-[var(--brand)]">{L.close}</button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {shown.length === 0 ? <p className="px-4 py-5 text-sm text-gray-500">{L.noPages}</p> : (
            <ul role="listbox" className="py-1" data-testid="page-search-results">
              {lastCount > 0 && <li className="px-4 pt-2 text-xs font-semibold text-gray-500">{L.recent}</li>}
              {shown.slice(0, lastCount).map(row)}
              {lastCount > 0 && <li className="mt-1 border-t border-[var(--line)] px-4 pt-2 text-xs font-semibold text-gray-500">{L.allPages}</li>}
              {shown.slice(lastCount).map((p, i) => row(p, i + lastCount))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
