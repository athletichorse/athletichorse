"use client";

import { useActionState } from "react";
import { addLocalDeviceAction } from "@/app/actions/local";

type L = { name: string; namePh: string; add: string; keyTitle: string; keyHint: string; address: string; err: string };

/** Register a shop computer; its key is shown here once. */
export function LocalDeviceAdd({ L, address }: { L: L; address: string }) {
  const [state, action, pending] = useActionState(addLocalDeviceAction, undefined);
  return (
    <div className="card mb-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor="ld-name">{L.name}</label>
          <input id="ld-name" name="name" className="input" placeholder={L.namePh} required maxLength={80} />
        </div>
        <button className="btn-primary" disabled={pending} data-testid="ld-add">{pending ? "…" : L.add}</button>
      </form>
      {state?.err && <p className="alert-err mt-3">{L.err}{state.err !== "name" ? ` (${state.err})` : ""}</p>}
      {state?.key && (
        <div className="alert-ok mt-3" data-testid="ld-key-box">
          <p className="font-semibold">{L.keyTitle}</p>
          <p className="mt-2 text-sm">{L.address}: <code dir="ltr" className="break-all" data-testid="ld-address">{address}</code></p>
          <p className="mt-1 text-sm">{state.name}: <code dir="ltr" className="break-all select-all" data-testid="ld-key">{state.key}</code></p>
          <p className="hint mt-2">{L.keyHint}</p>
        </div>
      )}
    </div>
  );
}
