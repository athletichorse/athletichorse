/** WhatsApp click-to-chat links (no account needed: opens WhatsApp with the message ready to send). */

/** Phone → international digits. Saudi (05x / 5x) and Egyptian (01x) local numbers get their country code. */
export function waPhone(raw: string | null | undefined): string | null {
  let d = String(raw ?? "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^05\d{8}$/.test(d)) d = `966${d.slice(1)}`;
  else if (/^5\d{8}$/.test(d)) d = `966${d}`;
  else if (/^01\d{9}$/.test(d)) d = `20${d.slice(1)}`;
  d = d.replace(/\D/g, "");
  return /^\d{8,15}$/.test(d) ? d : null;
}

export function waLink(phone: string | null | undefined, text: string): string | null {
  const p = waPhone(phone);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : null;
}

/** Fill {name}, {order}, {total}, {courier}, {waybill} in a message. */
export function fillMessage(tpl: string, v: Record<string, string | null | undefined>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? "").trim()).replace(/[ \t]+\n/g, "\n").trim();
}
