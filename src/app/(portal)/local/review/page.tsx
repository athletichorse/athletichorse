import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { isLocalCopy, localReview } from "@/lib/local";
import { localReviewAction } from "@/app/actions/local";
import { activityLabel } from "@/lib/activity-labels";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Shop-computer copy only: work the server refused, with the reason; send it again or cancel it. */
export default async function LocalReviewPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  if (!isLocalCopy()) notFound();
  await requirePermission("local.settings");
  const { t, locale } = await getDict();
  const L = t.local, R = t.local.review;
  const sp = await searchParams;
  const items = await localReview();
  return (
    <>
      <PageHeader title={R.title} subtitle={R.hint} t={t}>
        <Link href="/local" className="btn-ghost no-print">← {L.settingsTitle}</Link>
      </PageHeader>
      {sp.ok && <p className="alert-ok mb-4" data-testid="review-ok">{sp.ok === "retry" ? R.retried : R.cancelled}</p>}
      {sp.err && <p className="alert-err mb-4">{(L.errors as Record<string, string>)[sp.err] ?? L.errors.failed}</p>}
      {items === null ? <p className="alert-err">{L.noAgent}</p> : items.length === 0 ? <p className="card text-sm text-gray-500" data-testid="review-none">{R.none}</p> : (
        <section className="card overflow-hidden p-0">
          <div className="overflow-x-auto"><table className="table" data-testid="review-table">
            <thead><tr><th>{R.when}</th><th>{R.what}</th><th>{R.why}</th><th></th></tr></thead>
            <tbody>
              {items.map((x) => (
                <tr key={x.uid}>
                  <td className="cell-title">{formatDateTime(new Date(x.at), locale)}</td>
                  <td data-label={R.what}>{x.action ? activityLabel(x.action, locale) : <span dir="ltr">{x.path}</span>}{x.count > 1 && <span className="hint block">{R.parts.replace("{n}", String(x.count))}</span>}</td>
                  <td data-label={R.why} className="text-red-700">{x.error ?? "—"}</td>
                  <td>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <form action={localReviewAction}>
                        <input type="hidden" name="uid" value={x.uid} /><input type="hidden" name="do" value="retry" />
                        <PendingButton className="btn-ghost" label={R.retry} pendingLabel="…" />
                      </form>
                      <form action={localReviewAction} className="flex items-center gap-2">
                        <input type="hidden" name="uid" value={x.uid} /><input type="hidden" name="do" value="cancel" />
                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="sure" value="1" required /> {R.cancelSure}</label>
                        <PendingButton className="btn-ghost text-red-700" label={R.cancel} pendingLabel="…" />
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}
    </>
  );
}
