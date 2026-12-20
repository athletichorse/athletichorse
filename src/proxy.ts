import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_ONLY_COOKIE, sessionOnly } from "@/lib/session-cookie";

/** Refreshes the Supabase session cookie on each request. No data access here. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  // SUPABASE_URL / SUPABASE_ANON_KEY (read when the server runs) win over the built-in ones: the shop-computer copy points at its own database
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        const temp = request.cookies.get(SESSION_ONLY_COOKIE)?.value === "1"; // "Remember me" was off
        for (const { name, value, options } of list) response.cookies.set(name, value, temp ? sessionOnly(options) : options);
      },
    },
  });
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|brand/|manifest.webmanifest|sw.js).*)"],
};
