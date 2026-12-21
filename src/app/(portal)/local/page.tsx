import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/locale";
import { PageHeader } from "@/components/PageHeader";
import { PendingButton } from "@/components/PendingButton";
import { isLocalCopy, localStatus, LOCAL_MODES } from "@/lib/local";
import { localBackupNowAction, localModeAction, localPullNowAction, localRestoreAction, localUpdateAction } from "@/app/actions/local";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Shop-computer copy only: when the data is downloaded, "update now", and the backups kept on this computer. */
export default async function LocalSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; d?: string }> }) {
  if (!isLocalCopy()) notFound();
  await requirePermission("local.settings");
  const { t, locale } = await getDict();
  const L = t.local;
  const sp = await searchParams;
  const st = await localStatus();
  const when = (d: string | null | undefined) => (d ? formatDateTime(new Date(d), locale) : L.never);
  const okMsg = sp.ok === "pulled" ? L.pulled : sp.ok === "backup" ? L.backupMade : sp.ok === "restored" ? L.restored : sp.ok === "updating" ? L.programUpdating : sp.ok ? t.saved : null;
  const err = sp.err ? `${sp.err === "no_agent" ? L.noAgent : (L.errors as Record<string, string>)[sp.err] ?? L.errors.failed}${sp.d ? ` ${sp.d}` : ""}` : null;
  const pr = st?.program;
  const kb = (n: number) => `${Math.max(1, Math.round(n / 1024)).toLocaleString("en-US")} KB`;
  return (
    <>
      <PageHeader title={L.settingsTitle} subtitle={L.settingsHint} t={t} />
      {err && <p className="alert-err mb-4" data-testid="local-err">{err}</p>}
      {okMsg && <p className="alert-ok mb-4" data-testid="local-ok">{okMsg}</p>}
      {!st ? <p className="alert-err">{L.noAgent}</p> : (
        <>
          <div className="mb-4 grid gap-4 md:grid-cols-2">
            <section className="card">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${st.online ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>● {st.online ? L.online : L.offline}</span>
                <span className="text-sm">{st.pending ? L.pending.replace("{n}", String(st.pending)) : L.allSent}</span>
              </div>
              <p className="text-sm">{L.lastPullAt}: <b data-testid="local-pull-at">{when(st.lastPullAt)}</b></p>
              {st.lastPullError && <p className="mt-1 text-sm text-red-700">{(L.errors as Record<string, string>)[st.lastPullError] ?? `${L.errors.failed} ${st.lastPullError}`}</p>}
              <p className="text-sm">{L.lastBackup}: <b>{when(st.lastBackupAt)}</b></p>
              <form action={localPullNowAction} className="mt-3"><PendingButton label={L.updateNow} pendingLabel="…" /></form>
            </section>
            <section className="card">
              <form action={localModeAction} data-testid="local-mode-form">
                <p className="label">{L.mode}</p>
                <div className="grid gap-2">
                  {LOCAL_MODES.map((m) => (
                    <label key={m} className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm">
                      <input type="radio" name="mode" value={m} defaultChecked={st.mode === m} data-testid={`local-mode-${m}`} /> {L.modes[m]}
                    </label>
                  ))}
                </div>
                <label className="label mt-3" htmlFor="lc-dir2">{L.backupDir2}</label>
                <input id="lc-dir2" name="backup_dir2" className="input" dir="ltr" defaultValue={st.backupDir2 ?? ""} placeholder={L.backupDir2Ph} />
                <div className="mt-3"><PendingButton label={L.save} pendingLabel="…" /></div>
              </form>
            </section>
          </div>
          {pr && (
            <section className="card mb-4" data-testid="local-program">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{L.program}</h2>
                  <p className="text-sm">{L.programVersion}: <b dir="ltr" data-testid="local-version">{pr.version}</b></p>
                  <p className="hint mt-1">
                    {!pr.canUpdate ? L.programDev : pr.ready ? L.programReady.replace("{v}", pr.ready) : pr.downloading || pr.available ? L.programDownloading : L.programLatest}
                  </p>
                  {pr.canUpdate && <p className="hint">{L.programAuto}</p>}
                </div>
                {pr.canUpdate && <form action={localUpdateAction}><PendingButton label={L.programUpdate} pendingLabel="…" /></form>}
              </div>
            </section>
          )}
          <section className="card overflow-hidden p-0">
            <div className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1"><h2 className="font-semibold">{L.backups}</h2><p className="hint">{L.backupsHint}</p></div>
              <form action={localBackupNowAction}><PendingButton className="btn-ghost" label={L.backupNow} pendingLabel="…" /></form>
            </div>
            <div className="overflow-x-auto"><table className="table" data-testid="local-backups">
              <thead><tr><th>{L.file}</th><th>{L.size}</th><th></th></tr></thead>
              <tbody>
                {st.backups.map((b) => (
                  <tr key={b.name}>
                    <td className="cell-title" dir="ltr">{b.name}</td>
                    <td data-label={L.size} dir="ltr">{kb(b.size)}</td>
                    <td>
                      <form action={localRestoreAction} className="flex flex-wrap items-center justify-center gap-2">
                        <input type="hidden" name="name" value={b.name} />
                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="sure" value="1" required /> {L.restoreSure}</label>
                        <PendingButton className="btn-ghost" label={L.restore} pendingLabel="…" />
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </>
  );
}
