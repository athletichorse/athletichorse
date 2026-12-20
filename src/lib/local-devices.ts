import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/supabase/admin";

/**
 * Shop computers that keep a copy of the program (works without internet).
 * A computer proves who it is with its own key (sent as "Authorization: Bearer <key>");
 * only the key's hash is stored, and cancelling the computer stops it at once.
 */
export const newDeviceKey = () => `lc_${randomBytes(32).toString("base64url")}`;
export const hashDeviceKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** Tables never sent to a computer (the computers' own keys). */
export const LOCAL_SKIP_TABLES = new Set(["local_devices"]);

export async function deviceFromRequest(req: Request): Promise<{ id: string; name: string } | null> {
  const m = /^Bearer (lc_[A-Za-z0-9_-]{20,})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const { data } = await db().from("local_devices").select("id, name").eq("key_hash", hashDeviceKey(m[1])).is("revoked_at", null).maybeSingle();
  if (!data) return null;
  await db().from("local_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", data.id);
  return data;
}
