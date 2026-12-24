"use client";

import type { Dict, Locale } from "@/i18n";
import { ColumnSearch } from "./pos/ColumnSearch";

/** The items list: one row per item (code, name, sale price, cost, stock over all locations); a tap opens the item card. */
export function ProductItems({ t, locale }: { t: Dict; locale: Locale }) {
  return (
    <ColumnSearch t={t} locale={locale} locationId={null} browse allStock
      only={["code", "name", "price", "cost", "stock"]}
      rowHref={(h) => (h.productId ? `/products/${h.productId}` : null)} />
  );
}
