import { installScript, launcherCmd } from "@/lib/local-app";

export const dynamic = "force-dynamic";

/**
 * The Windows installer for the shop-computer copy (no secrets inside: the computer's key comes
 * from the small file downloaded on Company → Computer copy). ?file=start.cmd gives the launcher.
 */
export async function GET(req: Request) {
  const file = new URL(req.url).searchParams.get("file");
  const body = file === "start.cmd" ? launcherCmd() : installScript();
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
