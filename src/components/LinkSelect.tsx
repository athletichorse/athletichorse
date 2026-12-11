"use client";

import { useRouter } from "next/navigation";

/** Phones: one drop-down instead of a row of buttons; choosing opens that page. */
export function LinkSelect({ label, options, value, testId }: { label: string; options: { href: string; label: string }[]; value: string; testId?: string }) {
  const router = useRouter();
  return (
    <label className="block sm:hidden">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => router.push(e.target.value)} data-testid={testId} aria-label={label}
        className="input appearance-auto py-2.5 text-[15px] font-semibold">
        {options.map((o) => <option key={o.href} value={o.href}>{o.label}</option>)}
      </select>
    </label>
  );
}
