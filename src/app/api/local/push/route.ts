import { after, NextResponse } from "next/server";
import { db } from "@/lib/supabase/admin";
import { deviceFromRequest } from "@/lib/local-devices";
import { pushStockIfWebsite } from "@/lib/website-push";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Op = { uid: string; method: string; path: string; query?: string | null; body?: string | null; prefer?: string | null };
type Res = { uid: string; ok: boolean; status: number; result?: unknown; error?: string; skipped?: boolean };

const UID = /^[0-9a-f-]{36}$/i;
const PATH = /^(rpc\/)?[a-z_][a-z0-9_]*$/;
/** Never changed from a computer: the computers' own keys and what they sent. */
const BLOCKED = new Set(["local_devices", "local_applied", "rpc/local_auth_users"]);
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * Work done on a registered shop computer, done here in the same order.
 * POST { ops: [...] } — the requests of one button press. They run one by one; the first one the
 * server refuses (e.g. not enough stock any more) stops the rest of that press. Each one is done
 * once only (its uid is remembered), so sending again after a cut connection is safe.
 */
export async function POST(req: Request) {
  const dev = await deviceFromRequest(req);
  if (!dev) return json({ error: "device" }, 401);
  const { ops } = (await req.json().catch(() => ({}))) as { ops?: Op[] };
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > 200) return json({ error: "ops" }, 400);
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const { data: lastMove } = await db().from("stock_movements").select("id").order("id", { ascending: false }).limit(1).maybeSingle();

  const out: Res[] = [];
  let stop = false;
  for (const op of ops) {
    if (stop) { out.push({ uid: op.uid, ok: false, status: 0, skipped: true }); continue; }
    if (!UID.test(String(op.uid)) || !PATH.test(String(op.path)) || BLOCKED.has(op.path) || !["POST", "PATCH", "DELETE"].includes(op.method)
      || (op.query && !String(op.query).startsWith("?"))) {
      out.push({ uid: op.uid, ok: false, status: 400, error: "bad_request" }); stop = true; continue;
    }
    const { data: done } = await db().from("local_applied").select("status, result").eq("uid", op.uid).maybeSingle();
    if (done) { out.push({ uid: op.uid, ok: true, status: done.status, result: done.result }); continue; }
    try {
      const r = await fetch(`${url}/rest/v1/${op.path}${op.query ?? ""}`, {
        method: op.method,
        headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", ...(op.prefer ? { prefer: op.prefer } : {}) },
        body: op.body ?? undefined,
        cache: "no-store",
      });
      const text = await r.text();
      let result: unknown = null;
      try { result = text ? JSON.parse(text) : null; } catch { result = text; }
      if (!r.ok) {
        const msg = result && typeof result === "object" && "message" in result ? String((result as { message: unknown }).message) : `HTTP ${r.status}`;
        out.push({ uid: op.uid, ok: false, status: r.status, error: msg.slice(0, 300) }); stop = true; continue;
      }
      await db().from("local_applied").insert({ uid: op.uid, device_id: dev.id, status: r.status, result });
      out.push({ uid: op.uid, ok: true, status: r.status, result });
    } catch (e) {
      // the server could not be reached from here: nothing is marked done, the computer tries again later
      return json({ error: "server", detail: e instanceof Error ? e.message : String(e), results: out }, 502);
    }
  }

  // the website's stock follows what the computer sold, received or moved
  after(async () => {
    const { data: moves } = await db().from("stock_movements").select("variant_id, location_id").gt("id", Number(lastMove?.id ?? 0)).limit(5000);
    if (!moves?.length) return;
    const locs = [...new Set(moves.map((m) => String(m.location_id)))];
    await pushStockIfWebsite(locs, [...new Set(moves.map((m) => String(m.variant_id)))]).catch(() => {});
  });
  return json({ results: out });
}
