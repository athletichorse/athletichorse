"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";

const BUCKET = "item-pictures";
const isId = (x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);
async function staff(key: "products.photos" | "products.photo_copy") {
  const s = await requireStaff();
  return s.perms.has("products.view") && s.perms.has(key) ? s : null;
}

/** One photo (already made smaller on the phone/computer) → stored and added to the item. */
export async function uploadProductPhotoAction(form: FormData): Promise<{ ok: boolean; url?: string; err?: string }> {
  const s = await staff("products.photos");
  if (!s) return { ok: false, err: "forbidden" };
  const productId = String(form.get("product_id") ?? "");
  const f = form.get("f");
  if (!isId(productId)) return { ok: false, err: "bad" };
  if (!(f instanceof Blob) || f.size === 0 || f.size > 900_000 || !/^image\/(jpeg|png|webp)$/.test(f.type)) return { ok: false, err: "file" };
  const { data: p } = await db().from("products").select("id").eq("id", productId).maybeSingle();
  if (!p) return { ok: false, err: "bad" };
  const storage = db().storage;
  try {
    const { data: bucket } = await storage.getBucket(BUCKET);
    if (!bucket) await storage.createBucket(BUCKET, { public: true });
  } catch { /* bucket check failed; the upload below reports the problem */ }
  const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
  const path = `products/${productId}/${randomUUID()}.${ext}`;
  try {
    const { error } = await storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
    if (error) return { ok: false, err: "upload" };
  } catch { return { ok: false, err: "upload" }; }
  const url = storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { data: last } = await db().from("product_images").select("position").eq("product_id", productId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { error } = await db().from("product_images").insert({ product_id: productId, url, alt: "", position: Number(last?.position ?? 0) + 1 });
  if (error) return { ok: false, err: "save" };
  // items without their own photo use this one
  await db().from("product_variants").update({ image_url: url }).eq("product_id", productId).is("image_url", null);
  await audit(s.id, "product.photo_add", "product", productId, { url });
  revalidatePath(`/products/${productId}`);
  return { ok: true, url };
}

export async function deleteProductPhotoAction(form: FormData) {
  const productId = String(form.get("product_id") ?? "");
  const imageId = String(form.get("image_id") ?? "");
  const s = await staff("products.photos");
  if (!s || !isId(productId) || !isId(imageId)) redirect(`/products/${productId}?err=forbidden#photos`);
  const { data: im } = await db().from("product_images").select("id, url").eq("id", imageId).eq("product_id", productId).maybeSingle();
  if (im) {
    await db().from("product_images").delete().eq("id", imageId);
    const { data: next } = await db().from("product_images").select("url").eq("product_id", productId).order("position").limit(1).maybeSingle();
    await db().from("product_variants").update({ image_url: next?.url ?? null }).eq("product_id", productId).eq("image_url", im.url);
    await audit(s!.id, "product.photo_delete", "product", productId, { url: im.url });
  }
  revalidatePath(`/products/${productId}`);
  redirect(`/products/${productId}?ok=photo_deleted#photos`);
}

/** "ABC-*" / "ABC-1?" → a test for codes. Only letters, digits and - _ . / plus * and ? are allowed. */
function patternTest(pattern: string): RegExp | null {
  const p = pattern.trim();
  if (!p || p.length > 60 || !/^[\w.\-/*?]+$/u.test(p) || !/[\w]/.test(p)) return null;
  const rx = p.replace(/[.\-/]/g, (c) => `\\${c}`).replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${rx}$`, "i");
}

/** Copy this item's photo to every item whose code matches the pattern. */
export async function copyPhotoByPatternAction(form: FormData) {
  const productId = String(form.get("product_id") ?? "");
  const back = (q: string) => redirect(`/products/${productId}?${q}#photos`);
  const s = await staff("products.photo_copy");
  if (!s || !isId(productId)) return back("err=forbidden");
  const rx = patternTest(String(form.get("pattern") ?? ""));
  if (!rx) return back("err=pattern");
  const replace = form.get("replace") === "on";
  const { data: src } = await db().from("product_images").select("url").eq("product_id", productId).order("position").limit(1).maybeSingle();
  if (!src) return back("err=no_photo");
  // the database search uses the fixed start of the pattern; the exact test runs here
  const head = String(form.get("pattern")).trim().split(/[*?]/)[0];
  let q = db().from("product_variants").select("id, product_id, sku, image_url").not("sku", "is", null).neq("product_id", productId).limit(2000);
  if (head) q = q.ilike("sku", `${head.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  const { data: vs } = await q;
  const hits = (vs ?? []).filter((v) => rx.test(String(v.sku)) && (replace || !v.image_url));
  if (!hits.length) return back("ok=copied&n=0");
  for (let i = 0; i < hits.length; i += 200) {
    await db().from("product_variants").update({ image_url: src.url }).in("id", hits.slice(i, i + 200).map((v) => v.id));
  }
  const products = [...new Set(hits.map((v) => v.product_id as string))];
  const { data: had } = await db().from("product_images").select("product_id").in("product_id", products.slice(0, 1000));
  const has = new Set((had ?? []).map((r) => r.product_id as string));
  const add = products.filter((id) => !has.has(id)).map((id) => ({ id: randomUUID(), product_id: id, url: src.url, alt: "", position: 1 }));
  if (add.length) await db().from("product_images").insert(add);
  await audit(s.id, "product.photo_copy", "product", productId, { pattern: String(form.get("pattern")).trim(), items: hits.length });
  revalidatePath("/products");
  return back(`ok=copied&n=${hits.length}`);
}
