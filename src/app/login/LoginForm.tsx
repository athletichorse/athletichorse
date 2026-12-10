"use client";

import { useActionState, useEffect, useRef } from "react";
import { loginAction } from "@/app/actions/auth";
import type { Dict } from "@/i18n";

export function LoginForm({ t }: { t: Dict }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const user = useRef<HTMLInputElement>(null);
  const remember = useRef<HTMLInputElement>(null);
  // "Remember me": the username is kept on this device and filled in next time
  useEffect(() => {
    try { const u = localStorage.getItem("ah-username"); if (u && user.current && !user.current.value) user.current.value = u; } catch { /* private mode */ }
  }, []);
  const keep = () => {
    try {
      if (remember.current?.checked && user.current?.value) localStorage.setItem("ah-username", user.current.value.trim());
      else localStorage.removeItem("ah-username");
    } catch { /* private mode */ }
  };
  return (
    <form action={action} onSubmit={keep} className="space-y-4">
      <div>
        <label className="label" htmlFor="username">{t.login.username}</label>
        <input ref={user} className="input" id="username" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required dir="ltr" />
      </div>
      <div>
        <label className="label" htmlFor="password">{t.login.password}</label>
        <input className="input" id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" />
      </div>
      <label className="flex items-center gap-2 text-sm"><input ref={remember} type="checkbox" name="remember" defaultChecked className="h-4 w-4 accent-[var(--brand)]" data-testid="remember-me" /> {t.login.remember}</label>
      {state?.error && <p className="alert-err">{state.error === "hours" ? t.login.hours : state.error === "device" ? t.login.device : t.login.invalid}</p>}
      <button className="btn-primary w-full" disabled={pending}>{t.login.submit}</button>
    </form>
  );
}
