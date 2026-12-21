import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/admin";
import { deviceFromRequest, LOCAL_SKIP_TABLES } from "@/lib/local-devices";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * Data for a registered shop computer.
 *   GET /api/local/pull            → the list of tables, the staff logins (email + password hash) and where the number counters stand
 *   GET /api/local/pull?table=name → all rows of one table
 * The computer asks for one table at a time, so no answer gets too big.
 */
export async function GET(req: Request) {
  const dev = await deviceFromRequest(req);
  if (!dev) return json({ error: "device" }, 401);
  const table = new URL(req.url).searchParams.get("table");
  if (table) {
    if (LOCAL_SKIP_TABLES.has(table)) return json({ error: "table" }, 400);
    const { data, error } = await db().rpc("backup_table_rows", { p_table: table });
    if (error) return json({ error: error.message }, 400);
    return json({ table, rows: data ?? [] });
  }
  const [{ data: names, error }, { data: users, error: ue }, { data: sequences, error: se }] = await Promise.all([db().rpc("backup_tables"), db().rpc("local_auth_users"), db().rpc("local_sequences")]);
  if (error || ue || se) return json({ error: (error ?? ue ?? se)!.message }, 500);
  const tables = ((names ?? []) as unknown[])
    .map((n) => (typeof n === "string" ? n : String(Object.values(n as Record<string, unknown>)[0] ?? "")))
    .filter((n) => n && !LOCAL_SKIP_TABLES.has(n));
  await db().from("local_devices").update({ last_pull_at: new Date().toISOString() }).eq("id", dev.id);
  return json({ kind: "portal-local", created_at: new Date().toISOString(), tables, users: users ?? [], sequences: sequences ?? [] });
}
