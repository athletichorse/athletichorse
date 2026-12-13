"use client";

import { useState } from "react";
import { ZOOM_STEPS } from "@/lib/zoom";

/** Page size: smaller / normal / bigger — the whole page, kept on this computer (cookie "zoom"). */
export function ZoomControl({ initial, L }: { initial: number; L: { zoom: string; zoomIn: string; zoomOut: string; zoomReset: string } }) {
  const [zoom, setZoom] = useState(initial);
  const go = (step: number) => {
    const i = ZOOM_STEPS.indexOf(zoom as (typeof ZOOM_STEPS)[number]);
    const next = step === 0 ? 100 : ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, (i < 0 ? ZOOM_STEPS.indexOf(100) : i) + step))];
    setZoom(next);
    document.documentElement.style.fontSize = next === 100 ? "" : `${next}%`;
    document.cookie = `zoom=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  const b = "grid h-8 w-8 place-items-center rounded-lg border border-[var(--line)] bg-white text-base font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40";
  return (
    <div className="flex items-center gap-1" role="group" aria-label={L.zoom} data-testid="zoom">
      <button type="button" className={b} onClick={() => go(-1)} disabled={zoom <= ZOOM_STEPS[0]} aria-label={L.zoomOut} title={L.zoomOut} data-testid="zoom-out">−</button>
      <button type="button" onClick={() => go(0)} className="min-w-11 text-center text-xs font-semibold text-gray-700 hover:text-[var(--brand)]" aria-label={L.zoomReset} title={L.zoomReset} data-testid="zoom-reset" dir="ltr">{zoom}%</button>
      <button type="button" className={b} onClick={() => go(1)} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} aria-label={L.zoomIn} title={L.zoomIn} data-testid="zoom-in">+</button>
    </div>
  );
}
