import "server-only";

/**
 * The shop-computer copy (LOCAL_MODE=1): the same program running on the shop's own computer,
 * against its own database. A small sync program (local/agent.mjs) runs beside it and downloads
 * the data from the online program; this file talks to it (only on this computer: 127.0.0.1).
 */
export const isLocalCopy = () => process.env.LOCAL_MODE === "1";

export type LocalMode = "auto" | "daily" | "weekly" | "manual";
export const LOCAL_MODES: readonly LocalMode[] = ["auto", "daily", "weekly", "manual"];

export type LocalStatus = {
  online: boolean;
  mode: LocalMode;
  busy: boolean;
  pending: number;
  review: number;
  lastPullAt: string | null;
  lastPullError: string | null;
  lastBackupAt: string | null;
  backupDir2: string | null;
  backups: { name: string; size: number }[];
  /** the program itself: its version and a newer one (installed with the Windows installer only) */
  program?: { version: string; canUpdate: boolean; available: string | null; ready: string | null; downloading: boolean; error: string | null; checkedAt: string | null };
};

const agentUrl = () => process.env.LOCAL_AGENT_URL || "http://127.0.0.1:3999";
const headers = () => ({ "content-type": "application/json", "x-agent-token": process.env.LOCAL_AGENT_TOKEN ?? "" });

export async function localStatus(): Promise<LocalStatus | null> {
  if (!isLocalCopy()) return null;
  try {
    const r = await fetch(`${agentUrl()}/status`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(2000) });
    return r.ok ? ((await r.json()) as LocalStatus) : null;
  } catch {
    return null;
  }
}

/** Ask the sync program to do something; answers { ok } or { error: code, detail? }. */
export async function localCommand(path: string, body: Record<string, unknown> = {}): Promise<{ ok?: boolean; error?: string; detail?: string }> {
  try {
    const r = await fetch(`${agentUrl()}${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(10 * 60 * 1000) });
    return (await r.json()) as { ok?: boolean; error?: string; detail?: string };
  } catch {
    return { error: "no_agent" };
  }
}

export type ReviewItem = { uid: string; at: string; action?: string; path?: string; error: string | null; count: number };

export async function localReview(): Promise<ReviewItem[] | null> {
  if (!isLocalCopy()) return null;
  try {
    const r = await fetch(`${agentUrl()}/review`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(3000) });
    return r.ok ? ((await r.json()) as { items: ReviewItem[] }).items : null;
  } catch {
    return null;
  }
}
