"use client";
import Link from "next/link";
import { useState } from "react";

/* Phones only: one round button above the bottom bar for the page's main job.
   One action → it opens straight away; several → a short list pops up above it. */
export function Fab({ actions, label }: { actions: { href: string; label: string }[]; label: string }) {
  const [open, setOpen] = useState(false);
  if (!actions.length) return null;
  const btn = "flex h-14 items-center gap-2 rounded-full bg-[var(--brand)] px-5 text-base font-semibold text-white shadow-lg active:scale-95";
  return (
    <div className="no-print fixed end-4 bottom-24 z-30 flex flex-col items-end gap-2 sm:hidden" data-testid="fab">
      {open && actions.length > 1 && (
        <div className="mb-1 w-56 overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-xl" data-testid="fab-menu">
          {actions.map((a) => (
            <Link key={a.href} href={a.href} className="block border-b border-[var(--line)] px-4 py-3 text-sm font-medium text-gray-800 last:border-0 active:bg-gray-50">{a.label}</Link>
          ))}
        </div>
      )}
      {actions.length === 1 ? (
        <Link href={actions[0].href} className={btn}><span aria-hidden className="text-xl leading-none">+</span>{actions[0].label}</Link>
      ) : (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={btn}><span aria-hidden className="text-xl leading-none">{open ? "×" : "+"}</span>{label}</button>
      )}
    </div>
  );
}
