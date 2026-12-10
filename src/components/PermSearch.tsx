"use client";
import { useState } from "react";
import { looseArabic } from "@/lib/loose-text";

/** Types into a box → hides the permission rows (and empty groups) that don't match. */
export default function PermSearch({ placeholder, noneLabel }: { placeholder: string; noneLabel: string }) {
  const [q, setQ] = useState("");
  const [none, setNone] = useState(false);
  const run = (v: string) => {
    setQ(v);
    const needle = looseArabic(v.trim());
    let shown = 0;
    document.querySelectorAll<HTMLElement>("[data-perm-group]").forEach((g) => {
      let any = 0;
      g.querySelectorAll<HTMLElement>("tr[data-perm]").forEach((tr) => {
        const hit = !needle || looseArabic(tr.dataset.perm ?? "").includes(needle);
        tr.hidden = !hit;
        if (hit) any++;
      });
      g.hidden = any === 0;
      shown += any;
    });
    setNone(shown === 0);
  };
  return (
    <div className="no-print mb-3">
      <input type="search" value={q} onChange={(e) => run(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="input max-w-md" data-testid="perm-search" />
      {none && <p className="mt-2 text-sm text-gray-500">{noneLabel}</p>}
    </div>
  );
}
