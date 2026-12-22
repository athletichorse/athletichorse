import { code128Svg } from "@/lib/barcode";

/**
 * A5 carton sheets for a stock receipt (warehouse receipts and containers from China):
 * one page per carton, stuck on the carton. Each page has the item, its photo, its colours/options,
 * the barcode, pieces in this carton, carton number (of this item and of the whole receipt),
 * the carton size (CBM) and the receiving branch's address and phone.
 */
export type CartonLine = {
  name: string;
  options: string; // colours / sizes
  sku: string | null;
  image?: string | null; // product photo (https)
  qty: number; // pieces received
  perCarton: number; // pieces in a full carton
  cbm: number | null; // size of one carton (m³)
};

export type CartonHead = {
  company: string;
  logo: string | null;
  docNo: string;
  date: string;
  branch: string;
  address: string;
  phone: string;
  from: string; // supplier / container (may be empty)
};

export type CartonText = {
  title: string; pieces: string; carton: string; of: string; itemCarton: string; receiptCartons: string;
  size: string; colours: string; branch: string; phone: string; doc: string; from: string;
};

export type Carton = { line: CartonLine; pieces: number; itemNo: number; itemCount: number; no: number; total: number };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Number of cartons for a line: full cartons plus one for what is left. */
export function cartonsFor(qty: number, perCarton: number): number {
  const q = Math.max(0, Math.floor(Number(qty) || 0));
  const p = Math.max(1, Math.floor(Number(perCarton) || 1));
  return Math.ceil(q / p);
}

/** Every carton in order, with its own piece count (the last one of an item may be part-full). */
export function cartonPlan(lines: CartonLine[], max = 2000): Carton[] {
  const out: Carton[] = [];
  for (const line of lines) {
    const n = cartonsFor(line.qty, line.perCarton);
    const per = Math.max(1, Math.floor(line.perCarton || 1));
    let left = Math.floor(line.qty);
    for (let i = 1; i <= n && out.length < max; i++) {
      const pieces = Math.min(per, left);
      left -= pieces;
      out.push({ line, pieces, itemNo: i, itemCount: n, no: 0, total: 0 });
    }
  }
  out.forEach((c, i) => { c.no = i + 1; c.total = out.length; });
  return out;
}

const cbmText = (n: number | null) => (n && n > 0 ? `${Number(n.toFixed(4))} m³` : "—");

export function cartonsDocument(lines: CartonLine[], head: CartonHead, T: CartonText, dir: "rtl" | "ltr"): { html: string; count: number } {
  const plan = cartonPlan(lines.filter((l) => l.qty > 0));
  const totalCbm = plan.reduce((s, c) => s + (c.line.cbm ?? 0), 0);
  const pages = plan.map((c) => {
    const l = c.line;
    const img = l.image && /^https:\/\/[^"'<>\s]+$/.test(l.image) ? `<img class="ph" src="${esc(l.image)}" alt="">` : "";
    const bar = l.sku ? `<div class="bc">${code128Svg(l.sku, 70, 2)}</div><div class="sku">${esc(l.sku)}</div>` : "";
    return `<section class="pg">
<header><div class="co">${head.logo ? `<img src="${esc(head.logo)}" alt="">` : ""}<b>${esc(head.company)}</b></div>
<div class="doc">${esc(T.doc)} <b dir="ltr">${esc(head.docNo)}</b><br>${esc(head.date)}${head.from ? `<br>${esc(T.from)}: ${esc(head.from)}` : ""}</div></header>
<div class="it">${img}<div class="tx"><div class="nm">${esc(l.name)}</div>
${l.options ? `<div class="op"><span>${esc(T.colours)}:</span> ${esc(l.options)}</div>` : ""}</div></div>
${bar}
<div class="grid">
<div class="box big"><span>${esc(T.pieces)}</span><b>${c.pieces}</b></div>
<div class="box big"><span>${esc(T.carton)}</span><b dir="ltr">${c.no} / ${c.total}</b><small>${esc(T.receiptCartons)}</small></div>
<div class="box"><span>${esc(T.itemCarton)}</span><b dir="ltr">${c.itemNo} / ${c.itemCount}</b></div>
<div class="box"><span>${esc(T.size)}</span><b dir="ltr">${cbmText(l.cbm)}</b><small dir="ltr">${totalCbm > 0 ? `Σ ${Number(totalCbm.toFixed(3))} m³` : ""}</small></div>
</div>
<footer><div><span>${esc(T.branch)}:</span> <b>${esc(head.branch)}</b></div>${head.address ? `<div>${esc(head.address)}</div>` : ""}${head.phone ? `<div>${esc(T.phone)}: <b dir="ltr">${esc(head.phone)}</b></div>` : ""}</footer>
</section>`;
  });
  const html = `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><title>${esc(T.title)} ${esc(head.docNo)}</title><style>
@page{size:A5 portrait;margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:Tahoma,Arial,Helvetica,sans-serif;color:#000}
.pg{width:148mm;height:210mm;padding:8mm;display:flex;flex-direction:column;gap:3.5mm;page-break-after:always;break-after:page;overflow:hidden}
.pg:last-child{page-break-after:auto;break-after:auto}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:4mm;border-bottom:.6mm solid #000;padding-bottom:2.5mm}
.co{display:flex;align-items:center;gap:2.5mm;font-size:13pt}.co img{height:12mm;width:auto;max-width:35mm;object-fit:contain}
.doc{font-size:9pt;text-align:end;line-height:1.35}
.it{display:flex;align-items:center;gap:4mm}.tx{flex:1;display:flex;flex-direction:column;gap:2.5mm;min-width:0}
.ph{width:38mm;height:38mm;object-fit:contain;border:.4mm solid #000;border-radius:2mm;flex:none}
.nm{font-size:20pt;font-weight:bold;line-height:1.2;text-align:center;max-height:3.6em;overflow:hidden}
.op{font-size:16pt;text-align:center;border:.4mm solid #000;border-radius:2mm;padding:1.5mm}.op span{font-size:11pt}
.bc{display:flex;justify-content:center}.bc svg{width:100%;max-width:125mm;height:22mm}
.sku{text-align:center;font-family:monospace;font-size:14pt;letter-spacing:.5mm;margin-top:-2mm}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:2.5mm;flex:1}
.box{border:.5mm solid #000;border-radius:2mm;padding:2mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.box span{font-size:10pt}.box b{font-size:18pt}.box small{font-size:8pt}.box.big b{font-size:34pt;line-height:1.1}
footer{border-top:.6mm solid #000;padding-top:2.5mm;font-size:11pt;line-height:1.45}
</style></head><body>${pages.join("\n")}</body></html>`;
  return { html, count: plan.length };
}
