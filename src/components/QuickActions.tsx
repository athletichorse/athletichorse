import Link from "next/link";
import type { Dict } from "@/i18n";
import type { Staff } from "@/lib/auth";
import { Icon, type IconName } from "./icons";

/** Phones and computers: big buttons for the day's work on Home — only what this person may do. */
export function QuickActions({ t, me }: { t: Dict; me: Staff }) {
  const p = (k: string) => me.perms.has(k as never);
  const all: { href: string; label: string; icon: IconName; show: boolean }[] = [
    { href: "/pos", label: t.menu.pos, icon: "pos", show: p("pos.quick_sale") || p("pos.desk") || p("pos.collect") },
    { href: "/stock/new?kind=receipt", label: t.stock.receipt, icon: "stock", show: p("stock.receive") },
    { href: "/stock/new?kind=transfer", label: t.stock.flow.send, icon: "purchasing", show: p("stock.transfer") },
    { href: "/stock/count", label: t.stock.flow.countSheet, icon: "stockLog", show: p("stock.count") },
    { href: "/stock", label: t.stock.flow.tabs.stock, icon: "stock", show: p("stock.view") },
    { href: "/products", label: t.menu.products, icon: "products", show: p("products.view") },
    { href: "/customers", label: t.menu.customers, icon: "customers", show: p("customers.view") },
    { href: "/sales", label: t.menu.sales, icon: "sales", show: p("sales.view") },
    { href: "/purchasing", label: t.menu.purchasing, icon: "purchasing", show: p("purchasing.view") && p("purchasing.tab_orders") },
  ];
  const tiles = all.filter((x) => x.show).slice(0, 6);
  if (!tiles.length) return null;
  return (
    <nav aria-label={t.nav.quick} data-testid="quick-actions" className="no-print mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      {tiles.map((x, i) => (
        <Link key={x.href} href={x.href}
          className={`flex min-h-24 flex-col justify-between gap-2 rounded-2xl p-4 text-base font-bold ${i < 2 ? "bg-[var(--brand)] text-white" : "border border-[var(--line)] bg-white text-gray-900"}`}>
          <Icon name={x.icon} className="h-6 w-6" />
          <span className="line-clamp-2 leading-tight">{x.label}</span>
        </Link>
      ))}
    </nav>
  );
}
