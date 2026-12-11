"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * After saving, go back to where you came from. The portal keeps a short list of the pages
 * visited in this tab (with how far each was scrolled). When a form saves on a page that was
 * opened from its list (e.g. /products?q=rope → /products/123), and the save came back fine
 * (only ?ok=…, no error, no #section to stay on), the list opens again with the same search and
 * scroll position, and "Saved" shows for a moment.
 */
type Entry = { url: string; path: string; y: number };
const STACK = "nav-stack", SUBMIT = "nav-submit", RESTORE = "nav-restore", FLASH = "nav-flash";

function read<T>(k: string, d: T): T {
  try { const v = sessionStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
}
function write(k: string, v: unknown) {
  try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off: just stay */ }
}
/** "/products" is the list of "/products/123"; "/sales" of "/sales/orders/9". */
const isParent = (parent: string, child: string) => parent !== child && child.startsWith(parent === "/" ? "/\u0000" : `${parent}/`);

export function ReturnAfterSave({ saved }: { saved: string }) {
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams();
  const [flash, setFlash] = useState(false);

  // remember the form that was just sent (where, and when)
  useEffect(() => {
    const onSubmit = (e: Event) => {
      const f = e.target as HTMLFormElement | null;
      // plain search/filter forms (GET) do not save anything
      if (!f || f.getAttribute("method")?.toLowerCase() === "get" || (typeof f.getAttribute("action") === "string" && f.getAttribute("action")!.startsWith("/"))) return;
      if (f.hasAttribute("data-stay")) return write(SUBMIT, null);
      write(SUBMIT, { path: location.pathname, at: Date.now() });
    };
    let t = 0;
    const onScroll = () => {
      cancelAnimationFrame(t);
      t = requestAnimationFrame(() => {
        const s = read<Entry[]>(STACK, []);
        if (s.length && s[s.length - 1].path === location.pathname) { s[s.length - 1].y = Math.round(window.scrollY); write(STACK, s); }
      });
    };
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { document.removeEventListener("submit", onSubmit, true); window.removeEventListener("scroll", onScroll); };
  }, []);

  // every page change: keep the list of pages, and go back after a good save
  useEffect(() => {
    const q = search.toString();
    const url = q ? `${path}?${q}` : path;
    const s = read<Entry[]>(STACK, []);
    const top = s[s.length - 1];

    // "save and go" from the unsaved-changes question decides where to go instead
    let sent = read<{ path: string; at: number } | null>(SUBMIT, null);
    if (read<unknown>("guard-next", null)) { write(SUBMIT, null); sent = null; }
    const keys = [...search.keys()];
    const good = search.has("ok") && keys.every((k) => k === "ok" || k === "n") && !location.hash;
    const prev = top?.path === path ? s[s.length - 2] : top;
    if (sent && sent.path === path && Date.now() - sent.at < 60_000 && good && prev && isParent(prev.path, path)) {
      write(SUBMIT, null);
      // drop this page; the list page becomes the last one again
      const back = top?.path === path ? s.slice(0, -1) : s;
      write(STACK, back);
      write(RESTORE, { url: prev.url, y: prev.y });
      write(FLASH, Date.now());
      router.replace(prev.url, { scroll: false });
      return;
    }
    if (sent && sent.path !== path) write(SUBMIT, null);

    if (top?.path === path) s[s.length - 1] = { ...top, url };
    else if (s.length > 1 && s[s.length - 2].url === url) s.pop();
    else s.push({ url, path, y: 0 });
    write(STACK, s.slice(-30));

    // back on the list: same scroll position, and "Saved" for a moment
    const r = read<{ url: string; y: number } | null>(RESTORE, null);
    if (r && r.url === url) {
      write(RESTORE, null);
      let tries = 0;
      const go = () => { window.scrollTo(0, r.y); if (Math.abs(window.scrollY - r.y) > 2 && ++tries < 20) setTimeout(go, 50); };
      requestAnimationFrame(go);
    }
    const f = read<number | null>(FLASH, null);
    if (f && Date.now() - f < 10_000) {
      write(FLASH, null);
      const on = setTimeout(() => setFlash(true), 0);
      const off = setTimeout(() => setFlash(false), 3500);
      return () => { clearTimeout(on); clearTimeout(off); };
    }
  }, [path, search, router]);

  if (!flash) return null;
  return (
    <div role="status" data-testid="saved-toast" className="no-print fixed inset-x-0 top-4 z-50 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900 shadow-lg">
      ✓ {saved}
    </div>
  );
}
