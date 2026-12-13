"use client";
import { Fold } from "./Fold";
/* eslint-disable @next/next/no-img-element -- item photos are stored already resized */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { copyPhotoByPatternAction, deleteProductPhotoAction, uploadProductPhotoAction } from "@/app/actions/product-photos";

type L = { title: string; add: string; adding: string; added: string; failed: string; remove: string; removed: string; none: string; hint: string; copyTitle: string; copyHint: string; pattern: string; replace: string; copy: string; copied: string; badPattern: string; noPhoto: string };
type Img = { id: string; url: string; alt: string; small: string };

/** Make a photo at most 1200px on its long side, as JPEG, before upload. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("x"))), "image/jpeg", 0.85));
  } catch {
    return file;
  }
}

export function ProductPhotos({ L, productId, images, canUpload, canCopy, msg }: { L: L; productId: string; images: Img[]; canUpload: boolean; canCopy: boolean; msg: { ok?: string; err?: string; n?: string } }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 20);
    let bad = 0;
    for (let i = 0; i < list.length; i++) {
      setBusy(L.adding.replace("{n}", String(i + 1)).replace("{total}", String(list.length)));
      const fd = new FormData();
      fd.append("product_id", productId);
      fd.append("f", await shrink(list[i]), "photo.jpg");
      const r = await uploadProductPhotoAction(fd).catch(() => ({ ok: false }));
      if (!r.ok) bad++;
    }
    setBusy(null);
    setNote(bad ? { ok: false, text: L.failed } : { ok: true, text: L.added });
    if (input.current) input.current.value = "";
    router.refresh();
  }

  const server = msg.ok === "photo_deleted" ? { ok: true, text: L.removed }
    : msg.ok === "copied" ? { ok: true, text: L.copied.replace("{n}", msg.n ?? "0") }
    : msg.err === "pattern" ? { ok: false, text: L.badPattern }
    : msg.err === "no_photo" ? { ok: false, text: L.noPhoto } : null;
  const show = note ?? server;

  if (!images.length && !canUpload) return null;
  return (
    <Fold id="photos" testId="product-photos" className="no-print mt-6" title={L.title}>
      <div className="space-y-4 px-5 pb-5">
      {show && <p role="status" data-testid="photos-msg" className={`rounded-lg border px-3 py-2 text-sm ${show.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-red-300 bg-red-50 text-red-900"}`}>{show.text}</p>}
      {images.length ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
          {images.map((im) => (
            <div key={im.id} className="space-y-1" data-testid="photo">
              <a href={im.url} target="_blank" rel="noopener noreferrer">
                <img src={im.small} alt={im.alt} loading="lazy" className="aspect-square w-full rounded-lg border border-[var(--line)] bg-white object-cover" />
              </a>
              {canUpload && (
                <form action={deleteProductPhotoAction}>
                  <input type="hidden" name="product_id" value={productId} />
                  <input type="hidden" name="image_id" value={im.id} />
                  <button className="btn-ghost w-full px-2 py-1 text-xs text-red-700" data-testid="photo-remove">{L.remove}</button>
                </form>
              )}
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-[var(--muted)]">{L.none}</p>}
      {canUpload && (
        <div className="space-y-2">
          <label className="btn-primary inline-flex cursor-pointer items-center gap-2">
            {busy ?? L.add}
            <input ref={input} type="file" accept="image/*" multiple className="sr-only" disabled={!!busy} data-testid="photo-input" onChange={(e) => upload(e.target.files)} />
          </label>
          <p className="text-xs text-[var(--muted)]">{L.hint}</p>
        </div>
      )}
      {canCopy && images.length > 0 && (
        <form action={copyPhotoByPatternAction} className="space-y-2 border-t border-[var(--line)] pt-4" data-testid="photo-copy">
          <h3 className="font-semibold">{L.copyTitle}</h3>
          <p className="text-xs text-[var(--muted)]">{L.copyHint}</p>
          <input type="hidden" name="product_id" value={productId} />
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 space-y-1">
              <span className="label">{L.pattern}</span>
              <input name="pattern" required maxLength={60} dir="ltr" className="input w-full" placeholder="ABC-*" data-testid="photo-pattern" />
            </label>
            <button className="btn-ghost" data-testid="photo-copy-go">{L.copy}</button>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="replace" /> {L.replace}</label>
        </form>
      )}
    </div>
    </Fold>
  );
}
