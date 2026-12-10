/** "Remember me" off: this cookie (itself a browser-session cookie) makes the sign-in cookies end when the browser closes. */
export const SESSION_ONLY_COOKIE = "ah_session_only";
type Opts = { maxAge?: number; expires?: Date | number | string; [k: string]: unknown };
/** Cookie options without an end date (gone when the browser or app is closed). */
export function sessionOnly<T extends Opts | undefined>(o: T): T {
  if (!o) return o;
  const rest = { ...o };
  delete rest.maxAge;
  delete rest.expires;
  return rest as T;
}
