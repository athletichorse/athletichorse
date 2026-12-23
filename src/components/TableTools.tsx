"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { compareValues, sortValue } from "@/lib/table-sort";

/**
 * Every list table (class "table") on tablets and computers:
 *  - press a column name to sort by it (small to big, big to small, back to how it came);
 *  - drag the edge of a column name to make the column wider or narrower (kept on this device);
 *    a double press on the edge puts it back.
 * Nothing is added to the page: it all works from where the pointer is when pressed, so pages that are still
 * loading (streamed parts) are never touched. Tables with inputs (forms) are not sorted; a column name that is a
 * link/button keeps its own job. A table can opt out with data-no-tools.
 */
const EDGE = 6; // px from the column's end edge that count as "the edge"
const KEY = (path: string, i: number) => `tw:${path}:${i}`;
const desktop = () => window.matchMedia("(min-width: 640px)").matches;

const cellText = (td: Element | undefined) => {
  if (!td) return "";
  const inp = td.querySelector("input, select") as HTMLInputElement | HTMLSelectElement | null;
  return inp ? inp.value : td.textContent ?? "";
};
function headCell(target: EventTarget | null): { th: HTMLTableCellElement; table: HTMLTableElement } | null {
  const th = (target as HTMLElement | null)?.closest?.("th") as HTMLTableCellElement | null;
  const table = th?.closest("table") as HTMLTableElement | null;
  if (!th || !table || !table.classList.contains("table") || !th.closest("thead") || !table.closest("main") || table.hasAttribute("data-no-tools")) return null;
  return { th, table };
}
const atEdge = (th: HTMLElement, x: number) => {
  const r = th.getBoundingClientRect();
  const rtl = getComputedStyle(th).direction === "rtl";
  return Math.abs(x - (rtl ? r.left : r.right)) <= EDGE;
};
const tableIndex = (table: HTMLTableElement) => [...document.querySelectorAll("main table.table")].indexOf(table);
const isForm = (table: HTMLTableElement) => !!table.tBodies[0]?.querySelector("input:not([type=checkbox]):not([type=hidden]), select, textarea");
const setWidth = (th: HTMLElement, w: number | null) => { th.style.width = w ? `${w}px` : ""; th.style.minWidth = w ? `${w}px` : ""; th.style.maxWidth = w ? `${w}px` : ""; };

export function TableTools({ sortLabel, resizeLabel }: { sortLabel: string; resizeLabel: string }) {
  const path = usePathname();

  useEffect(() => {
    const state = new WeakMap<HTMLTableElement, { col: number; dir: number; original: HTMLTableRowElement[] }>();
    const read = (i: number): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY(path, i)) || "{}"); } catch { return {}; } };
    const write = (i: number, v: Record<string, number>) => { try { localStorage.setItem(KEY(path, i), JSON.stringify(v)); } catch { /* private mode */ } };

    // widths saved on this device, put back once the page has settled (only a style, nothing added)
    const restore = () => {
      if (!desktop()) return;
      document.querySelectorAll<HTMLTableElement>("main table.table").forEach((t, i) => {
        const w = read(i);
        const ths = t.tHead?.rows[t.tHead.rows.length - 1]?.cells;
        if (!ths) return;
        for (const [k, px] of Object.entries(w)) { const th = ths[Number(k)]; if (th && !th.style.width) setWidth(th, px); }
      });
    };
    const restoreTimer = setTimeout(restore, 400);

    let drag: { th: HTMLTableCellElement; table: HTMLTableElement; startX: number; startW: number; flip: number } | null = null;
    let justDragged = false;

    const onMove = (e: PointerEvent) => {
      if (drag) {
        const w = Math.max(40, Math.round(drag.startW + (e.clientX - drag.startX) * drag.flip));
        setWidth(drag.th, w);
        return;
      }
      if (e.pointerType === "touch" || !desktop()) return;
      const h = headCell(e.target);
      const edge = !!h && atEdge(h.th, e.clientX);
      document.body.classList.toggle("col-edge", edge);
      if (h) h.th.title = edge ? resizeLabel : !isForm(h.table) && !h.th.querySelector("a, button, input, select") ? sortLabel : h.th.title;
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !desktop()) return;
      const h = headCell(e.target);
      if (!h || !atEdge(h.th, e.clientX)) return;
      e.preventDefault();
      const rtl = getComputedStyle(h.th).direction === "rtl";
      drag = { ...h, startX: e.clientX, startW: h.th.getBoundingClientRect().width, flip: rtl ? -1 : 1 };
      document.body.classList.add("col-resizing");
    };
    const onUp = () => {
      if (!drag) return;
      const i = tableIndex(drag.table);
      const w = read(i);
      w[drag.th.cellIndex] = Math.round(drag.th.getBoundingClientRect().width);
      write(i, w);
      drag = null; justDragged = true;
      document.body.classList.remove("col-resizing");
      setTimeout(() => { justDragged = false; }, 0);
    };
    const onDbl = (e: MouseEvent) => {
      const h = headCell(e.target);
      if (!h || !atEdge(h.th, e.clientX)) return;
      setWidth(h.th, null);
      const i = tableIndex(h.table);
      const w = read(i); delete w[h.th.cellIndex]; write(i, w);
    };
    const onClick = (e: MouseEvent) => {
      if (justDragged || !desktop()) return;
      const h = headCell(e.target);
      if (!h || atEdge(h.th, e.clientX)) return;
      const { th, table } = h;
      if ((e.target as HTMLElement).closest("a, button, input, select, label") || th.querySelector("a, button, input, select") || isForm(table)) return;
      const body = table.tBodies[0];
      const n = th.parentElement?.children.length ?? 0;
      if (!body || !n || !th.textContent?.trim()) return;
      const rows = [...body.rows].filter((r) => r.cells.length === n && !r.querySelector("td[colspan]"));
      if (rows.length < 2) return;
      let s = state.get(table);
      // the page drew other rows since (filter, new data): start from the order it has now
      if (!s || s.original.length !== rows.length || s.original.some((r) => !body.contains(r))) s = { col: -1, dir: 0, original: rows };
      const col = th.cellIndex;
      if (s.col !== col) { s.col = col; s.dir = 1; } else s.dir = s.dir === 1 ? -1 : s.dir === -1 ? 0 : 1;
      state.set(table, s);
      const order = s.dir === 0 ? s.original : [...s.original].sort((a, b) => compareValues(sortValue(cellText(a.cells[col])), sortValue(cellText(b.cells[col]))) * s!.dir);
      const rest = [...body.rows].filter((r) => !order.includes(r)); // totals stay under the rows
      for (const r of [...order, ...rest]) body.appendChild(r);
      for (const x of th.parentElement!.children) x.removeAttribute("aria-sort");
      if (s.dir) th.setAttribute("aria-sort", s.dir === 1 ? "ascending" : "descending");
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    document.addEventListener("dblclick", onDbl);
    document.addEventListener("click", onClick);
    return () => {
      clearTimeout(restoreTimer);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      document.removeEventListener("dblclick", onDbl);
      document.removeEventListener("click", onClick);
      document.body.classList.remove("col-edge", "col-resizing");
    };
  }, [path, sortLabel, resizeLabel]);

  return null;
}
