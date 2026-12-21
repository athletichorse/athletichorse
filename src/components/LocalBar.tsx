import Link from "next/link";
import { localStatus } from "@/lib/local";
import { formatDateTime } from "@/lib/time";
import type { Dict } from "@/i18n/ar";

/** Shop-computer copy only: online or not, what waits to be sent, when the data was last updated. */
export async function LocalBar({ t, locale, canSettings }: { t: Dict; locale: "ar" | "en"; canSettings: boolean }) {
  const L = t.local;
  const st = await localStatus();
  const last = st?.lastPullAt ? formatDateTime(new Date(st.lastPullAt), locale) : L.never;
  const pill = !st ? <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800">{L.noAgent}</span>
    : st.online ? <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800" data-testid="local-online">● {L.online} — {st.pending ? L.pending.replace("{n}", String(st.pending)) : L.allSent}</span>
    : <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900" data-testid="local-offline">● {L.offline}{st.pending ? ` — ${L.pending.replace("{n}", String(st.pending))}` : ""}</span>;
  return (
    <div className="no-print border-b border-gray-200 bg-white" data-testid="local-bar">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-1.5 text-xs lg:px-8">
        {pill}
        {st && st.review > 0 && <Link href="/local/review" className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800" data-testid="local-review-link">⚠ {L.review.count.replace("{n}", String(st.review))}</Link>}
        <span className="text-gray-500">{L.lastPullAt}: <span data-testid="local-last-pull">{last}</span></span>
        {canSettings && <Link href="/local" className="ms-auto underline" data-testid="local-settings-link">⚙ {L.settingsTitle}</Link>}
      </div>
      {st && !st.online && <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">{L.offlineStrip.replace("{t}", last)}</div>}
    </div>
  );
}
