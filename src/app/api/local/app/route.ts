import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/admin";
import { deviceFromRequest } from "@/lib/local-devices";
import { LOCAL_APP_BUCKET, LOCAL_TOOLS, type LocalAppLatest } from "@/lib/local-app";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * For a registered shop computer: the latest program version and where to download it
 * (links that work for one hour), plus the tools the installer needs.
 */
export async function GET(req: Request) {
  const dev = await deviceFromRequest(req);
  if (!dev) return json({ error: "device" }, 401);
  const storage = db().storage.from(LOCAL_APP_BUCKET);
  const { data: file, error } = await storage.download("latest.json");
  if (error || !file) return json({ error: "no_program" }, 404);
  let latest: LocalAppLatest;
  try {
    latest = JSON.parse(await file.text()) as LocalAppLatest;
  } catch {
    return json({ error: "no_program" }, 404);
  }
  const { data: signed, error: se } = await storage.createSignedUrls(latest.parts.map((p) => `${latest.version}/${p}`), 3600);
  if (se || !signed || signed.some((s) => !s.signedUrl)) return json({ error: "no_program" }, 404);
  return json({ version: latest.version, size: latest.size, sha256: latest.sha256, parts: signed.map((s) => s.signedUrl), tools: LOCAL_TOOLS });
}
