import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { SESSION_ONLY_COOKIE, sessionOnly } from "@/lib/session-cookie";

/** Auth-only client (anon key + session cookie). Never used to read tables. */
export async function authClient(opts: { sessionOnly?: boolean } = {}) {
  const store = await cookies();
  const temp = opts.sessionOnly ?? store.get(SESSION_ONLY_COOKIE)?.value === "1";
  return createServerClient((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)!, (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, temp ? sessionOnly(options) : options);
        } catch {
          // Called from a Server Component: the proxy refreshes cookies instead.
        }
      },
    },
  });
}
