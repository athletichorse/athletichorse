import type { Dict } from "@/i18n";
import { PrintMenu } from "./PrintMenu";

export function PageHeader({ title, subtitle, t, filename, children }: { title: string; subtitle?: string; t: Dict; filename?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-start">
      <div className="min-w-0 sm:flex-1">
        <h1 className="text-xl font-semibold tracking-tight break-words text-gray-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 hidden text-sm text-gray-500 sm:block">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <PrintMenu t={t} filename={filename} />
      </div>
    </div>
  );
}
