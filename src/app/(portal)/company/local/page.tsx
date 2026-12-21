import Link from "next/link";
import { headers } from "next/headers";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { db } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { LocalDeviceAdd } from "@/components/LocalDeviceAdd";
import { cancelLocalDeviceAction } from "@/app/actions/local";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Shop computers that keep a copy of the program (works without internet): register, see when they last got data, cancel. */
export default async function LocalDevicesPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  await requirePermission("local.devices");
  const { t, locale } = await getDict();
  const L = t.local;
  const sp = await searchParams;
  const { data: devs } = await db().from("local_devices").select("id, name, created_at, revoked_at, last_seen_at, last_pull_at").order("created_at", { ascending: false });
  const h = await headers();
  const address = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? ""}`;
  const when = (d: string | null) => (d ? formatDateTime(new Date(d), locale) : L.never);
  return (
    <>
      <PageHeader title={L.title} subtitle={L.hint} t={t}>
        <Link href="/company" className="btn-ghost no-print">← {t.company.title}</Link>
      </PageHeader>
      {sp.err && <p className="alert-err mb-4">{(L.errors as Record<string, string>)[sp.err] ?? sp.err}</p>}
      {sp.ok && <p className="alert-ok mb-4">{t.saved}</p>}
      <LocalDeviceAdd address={address} L={{ name: L.name, namePh: L.namePh, add: L.add, keyTitle: L.keyTitle, keyHint: L.keyHint, address: L.address, err: L.errors.failed, installer: L.installer, installerHint: L.installerHint }} />
      <section className="card overflow-hidden p-0">
        {(devs ?? []).length === 0 ? <p className="p-4 text-sm text-gray-500">{L.none}</p> : (
          <div className="overflow-x-auto"><table className="table" data-testid="ld-table">
            <thead><tr><th>{L.device}</th><th>{L.added}</th><th>{L.lastSeen}</th><th>{L.lastPull}</th><th>{L.status}</th><th></th></tr></thead>
            <tbody>
              {(devs ?? []).map((d) => (
                <tr key={d.id}>
                  <td className="cell-title">{d.name}</td>
                  <td data-label={L.added}>{when(d.created_at)}</td>
                  <td data-label={L.lastSeen}>{when(d.last_seen_at)}</td>
                  <td data-label={L.lastPull}>{when(d.last_pull_at)}</td>
                  <td data-label={L.status}>{d.revoked_at ? <span className="text-red-700">{L.cancelled}</span> : L.active}</td>
                  <td>
                    {!d.revoked_at && (
                      <form action={cancelLocalDeviceAction} className="flex flex-wrap items-center justify-center gap-2">
                        <input type="hidden" name="id" value={d.id} />
                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="sure" value="1" required /> {L.cancelAsk}</label>
                        <PendingButton className="btn-ghost text-red-700" label={L.cancel} pendingLabel="…" />
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
