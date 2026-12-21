import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Shop-computer copy: every change one button press makes is tagged with the same id (one id per
 * request), so the changes are sent online together and a failure stops the rest of that press only.
 */
const pressId = cache(() => randomUUID());
function tagged(): typeof fetch {
  return (input, init) => {
    let op: string;
    try { op = pressId(); } catch { op = randomUUID(); }
    const headers = new Headers(init?.headers);
    headers.set("x-local-op", op);
    return fetch(input, { ...init, headers });
  };
}

/**
 * Service-role client. Bypasses RLS — call ONLY after requireStaff() and a
 * permission check (or from the one-time /setup flow).
 */
export function db(): SupabaseClient {
  if (client) return client;
  // SUPABASE_URL (read when the server runs) wins over the built-in one: the shop-computer copy points at its own database
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase env vars are missing (see .env.example)");
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(process.env.LOCAL_MODE === "1" ? { global: { fetch: tagged() } } : {}),
  });
  return client;
}
