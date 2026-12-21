"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/supabase/admin";
import { hashDeviceKey, newDeviceKey } from "@/lib/local-devices";
import { isLocalCopy, localCommand, LOCAL_MODES, type LocalMode } from "@/lib/local";

const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

// ---------------------------------------------------------------- online program: register / cancel computers

/** Registers a shop computer; the key is shown once (only its hash is kept). */
export async function addLocalDeviceAction(_prev: { key?: string; name?: string; err?: string } | undefined, form: FormData): Promise<{ key?: string; name?: string; err?: string }> {
  const s = await requireStaff();
  if (!s.perms.has("local.devices")) return { err: "forbidden" };
  if (isLocalCopy()) return { err: "needs_internet" };
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { err: "name" };
  const key = newDeviceKey();
  const { data, error } = await db().from("local_devices").insert({ name, key_hash: hashDeviceKey(key), created_by: s.id }).select("id").single();
  if (error || !data) return { err: error?.message ?? "failed" };
  await audit(s.id, "local.device_add", "local_device", data.id, { name });
  revalidatePath("/company/local");
  return { key, name };
}

export async function cancelLocalDeviceAction(form: FormData) {
  const s = await requireStaff();
  if (!s.perms.has("local.devices")) redirect("/forbidden?k=local.devices");
  const id = String(form.get("id") ?? "");
  if (!isId(id) || form.get("sure") !== "1") redirect("/company/local?err=confirm");
  await db().from("local_devices").update({ revoked_at: new Date().toISOString() }).eq("id", id).is("revoked_at", null);
  await audit(s.id, "local.device_cancel", "local_device", id, {});
  revalidatePath("/company/local");
  redirect("/company/local?ok=1");
}

// ---------------------------------------------------------------- on the shop computer: the sync program

async function onComputer() {
  const s = await requireStaff();
  if (!s.perms.has("local.settings")) redirect("/forbidden?k=local.settings");
  if (!isLocalCopy()) redirect("/");
  return s;
}
const done = (r: { ok?: boolean; error?: string; detail?: string }, ok: string) => {
  revalidatePath("/", "layout");
  if (r.ok) redirect(`/local?ok=${ok}`);
  redirect(`/local?err=${encodeURIComponent(r.error ?? "failed")}${r.detail ? `&d=${encodeURIComponent(r.detail.slice(0, 200))}` : ""}`);
};

export async function localPullNowAction() {
  await onComputer();
  done(await localCommand("/pull", { force: false }), "pulled");
}

export async function localModeAction(form: FormData) {
  await onComputer();
  const mode = String(form.get("mode") ?? "") as LocalMode;
  const dir = String(form.get("backup_dir2") ?? "").trim();
  if (!LOCAL_MODES.includes(mode)) redirect("/local?err=failed");
  const r = await localCommand("/settings", { mode, backupDir2: dir || null });
  done(r, "saved");
}

export async function localBackupNowAction() {
  await onComputer();
  done(await localCommand("/backup", { reason: "manual" }), "backup");
}

/** Switch to the new program version now (the program restarts by itself). */
export async function localUpdateAction() {
  await onComputer();
  done(await localCommand("/update"), "updating");
}

export async function localRestoreAction(form: FormData) {
  await onComputer();
  if (form.get("sure") !== "1") redirect("/local?err=confirm");
  done(await localCommand("/restore", { name: String(form.get("name") ?? "") }), "restored");
}

/** Needs review: send a refused piece of work again, or cancel it. */
export async function localReviewAction(form: FormData) {
  await onComputer();
  const r = await localCommand("/review", { uid: String(form.get("uid") ?? ""), action: form.get("do") === "retry" ? "retry" : "cancel" });
  revalidatePath("/", "layout");
  redirect(r.ok ? `/local/review?ok=${form.get("do") === "retry" ? "retry" : "cancel"}` : `/local/review?err=${encodeURIComponent(r.error ?? "failed")}`);
}
