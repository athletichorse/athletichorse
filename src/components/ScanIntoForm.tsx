"use client";

import { useCallback, useRef } from "react";
import { CameraScan } from "@/components/pos/CameraScan";

/** 📷 next to a search box: the scanned code goes into the form's `name` box and the form is sent. */
export function ScanIntoForm({ label, unsupported, name = "q" }: { label: string; unsupported: string; name?: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const onCode = useCallback((code: string) => {
    const form = at.current?.closest("form");
    const box = form?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (!form || !box) return;
    box.value = code;
    form.requestSubmit();
  }, [name]);
  return <span ref={at} className="contents"><CameraScan label={label} unsupported={unsupported} onCode={onCode} /></span>;
}
