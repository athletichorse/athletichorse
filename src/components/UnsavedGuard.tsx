"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Before leaving a page with changes that were not saved, ask: save, don't save, or stay.
 * Watches the forms that save (not search/filter forms). Typing in a form takes a snapshot of it
 * first; the form counts as changed while it differs from that snapshot. Saving (sending the form)
 * clears it. Menu and link clicks wait for an answer; closing or reloading the tab gets the
 * browser's own question.
 */
type Labels = { title: string; body: string; save: string; discard: string; stay: string };
export const GUARD_NEXT = "guard-next";

const isSaveForm = (f: HTMLFormElement) =>
  !f.hasAttribute("data-no-guard") &&
  (f.hasAttribute("data-guard") || f.getAttribute("method")?.toLowerCase() === "post" || /^javascript:/i.test(f.getAttribute("action") ?? "") || !!f.querySelector('input[name^="$ACTION"]'));

function snapshot(f: HTMLFormElement): string {
  const out: string[] = [];
  for (const el of Array.from(f.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
    if (!el.name || el.name.startsWith("$ACTION") || el.disabled) continue;
    if (el instanceof HTMLInputElement && (el.type === "file" || el.type === "submit" || el.type === "button" || el.type === "hidden")) continue;
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) out.push(`${el.name}=${el.checked ? el.value : ""}`);
    else if (el instanceof HTMLSelectElement && el.multiple) out.push(`${el.name}=${Array.from(el.selectedOptions).map((o) => o.value).join(",")}`);
    else out.push(`${el.name}=${el.value}`);
  }
  return out.join("\u0001");
}

export function UnsavedGuard({ L }: { L: Labels }) {
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams().toString();
  const snaps = useRef(new Map<HTMLFormElement, string>());
  const [ask, setAsk] = useState<{ href: string } | null>(null);

  const changed = () => {
    for (const [f, s] of snaps.current) {
      if (!f.isConnected) { snaps.current.delete(f); continue; }
      if (snapshot(f) !== s) return f;
    }
    return null;
  };

  // a new page starts clean; after "save and go", continue to where you were going
  useEffect(() => {
    snaps.current.clear();
    let next: { href: string; from: string; at: number } | null = null;
    try { next = JSON.parse(sessionStorage.getItem(GUARD_NEXT) ?? "null"); } catch { /* ignore */ }
    if (!next) return;
    const n = next;
    // a moment later, so "back after saving" sees that this save has its own destination
    const tm = setTimeout(() => {
      try { sessionStorage.removeItem(GUARD_NEXT); } catch { /* ignore */ }
      const failed = new URLSearchParams(location.search).has("err");
      if (!failed && Date.now() - n.at < 60_000) router.push(n.href);
    }, 0);
    return () => clearTimeout(tm);
  }, [path, search, router]);

  useEffect(() => {
    const form = (t: EventTarget | null) => (t instanceof Element ? t.closest("form") : null);
    const onFocus = (e: Event) => {
      const f = form(e.target);
      if (f && isSaveForm(f) && !snaps.current.has(f)) snaps.current.set(f, snapshot(f));
    };
    const onSubmit = (e: Event) => { const f = e.target as HTMLFormElement; snaps.current.delete(f); };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") as HTMLAnchorElement | null : null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname && u.search === location.search) return; // same page (#section)
      if (!changed()) return;
      e.preventDefault();
      e.stopPropagation();
      setAsk({ href: u.pathname + u.search + u.hash });
    };
    // closing / reloading the tab: the browser asks (not while the automatic checks run)
    const onUnload = (e: BeforeUnloadEvent) => { if (!navigator.webdriver && changed()) { e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  if (!ask) return null;
  const go = (how: "save" | "discard" | "stay") => {
    const href = ask.href;
    setAsk(null);
    if (how === "stay") return;
    const f = changed();
    snaps.current.clear();
    if (how === "discard" || !f) { router.push(href); return; }
    try { sessionStorage.setItem(GUARD_NEXT, JSON.stringify({ href, from: location.pathname, at: Date.now() })); } catch { /* ignore */ }
    if (!f.reportValidity()) { try { sessionStorage.removeItem(GUARD_NEXT); } catch { /* ignore */ } snaps.current.set(f, ""); return; }
    const btn = f.querySelector<HTMLButtonElement>('button[type=submit], button:not([type]), input[type=submit]');
    f.requestSubmit(btn && (btn as HTMLButtonElement).form === f ? btn : undefined);
  };
  return (
    <div className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="unsaved-title" data-testid="unsaved-dialog">
      <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 shadow-xl">
        <h2 id="unsaved-title" className="text-lg font-semibold">{L.title}</h2>
        <p className="text-sm text-gray-700">{L.body}</p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <button type="button" className="btn-primary" data-testid="unsaved-save" autoFocus onClick={() => go("save")}>{L.save}</button>
          <button type="button" className="btn-ghost text-red-700" data-testid="unsaved-discard" onClick={() => go("discard")}>{L.discard}</button>
          <button type="button" className="btn-ghost" data-testid="unsaved-stay" onClick={() => go("stay")}>{L.stay}</button>
        </div>
      </div>
    </div>
  );
}
