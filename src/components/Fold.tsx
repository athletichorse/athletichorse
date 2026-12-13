"use client";
import { useEffect, useRef } from "react";

/* A card whose body folds away on phones (tap the title to open it). On tablets and computers it
   always stays open. Fields inside a folded part are still saved with the form. */
export function Fold({ title, children, open = false, testId, id, className = "" }: { title: React.ReactNode; children: React.ReactNode; open?: boolean; testId?: string; id?: string; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // the page is drawn open (so computers never flicker); phones fold the parts that start closed
    if (!open && ref.current && !(id && location.hash === `#${id}`) && window.matchMedia("(max-width: 639px)").matches) ref.current.open = false;
  }, [open, id]);
  return (
    <details ref={ref} open id={id} data-testid={testId} data-fold className={`group card overflow-hidden p-0 ${className}`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:pointer-events-none sm:cursor-default sm:pb-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 text-base font-semibold text-gray-900">{title}</span>
        <svg aria-hidden viewBox="0 0 20 20" className="h-5 w-5 shrink-0 text-gray-400 transition-transform group-open:rotate-180 sm:hidden"><path fill="currentColor" d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" /></svg>
      </summary>
      {children}
    </details>
  );
}

/* The same, without the card: a small titled part of a form that starts folded on phones. */
export function PhoneDetails({ summary, children }: { summary: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current && window.matchMedia("(max-width: 639px)").matches) ref.current.open = false;
  }, []);
  return (
    <details ref={ref} open className="group">
      <summary className="mb-2 flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-gray-700 sm:pointer-events-none sm:cursor-default [&::-webkit-details-marker]:hidden">
        {summary} <span aria-hidden className="text-gray-400 transition-transform group-open:rotate-180 sm:hidden">▾</span>
      </summary>
      {children}
    </details>
  );
}
