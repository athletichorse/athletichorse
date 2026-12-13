"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { activeFor, type Section } from "./menu";

/** Computers: where this page sits — section › page (› the page's own title inside one, an invoice say). */
export function Breadcrumb({ sections, label }: { sections: Section[]; label: string }) {
  const path = usePathname() || "/";
  const search = useSearchParams();
  const { section, tab } = activeFor(sections, path);
  const [title, setTitle] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setTitle(document.querySelector("main h1")?.textContent?.trim() || null), 50);
    return () => clearTimeout(id);
  }, [path, search]);
  if (!section) return null;
  const page = section.tabs.find((x) => x.href === tab);
  const parts: { href: string | null; label: string }[] = [{ href: section.href, label: section.label }];
  if (page && page.label !== section.label) parts.push({ href: page.href, label: page.label });
  if (path !== (page?.href ?? section.href) && title && !parts.some((x) => x.label === title)) parts.push({ href: null, label: title });
  if (parts.length < 2) return null;
  return (
    <nav aria-label={label} data-testid="breadcrumb" className="no-print mb-3 hidden flex-wrap items-center gap-1.5 text-sm text-gray-500 lg:flex">
      {parts.map((x, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <svg aria-hidden viewBox="0 0 24 24" className="h-3.5 w-3.5 ltr:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m15 6-6 6 6 6" /></svg>}
          {x.href && i < parts.length - 1 ? <Link href={x.href} className="hover:text-[var(--brand)] hover:underline">{x.label}</Link> : <span className="font-medium text-gray-900">{x.label}</span>}
        </span>
      ))}
    </nav>
  );
}
